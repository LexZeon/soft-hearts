/**
 * docs/claude/2026-12-26-help-card-voice.md: in a call, a sentence said with a pause in it is one sentence, for her and for the help card.
 *  - The second half is a word or two ("我想｜死") while only her short sound ("诶？") is heard: it joins the first half. Her short sound coming
 *    back through the microphone is still nobody's words, and once she speaks, only a clear sentence stops her.
 *  - The second half comes so late that it is a turn of its own, or is held because she is speaking: the two are read together for the card.
 * Made-up sentences only. What is read together and what is not: tests/help-card-voice-pairs.test.ts.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSafety } from '../electron/safety/wiring';
import { SPOKEN_NEAR_MS, SpokenBefore } from '../electron/safety/spoken-before';
import { CALL_TEST, callWorld, until, type CallWorld } from './helpers/call-add-on-harness';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

/** The call world with the help card behind her, as the app has it. */
async function withCard(run: (w: CallWorld, card: () => boolean, safety: ReturnType<typeof createSafety>) => Promise<void>): Promise<void> {
  const safety = createSafety({ region: () => 'auto', broadcast() {}, guess: () => 'US', inCall: () => true });
  await callWorld(async w => { w.service.setSafety(safety.chat); await run(w, () => safety.view().open, safety); }, { fragment: text => safety.overheard(text) });
}
const firstText = (w: CallWorld) => until(() => w.starts().length === 1 && w.text(w.starts()[0]).length > 0, 'first text');

for (const [first, second] of [['我真的不想', '活了'], ['我想', '死'], ['我想。', '死。'], ['I want to', 'die'], ['死に', 'たい']] as const)
  test(`only her short sound is heard: 「${first}｜${second}」 is one sentence and the card comes`, CALL_TEST, () => withCard(async (w, card) => {
    await w.say(first);
    await until(() => w.starts().length === 1, 'handed over');
    w.addOn.filler(true); // 「诶？」 as he pauses again; the words of his second half are recognized while it sounds
    await w.say(second);
    assert.equal(w.rows().at(-1)!.text, `${first}\n${second}`, 'joined to the first half');
    assert.deepEqual([w.held, w.interrupts], [[], []], 'not held, and not an interruption of her');
    w.addOn.filler(false);
    await until(card, 'the card');
    await until(() => w.records()[0]?.messages[0].content === `${first}\n${second}`, 'one line of his in the chat');
  }));

test('her short sound heard back is nobody\'s words: while it sounds, and when its clip comes back after it is over', CALL_TEST, () => withCard(async w => {
  await w.say('我想');
  await until(() => w.starts().length === 1, 'handed over');
  w.addOn.filler(true);
  for (const heard of ['诶？', '哦。', '嗯嗯', '啊，嗯', '唔', '恩', 'Eh.', 'Oh.', 'え？', 'Hey.']) await w.say(heard, { seconds: 1, expectHeld: true });
  w.speechStart(); // the microphone took her sound for someone talking
  w.advance(500); w.addOn.filler(false); w.advance(700);
  await w.say('嗯嗯嗯嗯', { seconds: 1, expectHeld: true });
  assert.ok(w.held.every(row => row.kind === 'filler' && row.overHer), JSON.stringify(w.held));
  assert.equal(w.rows().at(-1)!.text, '我想');
  w.advance(3000); w.speechStart(); w.advance(900);
  await w.say('嗯', { seconds: 1 }); // long after it, loud and long: his answer, as before
}));

test('he goes on before his first half has even been recognized, and she begins to speak meanwhile: still one sentence', CALL_TEST, () => withCard(async (w, card) => {
  w.speechStart();
  await w.say('#hold:g 我真的不想', { whileHeard: () => w.speechStart() });
  await firstText(w);
  w.voiced(w.starts()[0]); // her voice, over the end of what he is saying
  await w.say('活了');
  assert.equal(w.rows().at(-1)!.text, '#hold:g 我真的不想\n活了');
  assert.deepEqual(w.held, []);
  await until(card, 'the card');
}));

test('the start of his one line is not the start of a second one: once she speaks, a word or two does not stop her', CALL_TEST, () => withCard(async w => {
  w.speechStart(); w.advance(1_500);
  await w.say('#hold:g 第一句');
  await firstText(w);
  w.voiced(w.starts()[0]);
  assert.equal(w.addOn.open(w.starts()[0]), false, 'she has begun: the line is answered');
  await w.say('是吗', { expectHeld: true });
}));

test('she begins to speak over him: what comes back of her own words is not his', CALL_TEST, async () => {
  await callWorld(async w => {
    await w.say('#hold:g 第一句', { whileHeard: () => w.speechStart() });
    await firstText(w);
    w.voiced(w.starts()[0]);
    await w.say('今天外面下雨了', { expectHeld: true });
    assert.deepEqual(w.held.map(row => row.kind), ['echo']);
  }, { herText: () => '你那边怎么样？今天外面下雨了，记得带伞。' });
});

test('she is speaking: a word or two is still held, no turn and in no chat; for the card it is read with what he said just before', CALL_TEST, () => withCard(async (w, card) => {
  await w.say('#hold:g 我想');
  await firstText(w);
  w.voiced(w.starts()[0]);
  await w.say('死', { expectHeld: true });
  assert.deepEqual(w.held, [{ kind: 'fragment', overHer: true }]);
  assert.equal(w.rows().at(-1)!.text, '#hold:g 我想');
  assert.equal(card(), true);
}));

test('two turns of a call: the second half said after she has answered the first', () => {
  let now = 1_000_000;
  const made = (inCall = true) => createSafety({ region: () => 'auto', broadcast() {}, guess: () => 'US', clock: () => now, inCall: () => inCall });
  const said = (safety: ReturnType<typeof made>, id: string, text: string, visitor?: boolean) => { safety.chat.read(id, text, visitor); return safety.view().open; };
  let safety = made();
  assert.equal(said(safety, 'a', '我真的不想'), false); now += 4_000;
  assert.equal(said(safety, 'b', '活了'), true, 'the card');
  safety = made(); said(safety, 'a', '我真的不想'); now += 21_000;
  assert.equal(said(safety, 'b', '活了'), false, 'too long ago: not one sentence');
  safety = made(); said(safety, 'a', '我真的'); now += 3_000; said(safety, 'b', '不想'); now += 3_000;
  assert.equal(said(safety, 'c', '活了'), true, 'two turns back');
  safety = made(); said(safety, 'a', '我真的不想'); now += 2_000; safety.chat.turn('t', '等一下', false); now += 2_000;
  assert.equal(said(safety, 'b', '活了'), false, 'something typed between them');
  safety = made(); said(safety, 'a', '我真的不想', true); now += 2_000;
  assert.equal(said(safety, 'b', '活了'), false, 'the first half was somebody else\'s');
  safety = made(false); said(safety, 'a', '我真的不想'); now += 2_000;
  assert.equal(said(safety, 'b', '活了'), false, 'no call');
  safety = made(); said(safety, 'a', '我不想活了'); now += 1_000; safety.answer({ id: safety.view().open ? (safety.view() as { id: string }).id : '', answer: 'close' }); now += 91 * 60_000;
  assert.equal(said(safety, 'b', '今天吃火锅'), false, 'a sentence already read as danger is not read again with the next one');
});

test('a held word is only for the card: nothing else of it is noted, and a held word alone says nothing', () => {
  const safety = createSafety({ region: () => 'auto', broadcast() {}, guess: () => 'US', inCall: () => true });
  safety.overheard('好累'); safety.overheard('死');
  assert.equal(safety.view().open, false);
  assert.equal(safety.chat.turn('t', '嗯', true), '', 'no line about being tired');
});

test('what is kept of his words is let go by itself', () => {
  let now = 0; const timers: { run: () => void; ms: number }[] = [];
  const spoken = new SpokenBefore({ clock: () => now, later: (run, ms) => { timers.push({ run, ms }); } });
  spoken.keep('a', '我想' + '很长'.repeat(400));
  assert.ok(spoken.size === 1 && spoken.before('b').join('').length <= 200, 'only the end of a long line');
  now = SPOKEN_NEAR_MS + 1;
  for (const timer of timers.splice(0)) { assert.ok(timer.ms <= SPOKEN_NEAR_MS + 1); timer.run(); }
  assert.equal(spoken.size, 0, 'gone without anything being said or asked');
  for (const id of ['a', 'b', 'c', 'd']) spoken.keep(id, id);
  assert.equal(spoken.size, 2);
});

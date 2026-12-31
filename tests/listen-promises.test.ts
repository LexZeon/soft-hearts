// What 「和她一起听」 says about words (docs/claude/2026-12-27-promises.md): "calls and meetings, sound that is only talking, are not kept", and "the raw text
// is cleared". Played through the real listen core, the real watch session and its notes on disk (tests/helpers/watch-together-run.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { watchRun } from './helpers/watch-together-run';
import type { ListenProactive } from '../electron/senses/listen-together/proactive';
import { SenseRouterHost } from '../electron/senses/sense-router/host';

const MEETING = ['第三季度的预算要砍两成', '这件事先不要告诉客户', '小王下周就要走了', '合同的尾款还没有到账', '新的报价我晚点发群里', '服务器密码改过了', '那我们周四再对一遍'];
const SHOW = ['师傅，这块表还走吗', '走是走，就是每天慢三分钟', '那三分钟去哪儿了', '你爷爷当年也这么问我', '慢下来的都是舍不得的', '后来他再也没有回来', '钟一响，他就把门打开'];
type Run = Awaited<ReturnType<typeof watchRun>>;
const kept = async (run: Run) => (await run.watch.notes.list('gene')).filter(note => note.kind === 'summary');
const inAny = (prompts: readonly string[], lines: readonly string[]) => lines.filter(line => prompts.some(prompt => prompt.includes(line)));
async function withRun(body: (run: Run) => Promise<void>): Promise<void> { const run = await watchRun({ on: false }); try { await body(run); } finally { run.holdSummaries(false); run.answerSummaries(); await run.end(); } }

test('a meeting (only talking) while watching together is never written up, sent to the small model or saved', () => withRun(async run => {
  run.kind('talk');
  for (const line of MEETING) { run.say(line); await run.tick(8); }
  await run.tick(220);
  assert.deepEqual(inAny(run.prompts, MEETING), []);
  assert.deepEqual(await kept(run), []);
}));

test('a show and a meeting in one stretch: only the show goes into the summary', () => withRun(async run => {
  for (const [i, line] of SHOW.entries()) {
    run.kind('show'); await run.tick(1); run.say(line, 900);
    run.kind('talk'); await run.tick(1); run.say(MEETING[i]!, 900);
  }
  await run.tick(230);
  assert.equal((await kept(run)).length >= 1, true, 'the show is still written up');
  assert.deepEqual(inAny(run.prompts, SHOW), SHOW);
  assert.deepEqual(inAny(run.prompts, MEETING), []);
}));

test('words heard before the sound was judged: out while undecided, out once it is talk, in once it is a show', async () => {
  for (const [then, expected] of [['talk', []], [null, []], ['show', SHOW]] as const) await withRun(async run => {
    run.kind('unsure');
    for (const line of SHOW) { run.say(line); await run.tick(2); }
    if (then) run.kind(then);
    await run.tick(230);
    assert.deepEqual(inAny(run.prompts, SHOW), expected, String(then));
  });
});

test('a song still open may yet turn out to be somebody talking: its words wait, and go nowhere when it is taken back', () => withRun(async run => {
  run.kind('music'); const since = run.now();
  for (const line of MEETING) { run.say(line); await run.tick(4); }
  await run.tick(200);
  run.kind('unsure', since); // the host takes the song back: it was talking over a loop
  await run.tick(60);
  assert.deepEqual(inAny(run.prompts, MEETING), []);
  assert.deepEqual(await kept(run), []);
}));

test('the user\'s own message still brings the last things heard, a meeting too (2026-11-07)', () => withRun(async run => {
  run.kind('talk');
  run.say(MEETING[0]!); await run.tick(4); run.say(MEETING[1]!); await run.tick(4);
  const block = run.turn('晚上吃什么好呢').block;
  assert.ok(block.includes(MEETING[0]!) && block.includes(MEETING[1]!));
}));

test('the words for a line she says by herself never hold a meeting; the show\'s stay', () => withRun(async run => {
  run.kind('show'); run.say(SHOW[0]!); await run.tick(5);
  run.kind('talk'); run.say(MEETING[0]!); await run.tick(5);
  const words = run.listen.core.heardLately('gene') ?? '';
  assert.ok(words.includes(SHOW[0]!)); assert.ok(!words.includes(MEETING[0]!));
}));

// ---- 「清空原文」 ----

const LINE = '特征台词是灯塔里的油撑不到天亮';
for (const kind of ['show', 'talk', 'unsure', 'music'] as const) test(`cleared raw text does not ride with the next message (${kind})`, () => withRun(async run => {
  run.kind(kind); run.say(LINE); await run.tick(3);
  if (kind !== 'unsure') assert.ok(run.turn('晚上吃什么好呢').block.includes(LINE), 'there before the clear');
  run.listen.clearRaw();
  for (const text of ['晚上吃什么好呢', '刚才那段讲了什么', '这视频讲了什么']) {
    const t = run.turn(text);
    assert.ok(!t.ask.current(t.block).includes(LINE), text);
  }
}));

test('clearing keeps what was seen and her notes, and the watching goes on', () => withRun(async run => {
  run.kind('show'); run.show(1); await run.tick(12);
  for (const line of SHOW) { run.say(line); await run.tick(4); }
  const seen = run.session.scene('gene')!.filter(entry => entry.kind === 'seen').length;
  assert.ok(seen > 0);
  const notes = (await run.watch.notes.list('gene')).length;
  run.listen.clearRaw();
  const after = run.session.scene('gene')!;
  assert.equal(after.filter(entry => entry.kind === 'seen').length, seen); assert.equal(after.some(entry => entry.kind === 'heard'), false);
  assert.equal((await run.watch.notes.list('gene')).length, notes);
  await run.tick(4); run.say('清空以后的新台词'); await run.tick(2);
  assert.ok(run.turn('晚上吃什么好呢').block.includes('清空以后的新台词'));
}));

test('a message put together before the clear leaves without the cleared words', () => withRun(async run => {
  run.kind('show'); run.say(LINE); await run.tick(3);
  const t = run.turn('晚上吃什么好呢');
  assert.ok(t.block.includes(LINE));
  run.listen.clearRaw();
  assert.ok(!t.ask.current(`前面${t.block}后面`).includes(LINE));
}));

test('a summary being written when the text is cleared is not kept', () => withRun(async run => {
  run.kind('show');
  for (const line of SHOW) { run.say(line); await run.tick(4); }
  await run.tick(100); run.holdSummaries(true); await run.tick(120);
  assert.equal(run.summariesWaiting(), 1);
  run.listen.clearRaw(); assert.equal(run.summarySignals.at(-1)!.aborted, true, 'the small model is stopped too');
  run.holdSummaries(false); run.answerSummaries(); await run.session.settled();
  assert.deepEqual(await kept(run), []);
  assert.equal(run.session.scene('gene')!.some(entry => entry.kind === 'summary'), false);
}));

test('a piece recorded before the clear and recognized after it is dropped; what is said after the clear is heard', () => withRun(async run => {
  run.kind('show'); await run.tick(5);
  run.listen.clearRaw(); await run.tick(2);
  run.say(LINE, 6_000);
  assert.equal(run.listen.core.recentHeard()?.includes(LINE) ?? false, false);
  assert.equal(run.session.scene('gene')!.some(entry => entry.text.includes(LINE)), false);
  run.say('清空以后的新台词', 1_000);
  assert.ok(run.listen.core.recentHeard()?.includes('清空以后的新台词'));
}));

// ---- the two other ways the cleared words were on their way to Claude ----

test('a look at the heard words asked before the clear: its facts are not said, not kept for later turns and not carried', async () => {
  const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  for (const [when, join] of [['facts', 'line'], ['line', 'line'], ['carried', 'carry'], ['never', 'line']] as const) {
    let round = 0, answer: ((text: string) => void) | null = null, say: ((text: string) => void) | null = null;
    const kept: string[] = [], published: string[] = [];
    const router = new SenseRouterHost({ enabled: () => true, on: () => ({ camera: false, screen: false, transcript: true }), identity: () => 'i', conversation: () => 'c', capture: async () => null,
      heard: () => LINE, heardRound: () => round, character: () => ({ id: 'gene', persona: 'P', language: '' }), mood: () => '', free: () => true, speechStyle: () => {}, archive: async () => {},
      ask: (_prompt, system) => system.includes('感知判定员') ? Promise.resolve('{"senses":["transcript"]}') : new Promise<string>(resolve => { answer = resolve; }),
      line: () => new Promise<string>(resolve => { say = resolve; }), publish: message => { published.push(message.text); queueMicrotask(() => router.done(true, { id: message.id, shown: true })); return true; },
      watch: { open: () => {}, summary: facts => { kept.push(facts); } } });
    router.userTurn('m', '他们刚才说什么', { merged: false, join, scope: join === 'carry' ? 's' : '' });
    router.firstChar('m'); await flush();
    assert.ok(answer, 'the small model was asked');
    if (when === 'facts') round++;
    (answer as (text: string) => void)('台词说灯塔里的油撑不到天亮了。'); await flush();
    if (when === 'carried') { round++; assert.deepEqual(router.takeCarried('s', 'next', '嗯'), [], when); router.dispose(); continue; }
    router.replyDone('m', true, '嗯'); await flush();
    if (when === 'line') round++;
    if (when !== 'facts') { assert.ok(say, when); (say as (text: string) => void)('{"text":"那盏灯还亮着吗"}'); await flush(); }
    assert.equal(kept.length, when === 'facts' ? 0 : 1, when);
    assert.equal(published.length, when === 'never' ? 1 : 0, when);
    router.dispose();
  }
});

test('her own line at a pause, being written from the last words, is taken back by the clear; her note can still be spoken of', () => withRun(async run => {
  const prompts: string[] = [], offers: string[] = [], signals: AbortSignal[] = [];
  const session = { owner: 1, sessionId: 's', startedAt: 0, captureReadyAt: 0, mode: 'movie' as const, scope: { characterId: 'gene', providerScope: 'p' }, contextIdentity: 'x' };
  let answer: ((text: string) => void) | null = null;
  run.listen.comments({ gate: { busy: false, setScope() {}, tryAcquire: () => { const c = new AbortController(); return { signal: c.signal, commit: () => true, cancel: () => c.abort() }; } },
    currentSession: () => session, canComment: () => true, persona: () => 'P', moodText: () => '', generate: (prompt, signal) => { prompts.push(prompt); signals.push(signal); return new Promise<string>(resolve => { answer = resolve; }); },
    offer: value => { offers.push(value.text); } }, { clear() {}, noteTranscript() {}, nextSourceObservation: () => undefined, interrupt() {}, observe() {}, awaitingPresentation: () => null, acknowledge: async () => null, acceptUserTurn: async () => {} }, () => null);
  const line = (run.listen as unknown as { proactive: ListenProactive }).proactive;
  const note = { id: 'ln-a', characterId: 'gene', segmentId: 'a', kind: 'show', startedAt: run.now(), endedAt: run.now(), what: '剧', gist: '修表', mood: '', points: [], mention: true, hook: '那块表', local: false, languages: [], createdAt: 1, updatedAt: 1, rolls: 0, talkedAt: null };
  (run.listen.core as unknown as { file: { notes: unknown[] } }).file.notes.push(note);
  (line as unknown as { deps: { will: () => boolean } }).deps.will = () => true;
  run.kind('show'); run.say(LINE); await run.tick(2);
  line.candidate(note as never, 'paused');
  const source = line.nextSourceObservation()!;
  line.observe({ token: 't', snapshot: { cue: { id: 'q', kind: 'speech', at: run.now(), until: run.now() + 40_000, source } } } as never);
  assert.ok(prompts[0]?.includes(LINE), 'the last words were in it');
  run.listen.clearRaw();
  assert.equal(signals[0]!.aborted, true);
  (answer as unknown as (text: string) => void)('{"comment":"灯塔里的油真的不够了吗"}'); await run.tick(1);
  assert.deepEqual(offers, []);
}));

test('after a meeting alone nothing is saved, and the control window still offers the clear: the words are in memory', () => withRun(async run => {
  assert.equal(run.listen.view().raw.lately, undefined);
  run.kind('talk'); run.say(MEETING[0]!); await run.tick(4);
  assert.deepEqual([run.listen.view().raw.segments, run.listen.view().raw.lately], [0, true]);
  assert.equal(run.listen.clearRaw().raw.lately, undefined);
}));

test('a summary already written, and the listen note, go when the words in it turn out to be a meeting; a summary of the pictures stays', async () => {
  for (const words of [true, false]) await withRun(async run => {
    run.kind('show'); const since = run.now(); run.show(0); await run.tick(4);
    for (let i = 0; i < 7; i++) { run.show(i); if (words) run.say(MEETING[i]!); await run.tick(16); }
    await run.tick(200);
    const before = (await kept(run)).length; assert.ok(before > 0, 'written up');
    run.kind('talk', since); await run.tick(3); await run.session.settled();
    assert.equal((await kept(run)).length, words ? 0 : before);
    assert.equal(run.session.scene('gene')!.some(entry => entry.kind === 'summary'), !words);
    assert.deepEqual(run.listen.core.snapshot().segments.flatMap(segment => segment.pieces), []); assert.deepEqual(run.listen.core.snapshot().notes, []);
  });
});

test('once a stretch is written up, the talk that was left out of it is not kept on the timeline any longer than the rest', () => withRun(async run => {
  run.kind('show'); run.show(1); await run.tick(6);
  for (let i = 0; i < 5; i++) {
    run.kind('talk'); await run.tick(3); run.say(MEETING[i]!, 1_000); await run.tick(1);
    run.kind('show'); await run.tick(4); run.show(i); run.say(SHOW[i]!, 1_000); await run.tick(8);
  }
  for (let i = 0; i < 200 && !(await kept(run)).length; i++) await run.tick(1);
  const scene = run.session.scene('gene')!, summary = scene.find(entry => entry.kind === 'summary')!;
  assert.ok(summary);
  assert.deepEqual(scene.filter(entry => entry.kind === 'heard' && entry.at <= summary.at).map(entry => entry.text), []);
}));

test('a summary of pictures alone is not the raw text: the clear leaves it to be written', () => withRun(async run => {
  run.kind('show');
  for (let i = 0; i < 11; i++) { run.show(i); await run.tick(16); }
  run.holdSummaries(true); for (let i = 0; i < 40 && !run.summariesWaiting(); i++) await run.tick(4);
  assert.equal(run.summariesWaiting(), 1); assert.deepEqual(await kept(run), []);
  run.listen.clearRaw(); assert.equal(run.summarySignals.at(-1)!.aborted, false);
  run.holdSummaries(false); run.answerSummaries(); await run.session.settled();
  assert.equal((await kept(run)).length, 1);
}));

test('the clear is offered as long as any heard line can still go to her: undecided, then quiet, it is only on the watch timeline', () => withRun(async run => {
  let told = 0; (run.listen as unknown as { deps: { changed?: () => void } }).deps.changed = () => { told++; };
  run.kind('unsure'); run.say(LINE); await run.tick(2); run.kind('quiet'); await run.tick(100);
  assert.ok(run.turn('晚上吃什么好呢').block.includes(LINE), 'it still goes with the next message');
  assert.equal(run.listen.view().raw.lately, true);
  assert.equal(run.listen.clearRaw().raw.lately, undefined);
  assert.ok(!run.turn('晚上吃什么好呢').block.includes(LINE));
  await run.tick(5); run.listen.followLately(); told = 0; run.say(MEETING[0]!); told = 0; run.listen.followLately(); run.listen.followLately(); assert.equal(told, 1, 'an open page hears of it, once');
}));

test('the talk at the very end of a stretch written up goes with it too: no later message takes it along', () => withRun(async run => {
  run.kind('show'); run.show(1); await run.tick(2);
  for (const line of ['一', '二', '三', '四', '五', '六'].map(n => `第${n}句台词说到了那块表`)) { run.say(line, 500); await run.tick(2); }
  run.kind('talk'); run.say(MEETING[0]!, 500); await run.tick(1); run.kind('show');
  for (let i = 0; i < 230 && !(await kept(run)).length; i++) await run.tick(1);
  assert.equal((await kept(run)).length, 1, 'fixture: the stretch is written up');
  assert.deepEqual(run.session.scene('gene')!.filter(entry => entry.text.includes(MEETING[0]!)), []);
  for (let i = 0; i < 2; i++) assert.equal(run.turn('晚上吃什么').ask.block.includes(MEETING[0]!), false);
}));

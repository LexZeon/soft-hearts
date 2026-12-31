// A stopped reply together with the other things on the same road (docs/claude/2026-12-23-refusal.md, 复查): the check that asks her once
// more (reply-again.ts), the retry after two stops, her closer look, her private marks, a supersede while she is retried, and a request
// that fails for another reason after a stop. The parts are the app's real ones, stacked as in a typed turn (helpers/refused-world.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ClaudeStreamReader } from '../electron/brain/claude';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { APP_AGAIN_MARKER } from '../shared/brain/opening-marker';
import { refusedTurnEvents } from './fixtures/refused-stream.mjs';
import { M, TAIL, refusedWorld, type Msg, type Plan } from './helpers/refused-world';
import { until } from './helpers/until';

const GOOD: Msg = { text: M + '我在这儿呢。' + TAIL };
const HERE = '我在这儿呢。';
/** Nothing of the app's or of the protocol's own may be on screen. */
const INNER = /<|>|sh-|⟦|⟧|⟪|⟫|"context"|"delta"|API Error|safeguard/u;
type World = Awaited<ReturnType<typeof refusedWorld>>;
type Said = Awaited<ReturnType<World['say']>>;
async function withWorld(run: (world: World) => Promise<void>): Promise<void> {
  const world = await refusedWorld();
  try { await run(world); } finally { await world.cleanup(); }
}
/** Screen, voice and archive say the same, once, with nothing of the protocol's in it. */
function consistent(seen: Said, label: string): void {
  assert.doesNotMatch(seen.shown, INNER, label);
  assert.equal(seen.heard.trim(), seen.shown.trim(), `${label}: what is read is what is shown`);
  assert.ok(seen.saved.length <= 1, `${label}: one row, not ${seen.saved.length}`);
  if (seen.saved.length) assert.equal(seen.saved[0]!.content.trim(), seen.shown.trim(), `${label}: the archive holds what was shown`);
}

test('a mark cut in half by the stop never shows: the private tail, the opening marker, a beat', () => withWorld(async world => {
  for (const cut of ['<', '<s', '<sh', '<sh-', '<sh-st', '<sh-state', '<sh-op', '⟦no', '⟪keep-pl', '⟦look-ca']) {
    for (const second of [GOOD, { refused: true }]) {
      const seen = await world.say([{ messages: [{ text: M + '嗯，我在。\n' + cut, refused: true }, second] }]);
      consistent(seen, cut);
      assert.match(seen.shown, /^嗯，我在。/u, cut);
      // "<sh-" behind her words is her tail beginning: she had said it all, so nothing is said twice.
      if (second === GOOD && !cut.startsWith('<sh-st') && cut !== '<sh-') assert.ok(seen.shown.includes(HERE), cut);
    }
    const nothing = await world.say([{ messages: [{ text: '别人家的再懂\n' + cut, refused: true }, { refused: true }] }, { messages: [GOOD] }]);
    consistent(nothing, cut);
    assert.equal(nothing.shown.trim(), HERE, cut);
  }
}));

test('stopped with nothing out, then a scrap: she is asked once more, as for any reply', () => withWorld(async world => {
  const seen = await world.say([{ messages: [{ refused: true }, { text: '分 2026-12-23。' }] }, { messages: [GOOD] }]);
  consistent(seen, 'scrap after a stop');
  assert.deepEqual([seen.shown.trim(), seen.calls], [HERE, 2]);
  const after = await world.say([{ messages: [{ refused: true }, { refused: true }] }, { messages: [{ text: '分 2026-12-23。' }] }, { messages: [GOOD] }]);
  consistent(after, 'scrap from the retry');
  assert.deepEqual([after.shown.trim(), after.calls], [HERE, 3]);
}));

test('the words of a twice-stopped message never come back in front of the retry, marker or not', () => withWorld(async world => {
  const seen = await world.say([{ messages: [{ text: '别人家的再懂', refused: true }, { refused: true }] }, { messages: [{ text: '⟦tilt⟧我在这儿呢。' + TAIL }] }]);
  consistent(seen, 'retry without its marker');
  assert.equal(seen.shown.trim(), HERE);
}));

test('a private tail only named in a stopped plan does not swallow the answer', () => withWorld(async world => {
  const seen = await world.say([{ messages: [{ text: 'Then <sh-state-{N}> after. ', refused: true }, GOOD] }]);
  consistent(seen, 'tail named in planning');
  assert.equal(seen.shown.trim(), HERE);
}));

test('a closer look asked in a stopped message is not taken, and does not eat the answer', () => withWorld(async world => {
  for (const first of [M + '让我看看⟦look-screen⟧', '⟦look-screen⟧']) {
    const seen = await world.say([{ messages: [{ text: first, refused: true }, GOOD] }, { messages: [{ text: M + '看到啦。' }] }]);
    consistent(seen, first);
    assert.ok(seen.shown.includes(HERE), first);
    assert.deepEqual([seen.captured, seen.calls], [[], 1], first);
  }
}));

test('the request after a stop failing for quota or login is that outage, not a refusal', () => {
  for (const notice of ["You've hit your usage limit · resets 11pm", 'Invalid API key · Please run /login', 'API Error: 529 overloaded_error']) {
    let text = '';
    const reader = new ClaudeStreamReader((type, value) => { if (type === 'delta') text += value; });
    const events = refusedTurnEvents([{ text: M + '别人家的再懂', refused: true }, {}]) as Array<Record<string, any>>;
    const stop = events.findIndex(event => event.event?.type === 'message_stop');
    let verdict = 'ok';
    for (const event of [...events.slice(0, stop + 1), { type: 'result', subtype: 'success', is_error: true, stop_reason: 'stop_sequence', result: notice }]) verdict = reader.consumeEvent(event);
    assert.equal(verdict, 'stop', notice);
    assert.ok(reader.failure, notice);
    assert.ok(text.endsWith('……'), 'the words already out still trail off');
  }
});

test('more sentences arriving while she is retried: that retry is dropped, nothing of it comes late', () => withWorld(async world => {
  let supersede: (() => boolean) | null = null;
  const run = world.say([{ messages: [{ refused: true }, { refused: true }] }, { messages: [GOOD], delay: 5_000 }], { control: { started: give => { supersede = give; } } });
  await until(async () => await world.calls() >= 2, 'the retry, a second process, slowly answering');
  assert.equal(supersede!(), true);
  const seen = await run;
  assert.deepEqual([seen.shown, seen.error, seen.outcome?.superseded], ['', null, true]);
}));

test('asked once more and stopped with words out: they stay, trailed off, as any stopped reply', () => withWorld(async world => {
  const seen = await world.say([{ messages: [{ text: '分 2026-12-23。' }] }, { messages: [{ text: M + '我想', refused: true }, { refused: true }] }]);
  consistent(seen, 'stopped again');
  assert.deepEqual([seen.shown.trim(), seen.error, seen.saved[0]?.status], ['我想……', null, 'complete']);
}));

// The reply protocol on its own: the check that asks once more holds a stopped message back most of the time, not by promise.
test('the reply protocol starts over at the app’s mark, and does not say a reply twice', () => {
  const protocol = () => { const out = { shown: '' }; return { out, reader: new MoodReplyProtocol(text => { out.shown += text; }, { opening: 'fixed', chineseChat: true, userText: '你好' }) }; };
  for (const front of ['兼顾一下', 'Keep it warm.\n', (start: string) => start + '\n']) {
    const { out, reader } = protocol();
    reader.push(typeof front === 'string' ? front : front(reader.start));
    reader.push(APP_AGAIN_MARKER + M + '我在这儿呢。');
    reader.finish();
    assert.equal(out.shown.trim(), HERE, String(front));
  }
  const { out, reader } = protocol();
  reader.push('嗯，我在。\n' + reader.start + '{"context":');
  reader.push(APP_AGAIN_MARKER + M + '我一直在这儿。');
  reader.finish();
  assert.equal(out.shown.trim(), '嗯，我在。', 'a reply without its marker was already on screen with its tail behind it');
});

// Hundreds of turns: replies of real shape cut anywhere, stopped, asked again, or stopped by the user in the middle.
test('random turns: screen, voice and archive agree, nothing private ever shows, never more than three messages', () => withWorld(async world => {
  let seed = Number(process.env.SOFT_FUZZ_SEED) || 20261223;
  const turns = Number(process.env.SOFT_FUZZ_TURNS) || 250;
  const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const pick = <T>(list: readonly T[]): T => list[random(list.length)]!;
  const WORDS = ['嗯，我在听。', '别人家的再懂，', '"I am here",', '一共是 3.14', '「过来坐」', '⟦tilt⟧', '……', 'hello world', '好不好呀？', '\n', '（轻轻）', '⟦look-screen⟧'];
  const reply = (): string => (pick([M, M, M, '', 'Keep it warm.\n' + M]) as string) + Array.from({ length: random(4) + 1 }, () => pick(WORDS)).join('') + pick([TAIL, TAIL, '']);
  const message = (refused: boolean): Msg => { const full = reply(); return { text: refused ? full.slice(0, random(full.length + 1)).replace(/(sh-state-)\{N?$/u, '$1a1') : full, ...(refused ? { refused } : {}) }; };
  const plan = (): Plan => { const shape = random(5); return { messages: shape < 2 ? [message(false)] : shape < 4 ? [message(true), message(false)] : [message(true), message(true)] }; };
  for (let turn = 0; turn < turns; turn++) {
    const plans = [plan(), plan(), plan(), plan()], abortAfter = random(8) === 0 ? random(5) + 1 : undefined;
    const label = `seed ${process.env.SOFT_FUZZ_SEED ?? 'default'} turn ${turn} ${JSON.stringify(plans)} abort ${abortAfter}`;
    const seen = await world.say(plans, abortAfter ? { abortAfter } : {});
    assert.doesNotMatch(seen.shown, INNER, label);
    assert.ok(seen.saved.length <= 1, label);
    // Beats alone are a reply too (she only acts it: a grey line, not this stream).
    if (!seen.error && !(!seen.shown.trim() && label.includes('⟦'))) { assert.ok(seen.shown.trim(), `${label}: a complete turn says something`); consistent(seen, label); assert.equal(seen.saved[0]?.status, 'complete', label); }
    assert.ok(seen.calls <= 3, `${label}: ${seen.calls} messages`);
    world.availability.success(); // three quiet failures in a row are another test's matter
  }
}));

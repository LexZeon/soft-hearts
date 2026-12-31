// 她的一天 (I-287 step 1c): the inner loop's side. The loop asks a source before the call it makes anyway and hands the extra fields over only for an answer whose usual
// decision is valid. Without a source (or with one that gives nothing) the loop is as it was: the same arguments to the prompt, the same reading of the answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { InnerLoop, type InnerLoopDependencies } from '../electron/initiative/inner-loop/inner-loop';
import { beginDay, splitDayAnswer, type InnerLoopDayCall, type InnerLoopDayFields, type InnerLoopDaySource } from '../electron/initiative/inner-loop/her-day';
import { INNER_LOOP_DAY_FIELDS_NOTE, buildInnerLoopPrompt, type InnerLoopPromptInput } from '../shared/initiative/inner-loop';
import { DEFAULT_MOOD_PARAMETERS, type MoodCue } from '../shared/foundation/mood';

const flush = async () => { for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve)); };
const awake = { asleep: false, drowsy: false, night: false, quiet: false };

function harness(answer: string | (() => Promise<{ text: string }>), source: InnerLoopDaySource | undefined, overrides: Partial<InnerLoopDependencies> = {}) {
  const state = { now: 1_000_000, character: 'gene' };
  const gate = new ProactiveSpeechGate(() => state.now); gate.setScope('scope');
  const log = { promptArgs: [] as unknown[][], realized: [] as string[], settled: [] as InnerLoopDayFields[] };
  const loop = new InnerLoop({
    gate, clock: () => state.now, createId: () => 'realized',
    enabled: () => true, canStart: () => true, current: () => true,
    scope: () => ({ characterId: state.character, gateScope: 'scope' }), parameters: () => DEFAULT_MOOD_PARAMETERS, quiet: () => awake,
    prompt: (...args) => { log.promptArgs.push(args.slice(1)); return 'prompt'; },
    decide: async () => (typeof answer === 'string' ? { text: answer } : answer()),
    realize: (_claim, kind) => { log.realized.push(kind); }, releaseSpeech: () => {}, offer: () => {},
    present: async () => true, presentationCurrent: () => true, archive: async () => {},
    ...(source ? { herDay: source } : {}),
    ...overrides,
  });
  const cue = (id = 'motion-cue'): MoodCue => ({ id, kind: 'motion', at: state.now, until: state.now + 3_000 });
  return { loop, state, log, cue, dispose: () => { loop.dispose(); gate.dispose(); } };
}

const callWith = (log: { settled: InnerLoopDayFields[] }, text = '她的一天的几行'): InnerLoopDayCall => ({ text, settle: async fields => { log.settled.push(fields); } });

test('no source, or a source with nothing to add: the prompt gets the arguments it always got and the answer is read as it always was', async () => {
  const bare = harness('{"action":"look"}', undefined);
  bare.loop.offerOpportunity(bare.cue()); await flush();
  const empty = harness('{"action":"look"}', { begin: async () => null });
  empty.loop.offerOpportunity(empty.cue()); await flush();
  assert.deepEqual(empty.log.promptArgs, bare.log.promptArgs, 'the same arguments, none added');
  assert.equal(bare.log.promptArgs[0].length, 2);
  // An answer with a "day" field is not a valid decision when nothing was asked for it (as before).
  const extra = harness('{"action":"look","day":{"text":"哼了首歌"}}', { begin: async () => null });
  extra.loop.offerOpportunity(extra.cue()); await flush();
  assert.deepEqual(extra.log.realized, []);
  bare.dispose(); empty.dispose(); extra.dispose();
});

test('a call that carries her day: the text goes in as the last argument of the prompt, the extra fields are handed over, the usual decision is still made', async () => {
  const log = { settled: [] as InnerLoopDayFields[] };
  const h = harness('{"action":"look","day":{"block":"s0900","text":"哼了首歌"}}', { begin: async id => { assert.equal(id, 'gene'); return callWith(log, '这一段的事实'); } });
  Object.assign(h.log, { settled: log.settled });
  h.loop.offerOpportunity(h.cue()); await flush();
  assert.equal(h.log.promptArgs[0].at(-1), '这一段的事实');
  assert.deepEqual(h.log.realized, ['look']);
  assert.deepEqual(log.settled, [{ day: { block: 's0900', text: '哼了首歌' }, hasAway: false }]);
  h.dispose();
  // "away" with an empty list is a field (the stretch is written about); a string is not.
  const empty = { settled: [] as InnerLoopDayFields[] };
  const e = harness('{"action":"none","away":[]}', { begin: async () => callWith(empty) });
  e.loop.offerOpportunity(e.cue()); await flush();
  assert.deepEqual(empty.settled, [{ away: [], hasAway: true }]);
  const text = { settled: [] as InnerLoopDayFields[] };
  const t = harness('{"action":"none","away":"一些话"}', { begin: async () => callWith(text) });
  t.loop.offerOpportunity(t.cue()); await flush();
  assert.deepEqual(text.settled, [{ hasAway: false }]);
  e.dispose(); t.dispose();
});

test('an answer whose usual decision is void: nothing is said or done, but her day\'s fields are still taken (they do not depend on the speaking decision); a JSON-less answer has none', async () => {
  const day = { text: '哼了首歌' };
  const cases: Array<[string, InnerLoopDayFields[]]> = [
    ['{"action":"dance","day":{"text":"哼了首歌"}}', [{ day, hasAway: false }]],
    ['{"action":"look","mood":"happy","away":[]}', [{ away: [], hasAway: true }]],
    ['{"day":{"text":"哼了首歌"}}', [{ day, hasAway: false }]],
    [`{"action":"speak","text":"${'长'.repeat(40)}","day":{"text":"哼了首歌"}}`, [{ day, hasAway: false }]],
    ['```json\n{"action":"dance","away":[{"block":"2026-12-09/u2210","text":"睡了"}]}\n```', [{ away: [{ block: '2026-12-09/u2210', text: '睡了' }], hasAway: true }]],
    ['not json', []],
    ['', []],
  ];
  for (const [answer, expected] of cases) {
    const log = { settled: [] as InnerLoopDayFields[] };
    const h = harness(answer, { begin: async () => callWith(log) });
    h.loop.offerOpportunity(h.cue()); await flush();
    assert.deepEqual(log.settled, expected, answer);
    assert.deepEqual(h.log.realized, [], 'the void decision did nothing: ' + answer);
    h.dispose();
  }
});

test('an answer that comes after a cancellation or a switch of character is dropped before it is read', async () => {
  for (const how of ['cancel', 'switch', 'dispose'] as const) {
    const log = { settled: [] as InnerLoopDayFields[] };
    let release!: (value: { text: string }) => void;
    const h = harness(() => new Promise(resolve => { release = resolve; }), { begin: async () => callWith(log) });
    h.loop.offerOpportunity(h.cue()); await flush();
    if (how === 'cancel') h.loop.cancel();
    else if (how === 'switch') h.state.character = 'someone-else';
    else h.loop.dispose();
    release({ text: '{"action":"look","day":{"text":"哼了首歌"}}' }); await flush();
    assert.deepEqual(log.settled, [], how);
    assert.deepEqual(h.log.realized, [], how);
    h.dispose();
  }
});

test('the call is made for the character of the claim, even when another one is shown by the time the answer comes', async () => {
  const asked: string[] = [];
  const h = harness('{"action":"none"}', { begin: async id => { asked.push(id); return null; } });
  h.loop.offerOpportunity(h.cue()); await flush();
  assert.deepEqual(asked, ['gene']);
  h.dispose();
});

test('a source that is slow, fails or gives an empty text adds nothing; the call goes on', async () => {
  const slow = await beginDay({ begin: () => new Promise(() => {}), waitMs: () => 20 }, 'gene');
  assert.equal(slow, null);
  const failing = await beginDay({ begin: async () => { throw new Error('disk'); } }, 'gene');
  assert.equal(failing, null);
  const empty = await beginDay({ begin: async () => ({ text: '  ', settle: async () => {} }) }, 'gene');
  assert.equal(empty, null);
  const log = { settled: [] as InnerLoopDayFields[] };
  const h = harness('{"action":"look"}', { begin: () => new Promise(() => {}), waitMs: () => 20 });
  h.loop.offerOpportunity(h.cue());
  await new Promise(resolve => setTimeout(resolve, 80)); await flush();
  assert.deepEqual(h.log.realized, ['look'], 'the usual decision was made without her day');
  assert.deepEqual(log.settled, []);
  h.dispose();
});

test('a settle that fails or never ends does not change what the loop does', async () => {
  const h = harness('{"action":"look","day":{"text":"哼了首歌"}}', { begin: async () => ({ text: 'x', settle: () => { throw new Error('boom'); } }) });
  h.loop.offerOpportunity(h.cue()); await flush();
  assert.deepEqual(h.log.realized, ['look']);
  const slow = harness('{"action":"look","day":{"text":"哼了首歌"}}', { begin: async () => ({ text: 'x', settle: () => new Promise(() => {}) }) });
  slow.loop.offerOpportunity(slow.cue()); await flush();
  assert.deepEqual(slow.log.realized, ['look']);
  h.dispose(); slow.dispose();
});

test('splitDayAnswer: "day" and "away" come out, the rest is left for the usual reading; anything else comes back as it was', () => {
  assert.deepEqual(splitDayAnswer('{"action":"look","day":{"text":"a"}}'), { decision: '{"action":"look"}', fields: { day: { text: 'a' }, hasAway: false } });
  assert.deepEqual(splitDayAnswer('```json\n{"action":"none","away":[{"text":"a"}]}\n```'), { decision: '{"action":"none"}', fields: { away: [{ text: 'a' }], hasAway: true } });
  assert.deepEqual(splitDayAnswer('{"action":"speak","text":"嗨","day":{"text":"a"},"away":[]}'), { decision: '{"action":"speak","text":"嗨"}', fields: { day: { text: 'a' }, away: [], hasAway: true } });
  for (const raw of ['not json', '["a"]', '5', '']) assert.deepEqual(splitDayAnswer(raw), { decision: raw, fields: null }, raw);
  const long = `{"action":"none","day":"${'x'.repeat(2000)}"}`;
  assert.equal(splitDayAnswer(long).fields, null, 'longer than the usual reading takes: left alone, and refused there');
});

function promptInput(overrides: Partial<InnerLoopPromptInput> = {}): InnerLoopPromptInput {
  return { persona: '你是 Gene。', mood: '平静。', weights: DEFAULT_MOOD_PARAMETERS.weights, intensity: DEFAULT_MOOD_PARAMETERS.intensity, localMinute: 15 * 60 + 20,
    minutesSinceInteraction: 47, cue: 'speech', allowSpeech: true, quiet: awake, ...overrides };
}

test('the prompt: without her day it is byte for byte what it was; with it the format sentence names the exception and her text comes last', () => {
  const forms: Partial<InnerLoopPromptInput>[] = [{}, { allowSpeech: false }, { cue: 'motion', allowSpeech: false }, { play: true, inviteOnly: true }, { relaxed: true }, { speechLanguage: 'en' }];
  for (const form of forms) {
    const plain = buildInnerLoopPrompt(promptInput(form));
    assert.equal(buildInnerLoopPrompt(promptInput({ ...form, herDay: undefined })), plain);
    assert.equal(buildInnerLoopPrompt(promptInput({ ...form, herDay: '' })), plain);
    assert.equal(buildInnerLoopPrompt(promptInput({ ...form, herDay: '  \n ' })), plain);
    const withDay = buildInnerLoopPrompt(promptInput({ ...form, herDay: 'DAY-TEXT' }));
    if (!form.speechLanguage) assert.ok(withDay.endsWith('\n\nDAY-TEXT'), JSON.stringify(form));
    assert.ok(withDay.includes('DAY-TEXT'));
    assert.ok(!withDay.includes('不要加其他字段'), 'the sentence that says there are no other fields is replaced');
    assert.ok(withDay.includes(INNER_LOOP_DAY_FIELDS_NOTE));
    assert.equal(plain.includes('不要加其他字段'), true, 'and it is still there without her day');
  }
});

// ---- the source is told when a call was cancelled (a call the user spoke over is not an ask that failed) ----

function watchedCall(text = '她的一天的几行') {
  const seen = { settled: 0, cancelled: 0 };
  const call: InnerLoopDayCall = { text, settle: async () => { seen.settled++; }, cancelled: () => { seen.cancelled++; } };
  return { seen, call };
}

test('a call the user spoke over, a switch of character, the app quitting: the source is told once that it was cancelled, and nothing is settled', async () => {
  for (const how of ['cancel', 'switch', 'dispose'] as const) {
    const { seen, call } = watchedCall();
    let release!: (value: { text: string }) => void;
    const h = harness(() => new Promise(resolve => { release = resolve; }), { begin: async () => call });
    h.loop.offerOpportunity(h.cue()); await flush();
    if (how === 'cancel') h.loop.cancel();
    else if (how === 'switch') h.state.character = 'someone-else';
    else h.loop.dispose();
    release({ text: '{"action":"look","day":{"text":"哼了首歌"}}' }); await flush();
    assert.deepEqual(seen, { settled: 0, cancelled: 1 }, how);
    h.dispose();
  }
});

test('cancelled while the source was still being asked: the source is told, and the call is not made', async () => {
  for (const how of ['cancel', 'switch'] as const) {
    const { seen, call } = watchedCall();
    let give!: (value: InnerLoopDayCall) => void, decided = 0;
    const h = harness(async () => { decided++; return { text: '{"action":"look"}' }; }, { begin: () => new Promise(resolve => { give = resolve; }) });
    h.loop.offerOpportunity(h.cue()); await flush();
    if (how === 'cancel') h.loop.cancel(); else h.state.character = 'someone-else';
    give(call); await flush();
    assert.deepEqual(seen, { settled: 0, cancelled: 1 }, how);
    assert.equal(decided, 0, how);
    h.dispose();
  }
});

test('a failure, a timeout or a void answer is an ask that did not work: the source is not told "cancelled"', async () => {
  const failed = watchedCall();
  const first = harness(async () => { throw new Error('network'); }, { begin: async () => failed.call });
  first.loop.offerOpportunity(first.cue()); await flush();
  assert.deepEqual(failed.seen, { settled: 0, cancelled: 0 }, 'a failed call');
  first.dispose();
  assert.deepEqual(failed.seen, { settled: 0, cancelled: 0 }, 'and closing the loop afterwards does not turn it into a cancelled one');

  const slow = watchedCall();
  const second = harness(() => new Promise(() => {}), { begin: async () => slow.call }, { decideTimeoutMs: 20 });
  second.loop.offerOpportunity(second.cue());
  await new Promise(resolve => setTimeout(resolve, 80)); await flush();
  assert.deepEqual(slow.seen, { settled: 0, cancelled: 0 }, 'a call that timed out');
  second.dispose();

  const voided = watchedCall();
  const third = harness('not json at all', { begin: async () => voided.call });
  third.loop.offerOpportunity(third.cue()); await flush();
  assert.deepEqual(voided.seen, { settled: 0, cancelled: 0 }, 'a void answer');
  third.dispose();
});

test('a source that answers too late for this call, or with nothing usable, is told that this was not an ask; one that throws there changes nothing', async () => {
  const late = watchedCall();
  let give!: (value: InnerLoopDayCall) => void;
  assert.equal(await beginDay({ begin: () => new Promise(resolve => { give = resolve; }), waitMs: () => 20 }, 'gene'), null);
  assert.deepEqual(late.seen, { settled: 0, cancelled: 0 }, 'not yet: it has not answered');
  give(late.call); await flush();
  assert.deepEqual(late.seen, { settled: 0, cancelled: 1 });
  const empty = watchedCall('  ');
  assert.equal(await beginDay({ begin: async () => empty.call }, 'gene'), null);
  assert.deepEqual(empty.seen, { settled: 0, cancelled: 1 });
  const used = watchedCall();
  assert.equal(await beginDay({ begin: async () => used.call }, 'gene'), used.call);
  assert.deepEqual(used.seen, { settled: 0, cancelled: 0 }, 'a call that is used is not cancelled');
  // A `cancelled` that throws never reaches the loop.
  let release!: (value: { text: string }) => void;
  const h = harness(() => new Promise(resolve => { release = resolve; }), { begin: async () => ({ text: 'x', settle: async () => {}, cancelled: () => { throw new Error('boom'); } }) });
  h.loop.offerOpportunity(h.cue()); await flush();
  h.state.character = 'someone-else';
  release({ text: '{"action":"look"}' }); await flush();
  assert.deepEqual(h.log.realized, []);
  h.dispose();
});

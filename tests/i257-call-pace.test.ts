// Her pace in a call follows her mood, and a call moves her mood back (docs/claude/2026-12-22-i257-early-think.md, the read/write table):
// at her own baseline nothing at all changes; away from it the waits differ a little, measured in the window's real numbers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { callPace, pacedCallKnobs } from '../shared/behaviors/voice-call/pace';
import { VOICE_CALL_KNOBS as K } from '../shared/behaviors/voice-call/knobs';
import type { CallFillerMood } from '../shared/behaviors/voice-call/choose';
import { VoiceCallHost, type VoiceCallHostPorts } from '../electron/voice/voice-call/host';
import { callMoodMoments } from '../electron/voice/voice-call/mood-events';
import { TurnEndJudge } from '../src/voice/voice-call/turn-end';
import { MOOD_MOMENTS } from '../shared/foundation/mood-moments';
import { MoodMoments } from '../electron/mood/mood-moments';
import { CONTROLS, flush, replyVoiceWorld } from './helpers/reply-voice-world';
import type { VoiceCallView } from '../shared/voice/voice-call';

const CARDS = [{ D: 50, O: 50, E: 50, N: 50, C: 50 }, { D: 72, O: 60, E: 55, N: 65, C: 30 }, { D: 35, O: 40, E: 60, N: 25, C: 55 }];
const at = (card: number, shift: Partial<Record<'D' | 'O' | 'E' | 'N' | 'C', number>>, A = 0.2): CallFillerMood => {
  const baseline = CARDS[card], values = { ...baseline };
  for (const [key, amount] of Object.entries(shift)) values[key as 'D'] += amount!;
  return { baseline, values, A };
};
const STATES = { baseline: {}, lively: { N: 20, D: 15 }, tense: { C: 25 } } as const;

test('at her baseline, below it, with an unknown mood or in an ordinary day\'s tiredness: no pace, the very same numbers', () => {
  for (const card of [0, 1, 2]) for (const mood of [at(card, {}), at(card, { O: 20, E: 20 }), at(card, { N: -15, D: -15, C: -15 }), at(card, {}, 0.6), { ...at(card, {}), A: null }]) {
    assert.equal(callPace(mood), null);
    assert.equal(pacedCallKnobs(K, callPace(mood)), K, 'the knobs themselves, not a copy');
  }
  assert.equal(callPace(null), null); assert.equal(callPace({}), null);
  for (const edge of [0, 100]) { // the ends of the scale: at them there is no pace either
    const card = { D: edge, O: edge, E: edge, N: edge, C: edge };
    assert.equal(callPace({ baseline: card, values: { ...card }, A: 0 }), null, 'baseline ' + edge);
  }
});

test('lively is sooner, sleepy is later, tense takes a breath; always within 15 %, for every character', () => {
  for (const card of [0, 1, 2]) {
    const lively = callPace(at(card, STATES.lively))!, sleepy = callPace(at(card, {}, 0.95))!, tense = callPace(at(card, STATES.tense))!;
    assert.ok(lively.wait < 1 && lively.breathMs === 0); assert.ok(sleepy.wait > 1 && sleepy.awake === 1 && sleepy.breathMs === 0); assert.ok(tense.breathMs >= 50 && tense.wait === 1);
    const waits = (pace: typeof lively) => { const knobs = pacedCallKnobs(K, pace); return [knobs.endpointSilenceMs, knobs.turn.pauseMs, knobs.turn.capMs, knobs.early.quietMs]; };
    const base = [K.endpointSilenceMs, K.turn.pauseMs, K.turn.capMs, K.early.quietMs];
    waits(lively).forEach((ms, i) => assert.ok(ms < base[i])); waits(sleepy).forEach((ms, i) => assert.ok(ms > base[i]));
  }
  for (let D = 0; D <= 100; D += 20) for (let N = 0; N <= 100; N += 20) for (let C = 0; C <= 100; C += 25) for (const A of [0, 0.6, 0.8, 1, 5, NaN]) {
    const pace = callPace({ values: { D, N, C }, baseline: CARDS[1], A });
    if (pace) assert.ok(pace.wait >= 0.85 && pace.wait <= 1.15 && pace.breathMs >= 0 && pace.breathMs <= K.pace.breathMs, JSON.stringify([D, N, C, A, pace]));
  }
  assert.ok(K.pace.quicker <= 0.15 && K.pace.slower <= 0.15);
});

test('her mood never decides that you have finished: the model and its threshold stay the same', () => {
  const paced = pacedCallKnobs(K, callPace(at(0, STATES.lively)));
  assert.deepEqual({ ...paced.turn, pauseMs: 0, capMs: 0 }, { ...K.turn, pauseMs: 0, capMs: 0 });
  assert.equal(paced.bargeIn, K.bargeIn); assert.equal(paced.vad, K.vad);
});

test('the quiet the window waits for, by mood: the same pause is judged at different moments, and a change reaches a call that is on', async () => {
  const askedAt = async (mood: CallFillerMood, during?: CallFillerMood) => {
    let ms = 0, asked = 0;
    const judge = new TurnEndJudge({ ready: true, ask: async () => { asked ||= ms; return null; } }, pacedCallKnobs(K, callPace(mood)).turn, { audio: () => new Float32Array(8), endNow() {} });
    if (during) judge.use(pacedCallKnobs(K, callPace(during)).turn);
    judge.chunk(true, true, 10);
    while (!asked && ms < 1000) { ms += 10; judge.chunk(false, true, 10); await Promise.resolve(); }
    return asked;
  };
  const calm = await askedAt(at(0, {})), lively = await askedAt(at(0, STATES.lively)), sleepy = await askedAt(at(0, {}, 0.95));
  assert.equal(calm, K.turn.pauseMs);
  assert.ok(lively < calm && sleepy > calm, `${lively} < ${calm} < ${sleepy}`);
  assert.equal(await askedAt(at(0, {}), at(0, STATES.lively)), lively);
});

function call(mood: CallFillerMood) {
  const state = { mood, now: 0 }, views: VoiceCallView[] = [], waits: number[] = [], moments: string[] = [], rows: { event: string }[] = [];
  const ports: VoiceCallHostPorts = { now: () => state.now, timers: { set: (run, ms) => { if (ms < 1000) { waits.push(ms); run(); } return 1; }, clear() {} }, media: () => ({ voiceInput: true, voiceOwner: 'controls' }),
    turnOnVoice: () => true, turnOffVoice() {}, windowShown: () => true, asleep: () => false, ttsConfig: () => ({ provider: 'system' }) as never, characterId: () => 'c', mood: () => state.mood, keepWarm() {},
    broadcast: view => { views.push(view); }, journal: row => { rows.push(row); }, directory: () => null, synthesize: (async () => {}) as never, random: () => 0 };
  const host = new VoiceCallHost(ports); let said: boolean | 'broken' = false;
  const speaking = () => { if (said === 'broken') throw Error('x'); return said; };
  host.feltBy({ speaking, moment: kind => { moments.push(kind); } });
  return { host, state, views, waits, moments, rows, speaking, speak: (on: boolean | 'broken') => { said = on; } };
}

test('the call: her window is told her pace, her short sound comes sooner or later, and a breath goes before her voice only when she is tense', async () => {
  const run = async (mood: CallFillerMood) => {
    const w = call(mood); await w.host.set('controls', true);
    await w.host.breath();
    return { pace: w.views.at(-1)!.pace, delay: w.host.filler('controls', null)?.delayMs, breath: w.waits };
  };
  const calm = await run(at(1, {})), lively = await run(at(1, STATES.lively)), sleepy = await run(at(1, {}, 0.95)), tense = await run(at(1, STATES.tense));
  assert.deepEqual(calm, { pace: undefined, delay: K.filler.delayMs, breath: [] });
  assert.ok(lively.delay! < calm.delay!); assert.equal(sleepy.delay, K.filler.delayMs + K.filler.sleepyExtraMs, 'sleepiness is counted once');
  assert.equal(tense.breath.length, 1); assert.equal(tense.delay, K.filler.delayMs, 'one breath a turn, before her reply: this line used to ask for a second one before her short sound (review c622, finding 9)');
  const w = call(at(1, {})); await w.host.set('controls', true);
  const told = w.views.length; w.host.controller.check(); assert.equal(w.views.length, told);
  w.state.mood = at(1, STATES.lively); w.host.controller.check();
  assert.ok(w.views.at(-1)!.pace!.wait < 1, 'her mood changed during the call: told at the next check');
  assert.equal(call(at(1, STATES.tense)).host.breath(), null, 'no call: nothing');
});

// Review c622, findings 9, 14 and 15: every wait the tempo touches, over the whole range of her mood, through the real call (what its window is
// told, what its window then waits, her short sound, the breath), against the same moment at her baseline.
test('the whole range of her mood: every wait stays within its limits, and one breath a turn at most', async () => {
  const EARLIEST = 0.88, LATEST = 1.15, BREATH = 120; // the promise, written out: the knobs may not move past it
  const REST = 1300; // recognition, her first words and her voice: the fastest reply measured was 1840 ms, about 500 of it the quiet
  const within = (ms: number, base: number, what: string) => assert.ok(ms >= Math.floor(base * EARLIEST) && ms <= Math.ceil(base * LATEST), `${what}: ${ms} against ${base}`);
  const steps = [0, 20, 40, 50, 60, 75, 90, 100], tired = [null, 0, 0.59, 0.6, 0.61, 0.8, 0.95, 1];
  for (const card of [0, 1, 2]) {
    const w = call(at(card, {})); await w.host.set('controls', true);
    for (const D of steps) for (const N of steps) for (const C of steps) for (const A of tired) {
      const mood: CallFillerMood = { baseline: CARDS[card], values: { ...CARDS[card], D, N, C }, A }, what = JSON.stringify([card, D, N, C, A]);
      w.state.mood = mood; w.host.controller.check(); w.waits.length = 0;
      const pace = w.views.at(-1)!.pace, knobs = pacedCallKnobs(K, pace);
      const quiets = [[knobs.endpointSilenceMs, K.endpointSilenceMs], [knobs.turn.pauseMs, K.turn.pauseMs], [knobs.turn.capMs, K.turn.capMs]];
      for (const [ms, base] of [...quiets, [knobs.early.quietMs, K.early.quietMs]]) within(ms, base, what);
      // Her short sound: the awake part follows her mood, the sleepy part is its own number, once and whole.
      const sound = w.host.filler('controls', null)!.delayMs, sleepy = (A ?? 0) >= 0.6 ? K.filler.sleepyExtraMs : 0;
      within(sound - sleepy, K.filler.delayMs, 'short sound ' + what);
      assert.equal(sound, knobs.filler.delayMs + sleepy, 'one place says how late: the knobs at her pace ' + what);
      assert.deepEqual(w.waits, [], 'no breath of its own before her short sound ' + what);
      await w.host.breath();
      const breath = w.waits.reduce((sum, ms) => sum + ms, 0);
      assert.ok(w.waits.length <= 1 && breath <= BREATH && (breath === 0 || C > CARDS[card].C), what);
      for (const [ms, base] of quiets) within(ms + REST + breath, base + REST, 'first sentence ' + what);
      if (D <= CARDS[card].D && N <= CARDS[card].N && C <= CARDS[card].C && (A ?? 0) <= 0.6) assert.deepEqual([knobs === K, breath, sound - sleepy], [true, 0, K.filler.delayMs], 'as before ' + what);
    }
  }
});

test('lively and drowsy at once: only the awake part of her short sound comes sooner', async () => {
  const mood = at(0, { D: 50, N: 50 }, 0.95), w = call(mood); await w.host.set('controls', true);
  const pace = callPace(mood)!; assert.ok(pace.awake < 1);
  assert.equal(w.host.filler('controls', null)!.delayMs, Math.round(K.filler.delayMs * pace.awake) + K.filler.sleepyExtraMs);
  assert.deepEqual({ ...pacedCallKnobs(K, pace).filler, delayMs: 0 }, { ...K.filler, delayMs: 0 }, 'how often, how long you must have talked and the sleepy number are not the pace\'s');
});

test('one breath a turn, whatever happens around it: a second pause, an interruption, another character, an unknown mood, the call over', async () => {
  const tense = at(1, STATES.tense), w = call(tense); await w.host.set('controls', true);
  const ms = callPace(tense)!.breathMs, take = async () => { w.waits.length = 0; const breath = w.host.breath(); await breath; return [breath !== null, ...w.waits]; };
  for (let i = 0; i < 2; i++) assert.equal(w.host.filler('controls', null)!.delayMs, K.filler.delayMs, 'two pauses quickly: neither holds her breath');
  assert.deepEqual(await take(), [true, ms]);
  w.host.heardOverHer('controls', 'chars'); assert.deepEqual(await take(), [true, ms], 'the next reply after an interruption has its own');
  w.state.mood = at(2, {}); w.host.moved(); assert.deepEqual(await take(), [false], 'the one who is there now is calm');
  assert.equal(w.host.filler('controls', null)!.delayMs, K.filler.delayMs);
  w.state.mood = null as never; assert.deepEqual(await take(), [false]); assert.equal(w.host.filler('controls', null)!.delayMs, K.filler.delayMs);
  w.state.mood = tense; await w.host.set('controls', false); assert.deepEqual(await take(), [false]); assert.equal(w.host.filler('controls', null), null);
});

test('the breath goes before the first sentence only, once its words are ready; a reply stopped meanwhile stays silent', async () => {
  for (const stopped of [false, true]) {
    let breaths = 0, go!: () => void;
    const w = replyVoiceWorld(new Proxy({}, { get: () => new Proxy({}, { get: () => () => {} }) }), () => { breaths++; return new Promise(resolve => { go = () => resolve(false); }); });
    w.accept('r'); const first = w.host.next(CONTROLS, 'r').catch(() => null); let done = false; void first.then(() => { done = true; });
    await flush(); assert.equal(breaths, 0, 'nothing written yet: she is not holding her breath');
    w.bubble.show('好呀。去哪？'); w.say('好呀。', '去哪？'); w.record('r', '好呀。去哪？'); await flush();
    assert.deepEqual([breaths, done], [1, false]);
    if (stopped) w.host.cancel('r', 'user');
    go(); const segment = await first;
    assert.equal(segment?.index, stopped ? undefined : 0);
    if (!stopped) { const next = await w.host.next(CONTROLS, 'r', 0); assert.notEqual(next?.index, 0); assert.equal(breaths, 1); }
  }
});

test('what a call writes back: it began, a good while, cut off, hung up while she spoke; a thought she never said is nothing', async t => {
  assert.deepEqual(callMoodMoments({ event: 'start' }, false), ['call-started']);
  for (const outcome of ['used', 'spoke-on', 'changed', 'late', 'ended']) assert.deepEqual(callMoodMoments({ event: 'early', outcome } as never, true), [], outcome);
  for (const event of ['turn', 'claude', 'held', 'add-on', 'look']) assert.deepEqual(callMoodMoments({ event, overHer: true, call: true }, true), [], event);
  assert.deepEqual(callMoodMoments({ event: 'interrupt', overHer: true, call: true }, false), ['call-cut']);
  assert.deepEqual(callMoodMoments({ event: 'interrupt', overHer: false, call: true }, false), []);
  assert.deepEqual(callMoodMoments({ event: 'interrupt', overHer: true, call: false }, false), []);
  const long = { event: 'end', seconds: K.mood.longMinutes * 60, turns: K.mood.longTurns };
  assert.deepEqual(callMoodMoments({ ...long, reason: 'silence' }, false), ['call-long']);
  assert.deepEqual(callMoodMoments({ ...long, reason: 'user', turns: 1 }, false), []);
  assert.deepEqual(callMoodMoments({ ...long, reason: 'user', seconds: 30 }, true), ['call-dropped']);
  assert.deepEqual(callMoodMoments({ ...long, reason: 'hidden', seconds: 30 }, true), [], 'only when you hung up');

  const w = call({}); await w.host.set('controls', true); w.host.noteEarly({ outcome: 'spoke-on', ms: 1, hearMs: 1 });
  assert.deepEqual(w.moments, ['call-started']);
  w.speak(true); await w.host.set('controls', false);
  assert.deepEqual(w.moments, ['call-started', 'call-dropped']);
  const quiet = call({});
  t.mock.method(performance, 'now', () => quiet.state.now);
  await quiet.host.set('controls', true); quiet.state.now = 11 * 60_000; for (let i = 0; i < 6; i++) quiet.host.turn(); await quiet.host.set('controls', false);
  assert.deepEqual(quiet.moments, ['call-started', 'call-long']);
});

// Review c622, finding 16: the wiring says "speaking" as soon as a reply's text reaches the reading plan, long before any sound.
test('hung up on: only while she can be heard, by the same reading as an interruption; her short sound is her voice too', async () => {
  const hangUp = async (during: (w: ReturnType<typeof call>) => void) => {
    const w = call({}); await w.host.set('controls', true); w.host.addOn.handed('r1', 'controls'); w.speak(true); // her line is being written
    during(w);
    const gate = w.host.addOn.herVoice(() => w.speaking());
    await w.host.set('controls', false); await w.host.set('controls', false); // pressed twice: once
    const felt = w.moments.filter(kind => kind === 'call-dropped').length;
    assert.equal(felt, gate ? 1 : 0, 'the same reading as the interruption gate');
    return felt;
  };
  assert.equal(await hangUp(() => {}), 0, 'she only writes');
  assert.equal(await hangUp(w => { w.host.addOn.voiced('r1'); }), 1, 'her reply sounds');
  assert.equal(await hangUp(w => { w.host.addOn.filler(true); }), 1, 'her short sound: talking over it is an interruption, so hanging up on it is one');
  assert.equal(await hangUp(w => { w.host.addOn.filler(true); w.host.addOn.filler(false); }), 0, 'it is over, the reply is still silent');
  assert.equal(await hangUp(w => { w.host.addOn.voiced('r1'); w.host.addOn.done('r1'); w.speak(false); }), 0, 'she had finished');
  assert.equal(await hangUp(w => { w.host.addOn.voiced('r1'); w.host.addOn.handed('r2', 'controls'); }), 0, 'cut off by your next line, whose answer is still silent');
  assert.equal(await hangUp(w => { w.host.moved(); w.speak(false); }), 0, 'another character came: nothing of hers sounds');
  assert.equal(await hangUp(w => { w.host.addOn.voiced('r1'); w.speak('broken'); }), 0, 'unknown: not counted');
});

test('how much: small, limited, and never a thing she could bring up against you', () => {
  for (const kind of ['call-started', 'call-long', 'call-cut', 'call-dropped'] as const) {
    const spec = MOOD_MOMENTS[kind];
    assert.ok(Object.values(spec.delta).every(amount => Math.abs(amount!) <= 1.5)); assert.ok(spec.cooldownMs >= 3 * 60_000 && spec.perDay <= 12);
  }
  assert.equal(MOOD_MOMENTS['call-cut'].keepReason && MOOD_MOMENTS['call-dropped'].keepReason, true);
  const lifts: { id: string; delta: object }[] = []; let now = 1_000_000;
  const moments = new MoodMoments({ clock: () => now, current: () => 'c', state: () => ({ values: CARDS[0], baseline: CARDS[0], evidence: 1, primary: 'calm' }) as never, lift: lift => { lifts.push(lift); return true; } });
  assert.equal(moments.note('call-cut', 'c', 'a'), true); assert.equal(moments.note('call-cut', 'c', 'b'), false, 'cut off again a moment later: once');
  now += 4 * 60_000; assert.equal(moments.note('call-cut', 'c', 'c'), true);
  assert.deepEqual(lifts.map(lift => lift.delta), [{ N: 1 }, { N: 1 }]);
});

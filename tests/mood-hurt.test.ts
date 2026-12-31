// I-263 mood value H (hurt), switch off by default: what hurt her is remembered with its reason, fades with time, and can be coaxed away.
// All scenarios are made up; no model call, no profile.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceMood, applyMoodEvent, applyMoodLift, createMoodState, getMoodSnapshot, restoreMoodState, serializeMoodState,
  DEFAULT_MOOD_PARAMETERS as P, type MoodContext, type MoodParameters, type MoodState, type MoodValues,
} from '../shared/foundation/mood';
import { hurtDepth, hurtFeelingsOn, setHurtFeelings, HURT_JUDGE_LINE, HURT_KNOBS } from '../shared/foundation/mood-hurt';
import { speakOnlyJudgePrompt } from '../electron/brain/speak-only/judge';
import { moodNumbersText } from '../electron/mood/mood-numbers-text';
import { welcomeBackLine } from '../shared/mood/her-needs';

// Read before anything here flips the switch: this is what the app starts with.
const DEFAULT_ON = hurtFeelingsOn();
const T0 = 1_000_000_000_000, S = 1_000, MIN = 60 * S;
type Delta = Partial<MoodValues>;
const INSULT: Delta = { D: -6, O: -6, E: -6, N: 6, C: 6 };
const LETDOWN: Delta = { D: -6, O: -4, E: -2, C: 3 };

beforeEach(() => setHurtFeelings(true));
after(() => setHurtFeelings(false));

let serial = 0;
function reply(state: MoodState, at: number, context: MoodContext, delta: Delta, reason = '用户嫌她烦', p: MoodParameters = P): MoodState {
  const id = `m${++serial}`;
  const heard = applyMoodEvent(state, { type: 'chat', id, reason: '收到用户聊天' }, at, p);
  return applyMoodEvent(heard, { type: 'appraisal', id: `a${serial}`, responseTo: id, delta, context, reason }, at + 2 * S, p);
}
const read = (state: MoodState, at: number, p: MoodParameters = P) => getMoodSnapshot(advanceMood(state, at, { online: true }, p), at, p);

test('switched off (the default) nothing is noted and nothing is held', () => {
  assert.equal(DEFAULT_ON, false);
  setHurtFeelings(false);
  assert.equal(hurtFeelingsOn(), false);
  const state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  assert.equal(state.hurt, undefined);
  const later = read(state, T0 + MIN + 31 * S);
  assert.equal(later.hurt, undefined);
  assert.notEqual(later.primary, 'upset');
});

test('one hurtful line keeps her cross, with the reason, long past the 30 seconds the tail context lives', () => {
  const state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  for (const later of [31 * S, 3 * MIN, 10 * MIN]) {
    const s = read(state, T0 + MIN + later);
    assert.equal(s.primary, 'upset', `after ${later} ms`);
    assert.equal(s.context, 'offense');
    assert.equal(s.hurt?.kind, 'cross');
    assert.equal(s.reason, '用户嫌她烦');
    assert.equal(s.hurt?.coaxed, 0);
    // The stage reads how she really is from here: the numbers it shows are pressed into the 'upset' region.
    const felt = advanceMood(state, T0 + MIN + later, { online: true }, P).values;
    assert.deepEqual(s.hurt?.felt, felt);
    assert.ok(s.hurt!.felt!.C <= s.values.C);
  }
});

test('the reaction table leaving her tail only 30% of the numbers still counts as hurt', () => {
  const scaled = Object.fromEntries(Object.entries(INSULT).map(([k, v]) => [k, (v as number) * 0.3])) as Delta;
  let state = reply(createMoodState(T0, P), T0 + MIN, 'offense', scaled);
  state = applyMoodLift(state, { id: 'reaction-mood', delta: { D: 2, N: 1 }, reason: '你说的话让她心情有点变化' }, T0 + MIN + 4 * S, P);
  assert.equal(read(state, T0 + MIN + 31 * S).primary, 'upset');
});

test('a letdown reads as disappointed, and fades away on its own', () => {
  const state = reply(createMoodState(T0, P), T0 + MIN, 'disappointment', LETDOWN, '约好的事用户忘了');
  const soon = read(state, T0 + 2 * MIN);
  assert.equal(soon.primary, 'disappointed');
  assert.equal(soon.hurt?.kind, 'sad');
  const muchLater = T0 + 5 * 60 * MIN;
  assert.equal(hurtDepth(state.hurt, muchLater, P), 0);
  assert.equal(read(state, muchLater).hurt, undefined);
});

test('coaxing her with warm words makes it pass, with a moment of relief and no "welcome back"', () => {
  let state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  const depths = [hurtDepth(state.hurt, T0 + MIN + 2 * S, P)];
  let at = T0 + 2 * MIN;
  for (let i = 0; i < 4 && read(state, at - S).hurt; i++, at += MIN) {
    state = reply(state, at, 'support', { O: 3, E: 3, C: -3 }, '用户道歉并哄她');
    depths.push(hurtDepth(state.hurt, at + 2 * S, P));
  }
  assert.ok(depths.length >= 3, 'one apology is not enough');
  assert.ok(depths.every((d, i) => i === 0 || d < depths[i - 1]), `falls each time: ${depths.join(', ')}`);
  const after = read(state, at - MIN + 3 * S);
  assert.equal(after.hurt, undefined);
  assert.notEqual(after.primary, 'upset');
  assert.ok(after.values.O > P.baseline.O, 'a little closer than usual after making up');
  assert.equal(after.reunion, null);
  assert.equal(welcomeBackLine({ longing: after.longing, longingAt: P.longing.longingAt, lastInteractionAt: after.lastInteractionAt, reunion: !!after.reunion }), '');
});

test('patting her takes some of it away', () => {
  const state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  const before = hurtDepth(state.hurt, T0 + 2 * MIN, P);
  const patted = applyMoodEvent(state, { type: 'rua', id: 'pat1', effectiveMs: P.interaction.ruaDoseMs }, T0 + 2 * MIN, P);
  assert.ok(hurtDepth(patted.hurt, T0 + 2 * MIN, P) < before - 5);
});

test('how often she was coaxed counts coaxing: not an ordinary next line, and a stroke of pats by its length', () => {
  let state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  state = reply(state, T0 + 2 * MIN, 'neutral', {}, '随口一句');
  assert.equal(read(state, T0 + 2 * MIN + 5 * S).hurt?.coaxed, 0, 'an ordinary line wears it down a little but is not being coaxed');
  assert.doesNotMatch(moodNumbersText(read(state, T0 + 2 * MIN + 5 * S), '', ''), /哄过你/);
  // The window sends a stroke as many small doses (one every 200 ms or so): one second of it is a fifth of a pat, not five.
  for (let i = 0; i < 5; i++) state = applyMoodEvent(state, { type: 'rua', id: `dose${i}`, effectiveMs: 200 }, T0 + 3 * MIN + i * 200, P);
  const coaxed = read(state, T0 + 3 * MIN + 5 * S).hurt!.coaxed;
  assert.ok(Math.abs(coaxed - 1_000 / P.interaction.ruaDoseMs) < 1e-6, `coaxed ${coaxed}`);
  assert.equal(restoreMoodState(JSON.parse(JSON.stringify(serializeMoodState(state))), T0 + 4 * MIN, P).hurt?.coaxed, coaxed, 'kept over a restart');
});

test('when the user is the one struggling she puts hers away', () => {
  let state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  state = reply(state, T0 + 2 * MIN, 'concern', { N: 3, C: 3 }, '用户今天很难受');
  const s = read(state, T0 + 2 * MIN + 5 * S);
  assert.equal(s.hurt, undefined);
  assert.equal(s.context, 'concern');
  assert.ok(hurtDepth(state.hurt, T0 + 3 * MIN, P) < HURT_KNOBS.show);
});

test('however deep the hurt was, a struggling user is never pressed by it: it stays away afterwards, with no jump on the way', () => {
  for (const [context, delta] of [['offense', INSULT], ['disappointment', LETDOWN]] as const) for (let lines = 1; lines <= 4; lines++) {
    let state = createMoodState(T0, P), at = T0;
    for (let i = 0; i < lines; i++) state = reply(state, at += MIN, context, delta);
    const was = hurtDepth(state.hurt, at += MIN, P);
    state = reply(state, at, 'concern', { N: 3, C: 3 }, '用户今天很难受');
    let last = hurtDepth(state.hurt, at + 2 * S, P);
    assert.ok(last < HURT_KNOBS.show && last <= was * HURT_KNOBS.yield + 1e-9, `${context} ${lines}: ${was} → ${last}`);
    // Past the thirty seconds her concern is fresh, through an ordinary line of the user's, and for two hours on.
    state = reply(state, at + 5 * MIN, 'neutral', {}, '随口一句');
    for (let later = 3 * S; later < 120 * MIN; later += later < MIN ? S : MIN) {
      const depth = hurtDepth(state.hurt, at + later, P), s = read(state, Math.max(at + later, state.updatedAt));
      assert.equal(s.hurt, undefined, `${context} ${lines}, ${later / S} s later`);
      assert.ok(s.primary !== 'upset' && s.primary !== 'disappointed');
      assert.ok(depth <= last + 1e-9, 'it only fades'); last = depth;
    }
  }
  // Something new that hurts her does show: only the old one was put away.
  let state = createMoodState(T0, P);
  for (let i = 1; i <= 3; i++) state = reply(state, T0 + i * MIN, 'offense', INSULT);
  state = reply(state, T0 + 4 * MIN, 'concern', { N: 3, C: 3 }, '用户今天很难受');
  state = reply(state, T0 + 30 * MIN, 'offense', INSULT);
  assert.equal(read(state, T0 + 31 * MIN).primary, 'upset');
});

test('a hurt put away is not the start of the next one: its kind, its age, its depth and its reason are all the new one\'s', () => {
  for (const [context, delta, kind] of [['disappointment', LETDOWN, 'sad'], ['offense', INSULT, 'cross']] as const) {
    let state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
    state = reply(state, T0 + 2 * MIN, 'concern', { N: 3, C: 3 }, '用户今天很难受');
    const at = T0 + 4 * MIN;
    assert.ok(hurtDepth(state.hurt, at, P) > 0, 'what was put away is still fading, unseen');
    state = restoreMoodState(JSON.parse(JSON.stringify(serializeMoodState(state))), at, P); // a restart does not turn it back into a grudge
    const { hurt: _gone, ...without } = state;
    const next = reply(state, at, context, delta, '约好的事忘了').hurt!, fresh = reply(without, at, context, delta, '约好的事忘了').hurt!;
    assert.deepEqual(next, fresh, context);
    assert.deepEqual([next.kind, next.since], [kind, at + 2 * S]);
    // Nothing to say why: the old reason is not borrowed either.
    assert.equal(reply(state, at, context, delta, '').hurt!.cause, '');
  }
  // One that still shows adds up as before: kind, age and depth carry on.
  const shown = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT), again = reply(shown, T0 + 3 * MIN, 'disappointment', LETDOWN, '约好的事忘了').hurt!;
  assert.deepEqual([again.kind, again.since], ['cross', shown.hurt!.since]);
  assert.ok(again.depth > hurtDepth(shown.hurt, T0 + 3 * MIN, P));
});

test('the card\'s evidence level: a hurt that shows reads as one, and how she was weighs by it too', () => {
  for (const level of [0.5, 0.8, 1, 1.5, 3]) for (const baseline of [30, 50, 70]) {
    const p: MoodParameters = { ...P, evidence: { ...P.evidence, level }, baseline: { D: baseline, O: baseline, E: baseline, N: baseline, C: baseline } };
    for (const [context, delta, label] of [['offense', INSULT, 'upset'], ['disappointment', LETDOWN, 'disappointed']] as const) {
      const s = read(reply(createMoodState(T0, p), T0 + MIN, context, delta, '说了重话', p), T0 + MIN + 32 * S, p);
      assert.ok(s.hurt); assert.equal(s.primary, label, `evidence ${level}, baseline ${baseline}`);
    }
  }
  const tense = (level: number) => {
    const p: MoodParameters = { ...P, evidence: { ...P.evidence, level } }, start = createMoodState(T0, p); start.values.C = 80;
    return reply(start, T0 + S, 'offense', INSULT, '说了重话', p).hurt!.depth;
  };
  assert.ok(tense(0.25) < tense(1) - 2, 'the same number is less of a reading on a card that says so');
});

test('a card that shrugs things off is not hurt, a sensitive one stays hurt longer', () => {
  const thick: MoodParameters = { ...P, sensitivity: { ...P.sensitivity, C: 0 } };
  assert.equal(reply(createMoodState(T0, thick), T0 + MIN, 'offense', INSULT, '用户嫌她烦', thick).hurt, undefined);
  const slow: MoodParameters = { ...P, halfLifeMs: { ...P.halfLifeMs, C: P.halfLifeMs.C * 2 } };
  const state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  const at = T0 + 61 * MIN;
  assert.ok(hurtDepth(state.hurt, at, slow) > hurtDepth(state.hurt, at, P));
});

test('it survives a restart, and a broken record is dropped without touching the rest', () => {
  const state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  const saved = JSON.parse(JSON.stringify(serializeMoodState(state)));
  const back = restoreMoodState(saved, T0 + 2 * MIN, P);
  assert.equal(back.hurt?.kind, 'cross');
  assert.equal(back.hurt?.cause, '用户嫌她烦');
  for (const bad of [{ ...saved.hurt, depth: 500 }, { ...saved.hurt, kind: 'rage' }, { ...saved.hurt, cause: 'x'.repeat(500) }, 'hurt']) {
    assert.equal(restoreMoodState({ ...saved, hurt: bad }, T0 + 2 * MIN, P).hurt, undefined);
  }
});

test('switched off, a saved hurt is not read back nor written; switched on again she starts without it, unless nothing was written in between', () => {
  const hurt = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  const file = JSON.parse(JSON.stringify(serializeMoodState(hurt)));
  assert.ok(file.hurt);
  setHurtFeelings(false);
  assert.equal('hurt' in serializeMoodState(hurt), false, 'not written, whatever is still in memory');
  const back = restoreMoodState(file, T0 + 2 * MIN, P), { hurt: _dropped, ...before } = file;
  assert.deepEqual(back, restoreMoodState(before, T0 + 2 * MIN, P), 'the state is the one without the feature');
  assert.deepEqual(read(back, T0 + 2 * MIN), read(restoreMoodState(before, T0 + 2 * MIN, P), T0 + 2 * MIN));
  const written = JSON.parse(JSON.stringify(serializeMoodState(back)));
  assert.equal(JSON.stringify(written), JSON.stringify(serializeMoodState(restoreMoodState(before, T0 + 2 * MIN, P))));
  setHurtFeelings(true);
  assert.equal(restoreMoodState(written, T0 + 3 * MIN, P).hurt, undefined, 'the state was written while it was off: gone for good');
  assert.equal(hurtDepth(restoreMoodState(file, T0 + 3 * MIN, P).hurt, T0 + 3 * MIN, P), hurtDepth(hurt.hurt, T0 + 3 * MIN, P), 'never written meanwhile: still there, as faded as the time that really passed');
});

test('switched off while she runs: the first thing that happens lets it go, and switched on again the old hurt does not come back', () => {
  const hurt = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT), { hurt: _dropped, ...without } = hurt;
  setHurtFeelings(false);
  const off = reply(hurt, T0 + 3 * MIN, 'neutral', {});
  serial--; assert.deepEqual(off, reply(without, T0 + 3 * MIN, 'neutral', {}), 'the state is the one without the feature');
  setHurtFeelings(true);
  assert.equal(read(off, T0 + 4 * MIN).hurt, undefined);
  assert.ok(read(hurt, T0 + 4 * MIN).hurt, 'nothing happened in between: still there');
});

test('the words she reads say it is not over, not that nothing happened', () => {
  const state = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT);
  const text = moodNumbersText(read(state, T0 + 2 * MIN), '', '');
  assert.match(text, /不高兴/);
  assert.match(text, /还没哄好/);
  assert.match(text, /用户嫌她烦/);
  assert.doesNotMatch(text, /不代表新的失望或冒犯/);
  setHurtFeelings(false);
  assert.match(moodNumbersText(read(state, T0 + 2 * MIN), '', ''), /不代表新的失望或冒犯/);
});

test('the same words hurt more when she is already tense, less when she is at ease; close, she is easier to coax', () => {
  const at = T0 + MIN;
  const start = (values: Partial<MoodValues>): MoodState => { const s = createMoodState(T0, P); return { ...s, values: { ...s.values, ...values } }; };
  const depthOf = (values: Partial<MoodValues>) => hurtDepth(reply(start(values), at, 'offense', INSULT).hurt, at + 2 * S, P);
  const usual = depthOf({}), tense = depthOf({ C: 80 }), ease = depthOf({ E: 80 });
  assert.ok(tense > usual + 5, `tense ${tense} vs usual ${usual}`);
  assert.ok(ease < usual - 5, `at ease ${ease} vs usual ${usual}`);
  const coaxed = (O: number) => {
    let state = reply(start({}), at, 'offense', INSULT);
    state = { ...state, values: { ...state.values, O } };
    return hurtDepth(reply(state, at + MIN, 'support', { O: 1 }, '用户哄她').hurt, at + MIN + 2 * S, P);
  };
  assert.ok(coaxed(80) < coaxed(50), 'feeling close, one kind line does more');
  assert.ok(coaxed(20) > coaxed(50), 'feeling distant, it does less');
});

test('the smallest real letdown (the judge gives D-2, the reaction table leaves 30% of it) still shows', () => {
  const state = reply(createMoodState(T0, P), T0 + MIN, 'disappointment', { D: -0.6, O: -0.3 }, '爽约');
  assert.equal(read(state, T0 + MIN + 31 * S).primary, 'disappointed');
});

test('the judge is told what counts as a hurt only while the switch is on', () => {
  const ask = () => speakOnlyJudgePrompt({ userText: '烦不烦啊', reply: '好嘛', moodNow: '', persona: '活泼' });
  assert.ok(ask().includes(HURT_JUDGE_LINE));
  setHurtFeelings(false);
  assert.ok(!ask().includes(HURT_JUDGE_LINE));
});

test('the latest hurt reason is recent even when the hurt itself is over an hour old', () => {
  const first = reply(createMoodState(T0, P), T0 + MIN, 'offense', INSULT, '用户嫌她烦');
  const middle = reply(first, T0 + 30 * MIN, 'offense', INSULT, '用户冲她发火');
  const at = T0 + 65 * MIN;
  assert.ok(hurtDepth(middle.hurt, at, P) > HURT_KNOBS.show);
  const latest = reply(middle, at, 'offense', INSULT, '用户又嫌她多嘴');
  const fresh = read(latest, at + 3 * S);
  assert.equal(latest.hurt!.since, first.hurt!.since);
  assert.equal(fresh.hurt!.minutes, 64);
  assert.equal(fresh.hurt!.cause, '用户又嫌她多嘴');
  const words = moodNumbersText(fresh, '', '');
  assert.match(words, /最近原因：用户又嫌她多嘴。.*刚才的事让你不高兴/u);

  // Reassurance updates the depth clock, not when the last hurtful words were spoken.
  const later = at + 5 * MIN;
  const patted = applyMoodEvent(latest, { type: 'rua', id: 'late-pat', effectiveMs: P.interaction.ruaDoseMs }, later, P);
  assert.equal(patted.hurt!.at, later);
  const saved = serializeMoodState(patted);
  const back = restoreMoodState(JSON.parse(JSON.stringify(saved)), later + S, P);
  assert.match(moodNumbersText(read(back, later + S), '', ''), /前一阵的事让你不高兴/u);
  for (const causeAt of [undefined, T0, later + MIN]) {
    const legacy = restoreMoodState({ ...saved, hurt: { ...saved.hurt, causeAt } }, later + S, P);
    assert.match(moodNumbersText(read(legacy, later + S), '', ''), /过了挺久的事让你不高兴/u);
  }
  const reused = reply(back, later + 2 * S, 'offense', INSULT, '');
  assert.match(moodNumbersText(read(reused, later + 5 * S), '', ''), /最近原因：用户又嫌她多嘴。.*前一阵的事/u);
});

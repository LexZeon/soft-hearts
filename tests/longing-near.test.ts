/**
 * 想你想到难过，她只会更靠近（docs/claude/2026-12-23-longing-near.md）。每条都从宿主发来的那份心情（真的心情规则、随包三张卡）走到结果：
 * 亲、抱的机会（CloseMomentsHost），身体自己那条看你（ProceduralLife），开着摄像头那条看你（GazeAttention），碰她开不开口（TouchBrain 用的那一下）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { TOUCH_RESPONSE_KNOBS } from '../shared/behaviors/touch-response/knobs';
import { touchSpeechChance } from '../shared/behaviors/touch-response/speak';
import type { TouchSpeechInput } from '../shared/behaviors/touch-response/interface';
import type { MoodView } from '../shared/mood/mood-runtime';
import { peekMoodFrom } from '../electron/unbound/peek';
import type { MoodLabel } from '../shared/foundation/mood';
import { closeReading } from '../shared/unbound/close-moments/chooser';
import { TouchBrain } from '../electron/mood/touch/brain';
import { chooseIdleGesture, idleGestureNow } from '../shared/behaviors/idle-gesture/choose';
import { lifeParameters } from '../src/stage/procedural-life';
import { attends, comesClose, lifeLooks, rests, restsWith, seeded } from './helpers/longing-near-runs';
import { hurting, missing } from './helpers/longing-near-views';

const CARDS = ['gene', 'one', 'mumi'] as const;
/** What her name would be if she did not miss you: her usual, close, in good spirits. */
const MOODS = [{}, { O: 18, E: 10 }, { E: 16 }];
const HUNDRED = Array.from({ length: 101 }, (_, M) => M);

/** Never less for one point more, and nowhere a step: what she gains in one point is never more than `step`. */
function onlyMore(values: readonly number[], step: number, what: string, slack = 1e-9): void {
  for (let i = 1; i < values.length; i++) {
    assert.ok(values[i] >= values[i - 1] - slack, `${what}: at M ${i} less than at ${i - 1} (${values[i - 1]} → ${values[i]})`);
    assert.ok(values[i] - values[i - 1] <= step + slack, `${what}: a step at M ${i} (${values[i - 1]} → ${values[i]})`);
  }
}

test('the more she misses you the more she would kiss or hug you, with no step where the name turns into 想念 or 难过', () => {
  for (const card of CARDS) for (const up of MOODS) {
    const at = HUNDRED.map(M => comesClose(missing(card, { M, up }), 1000));
    for (const key of ['pulledKiss', 'pulledHug', 'ownKiss', 'ownHug'] as const) onlyMore(at.map(c => c[key]), 0.006, `${card} ${JSON.stringify(up)} ${key}`, 0.0011);
    assert.ok(at[100].pulledHug > at[0].pulledHug, `${card}: more at the end than at the start`);
  }
  // The two names by themselves say nothing about distance, whoever hands them in.
  const mood = peekMoodFrom(missing('gene', { M: 60 }) as never)!, warm = (label: MoodLabel) => closeReading(mood, label).warmth;
  assert.equal(warm('sad'), warm('calm')); assert.equal(warm('longing'), warm('calm')); assert.ok(warm('disappointed') < warm('calm') - 0.2);
});

test('her body\'s own look at you: more often the more she misses you, never more often away, and not slowed where the name changes', () => {
  for (const card of CARDS) for (const up of MOODS) {
    const at = HUNDRED.map(M => { const v = missing(card, { M, up }); return lifeParameters(v.snapshot, v.fatigue); }), name = `${card} ${JSON.stringify(up)}`;
    // What the picks are made of: a look at you, a look away, and how soon the next pick comes.
    onlyMore(at.map(p => p.lookAtUser), 0.012, `${name} look`);
    onlyMore(at.map(p => -p.lookAway), 0, `${name} away`);
    onlyMore(at.map(p => p.momentTempo), 0, `${name} tempo`);
    assert.ok(at[100].lookAtUser > at[0].lookAtUser + 0.1);
  }
  // The frames themselves: the share of the time her eyes are on you.
  for (const card of CARDS) {
    const calm = lifeLooks(missing(card, { M: 0 }), 3), longing = lifeLooks(missing(card, { M: 45 }), 3), sad = lifeLooks(missing(card, { M: 100 }), 3);
    assert.ok(longing > calm * 1.03 && sad > calm * 1.03, `${card}: ${calm} ${longing} ${sad}`);
  }
  // Her head's rhythm (I-269), which takes over at rest where it is on: more on you too, not less.
  for (const card of CARDS) {
    const calm = rests(missing(card, { M: 0 }), 3), longing = rests(missing(card, { M: 45 }), 3), sad = rests(missing(card, { M: 100 }), 3);
    assert.ok(longing > calm && sad > longing - 0.005, `${card} head: ${calm} ${longing} ${sad}`);
  }
  // Still quieter and lower: missing you shows, it is only not a turning away.
  const low = lifeParameters(missing('gene', { M: 100 }).snapshot, null), usual = lifeParameters(missing('gene', { M: 0 }).snapshot, null);
  assert.ok(low.speed < usual.speed && low.amplitude < usual.amplitude && low.gazeDown < usual.gazeDown);
});

test('camera on: bored and missing you together, she looks at you more, not as much at the mouse', () => {
  for (const card of CARDS) {
    const at = [0, 20, 40, 60, 80, 100].map(x => attends(missing(card, { M: x, B: x }), 3));
    for (let i = 1; i < at.length; i++) assert.ok(at[i] > at[i - 1] - 0.004, `${card}: ${at}`);
    assert.ok(at[5] > at[0] + 0.06, `${card}: ${at}`);
    const bored = attends(missing(card, { M: 0, B: 80 }), 3);
    assert.ok(bored < at[0] - 0.03, `${card}: only bored, the mouse still draws her (${bored} / ${at[0]})`);
    assert.ok(attends(missing(card, { M: 40, B: 80 }), 3) > bored + 0.05, `${card}: missing you takes her off it`);
  }
});

test('her head at rest: bored, the more she misses you the less she looks about, and she rests on you more; hurt, the boredom counts as ever', () => {
  for (const card of CARDS) {
    const at = HUNDRED.map(M => restsWith(missing(card, { M, B: 80 }))), calm = restsWith(missing(card, { M: 0 }));
    onlyMore(at.map(t => -t.aside), 0.05, `${card} aside`); onlyMore(at.map(t => t.user), 0.02, `${card} at you`);
    assert.ok(at[0].aside > calm.aside + 0.9, `${card}: only bored, she still looks about`);
    assert.ok(at[100].aside < calm.aside + 0.01, `${card}: missing you, the boredom no longer takes her off you`);
    const usual = rests(missing(card, { M: 0 }), 3), both = rests(missing(card, { M: 80, B: 80 }), 3);
    assert.ok(both > usual, `${card}: bored and missing you ${both}, usual ${usual}`);
    for (const kind of ['cross', 'sad'] as const) assert.deepEqual(restsWith(hurting(card, kind, 100, 80)), restsWith(hurting(card, kind, 0, 80)), `${card} ${kind}`);
  }
});

test('idle, her small look: once missing you is called 难过 she looks up at you no less often than while it was called 想念, and aside about as often', () => {
  for (const card of CARDS) {
    const share = (M: number, shape: string) => { let n = 0; const random = seeded(5);
      for (let i = 0; i < 4000; i++) if (chooseIdleGesture(idleGestureNow({ kind: 'look', source: 'rule', snapshot: missing(card, { M }).snapshot, personality: missing(card, { M }).parameters.weights,
        contacts: [], fatiguePhase: 'awake', now: 0 }), { shapes: [], faces: [] }, random)?.shape === shape) n++;
      return n / 4000; };
    assert.ok(share(59, 'lift') > share(0, 'lift') && share(60, 'lift') >= share(59, 'lift'), `${card}: ${share(0, 'lift')} ${share(59, 'lift')} ${share(60, 'lift')}`);
    assert.ok(share(60, 'glance') <= share(59, 'glance') + 0.01, `${card} aside: ${share(59, 'glance')} ${share(60, 'glance')}`);
  }
});

test('hurt is as it was: not a bit closer for missing you than before, while the same longing without a hurt does bring her closer', () => {
  // [kiss, hug (pulled), look at you, look away, camera on: the share at you], each at M = B = 100, written down from the code before this change.
  const before: Record<string, readonly number[]> = {
    'gene cross': [0.0245, 0.018, 0.05, 0.6, 0.6166], 'gene sad': [0.162, 0.116, 0.24, 0.3, 0.6447],
    'one cross': [0.012, 0.0175, 0.05, 0.6, 0.6162], 'one sad': [0.088, 0.1225, 0.2145, 0.3, 0.6449],
    'mumi cross': [0.005, 0.007, 0.05, 0.6, 0.6022], 'mumi sad': [0.0815, 0.1185, 0.2561, 0.3278, 0.6468],
  };
  const read = (v: MoodView) => { const c = comesClose(v), l = lifeParameters(v.snapshot, v.fatigue); return [c.pulledKiss, c.pulledHug, l.lookAtUser, l.lookAway, attends(v, 1)]; };
  for (const card of CARDS) for (const kind of ['cross', 'sad'] as const) {
    const view = hurting(card, kind, 100, 100), now = read(view);
    assert.equal(view.snapshot.primary, kind === 'cross' ? 'upset' : 'disappointed'); assert.ok(view.snapshot.hurt);
    before[`${card} ${kind}`].forEach((was, i) => assert.ok(Math.abs(now[i] - was) < 1e-4, `${card} ${kind} [${i}]: ${was} → ${now[i]}`));
    const missed = read(missing(card, { M: 100, B: 100 })), usual = read(missing(card, { M: 0, B: 100 }));
    for (const i of [0, 1, 2, 4]) assert.ok(missed[i] > usual[i] && missed[i] > now[i], `${card} [${i}]: ${usual[i]} → ${missed[i]}, hurt ${now[i]}`);
  }
});

test('hurt on a card whose label rules hardly read her numbers: the name stays 平静, and missing you still does not bring her closer', () => {
  // The chance of a hug when you pull her close at M 25, written down from the code before this change: never above it.
  const before: Record<string, number> = { 'gene cross': 0.2025, 'gene sad': 0.2245, 'one cross': 0.225, 'one sad': 0.2525, 'mumi cross': 0.2345, 'mumi sad': 0.2625 };
  for (const card of CARDS) for (const kind of ['cross', 'sad'] as const) {
    const view = hurting(card, kind, 25, 0, 0.1), hug = comesClose(view).pulledHug;
    assert.ok(view.snapshot.hurt); assert.equal(view.snapshot.primary, 'calm');
    assert.ok(hug <= before[`${card} ${kind}`] + 1e-3, `${card} ${kind}: ${hug}`);
  }
});

const touch = (view: MoodView, hurt: boolean): TouchSpeechInput => ({ kind: 'click', part: 'head', count: 1, strength: 0, heldMs: 0, values: view.snapshot.values, baseline: view.parameters.baseline,
  evidence: view.parameters.evidence.level, boredom: 0, longing: 0, hurt, dispositions: {} as never, sleepy: false, asleep: false, sinceSpokeMs: null });

test('tense (N and C up together), a touch gets a word out of her less often than usual, and less the tenser she is', () => {
  for (const card of CARDS) {
    const levels = [0, 0.15, 0.3, 0.45, 0.6].map(up => {
      const base = missing(card, { M: 0 }).parameters.baseline;
      return touchSpeechChance(touch(missing(card, { M: 0, up: { N: (100 - base.N) * up, C: (100 - base.C) * up } }), false)).chance;
    });
    assert.equal(levels[0], TOUCH_RESPONSE_KNOBS.speak.base.click, 'at her usual: as before');
    for (let i = 1; i < levels.length; i++) assert.ok(levels[i] < levels[i - 1], `${card}: ${levels}`);
  }
});

test('worried (the name her numbers give when tense), however alert she is, a touch never gets more out of her than usual; calmer than usual it is as it always was', () => {
  const usual = TOUCH_RESPONSE_KNOBS.speak.base.click, share = (base: number, up: number) => (up > 0 ? 100 - base : base) * up;
  for (const card of CARDS) {
    const base = missing(card, { M: 0 }).parameters.baseline;
    for (const N of [0.2, 0.4, 0.7, 1]) for (const C of [0.2, 0.3, 0.5]) {
      const view = missing(card, { M: 0, up: { N: share(base.N, N) + 0.01, C: share(base.C, C) + 0.01 } }), { chance } = touchSpeechChance(touch(view, false));
      assert.equal(view.snapshot.primary, 'concerned');
      assert.ok(chance < usual, `${card} N ${N} C ${C}: ${chance}`);
    }
    // Only alert: a bit more, as before. Less strain than usual: a bit less, as before (0.1 points of chance for 0.5 of the way down).
    assert.equal(touchSpeechChance(touch(missing(card, { M: 0, up: { N: share(base.N, 0.5) } }), false)).chance, 0.295);
    assert.equal(touchSpeechChance(touch(missing(card, { M: 0, up: { C: share(base.C, -0.5) } }), false)).chance, 0.17);
  }
});

test('the touch brain tells a tense touch from a hurt one: tense she speaks less than usual; hurt it is as it was', () => {
  const speaks = (view: MoodView, random: number): boolean => {
    let now = 1_000_000; const due: { at: number; run: () => void }[] = []; let asked = false;
    const brain = new TouchBrain({ mood: () => ({ get: () => view, lift: () => true, touchAttention: () => { asked = true; return false; }, touchFaceChanged: () => {} }) as never,
      dispositions: () => ({}) as never, clock: () => now, random: () => random,
      timers: { set: (run: () => void, ms: number) => { due.push({ at: now + ms, run }); return due.length; }, clear: () => {} } } as never);
    brain.touch({ kind: 'click', part: 'head', side: null, where: 'unbound', at: now } as never);
    now += 1_500; for (const t of due.splice(0)) if (t.at <= now) t.run();
    brain.dispose();
    return asked;
  };
  // The highest roll she still speaks at: the chance the brain really used.
  const chance = (view: MoodView) => { let lo = 0, hi = 1; for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (speaks(view, mid)) lo = mid; else hi = mid; } return lo; };
  const usual = chance(missing('gene', { M: 0 })), tense = chance(missing('gene', { M: 0, up: { N: 22, C: 30 } })), hurt = chance(hurting('gene', 'cross'));
  assert.ok(tense < usual - 0.02 && tense > 0.05, `tense ${tense}, usual ${usual}: quieter, not mute`);
  assert.ok(Math.abs(usual - hurt - (0.22 - 0.201)) < 0.002, `hurt ${hurt}, usual ${usual}: as far apart as before`);
});

// I-302 round 1 (docs/claude/2026-12-15-i302-motion-style.md): her way of moving, the pure entry and the helpers each layer reads it through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { DISPOSITION_IDS, deriveDispositions, type DispositionId } from '../shared/behaviors/reactions/dispositions';
import { MOTION_DISPOSITIONS, MOTION_STYLE_KNOBS, NEUTRAL_FACTORS, NEUTRAL_STYLE, axisFactor, joinedMoodView, motionJoinOn, motionStyleOf, setMotionJoinOn, setMotionStyleOn, storedFor, styleForMood, styleOwn } from '../shared/behaviors/motion-style';
import { moodMotion, withCharacter } from '../shared/behaviors/performance';
import { BLINK_CALM_TEMPO, blinkTempoOf, blinkTempoWithBase } from '../shared/behaviors/blink-rhythm/blink-rhythm';
import { SpeechBeatSchedule } from '../shared/behaviors/speech-beats/schedule';
import { CHAT_GESTURE_MAX_STRENGTH, chatGestureStrengthFor } from '../shared/actions/chat-gesture';
import { styledIdleGesture } from '../shared/behaviors/idle-gesture/perform';
import { headTemper } from '../src/stage/head-rhythm';
import { emptyLifeParameters, lifeParameters } from '../src/stage/procedural-life';
import { faceView } from './helpers/window-face-fixture';

const card = (over: { playful?: number; close?: number; expression?: number } = {}) => {
  const c = structuredClone(DEFAULT_MOOD_PARAMETERS);
  if (over.playful !== undefined) c.weights.playful = over.playful;
  if (over.close !== undefined) c.weights.close = over.close;
  if (over.expression !== undefined) c.intensity.expression = over.expression;
  return c;
};
/** The join's switch on for one test (MOTION_STYLE_KNOBS.join is off by default since 12-19); back to the knob after. */
const joinOn = (t: { after(fn: () => void): void }) => { setMotionJoinOn(true); t.after(() => setMotionJoinOn(null)); };
const all = (value: number) => Object.fromEntries(DISPOSITION_IDS.map(id => [id, value])) as Record<DispositionId, number>;

test('a default card with nothing set: every factor exactly 1, the very neutral objects', () => {
  const style = motionStyleOf({ derived: deriveDispositions(DEFAULT_MOOD_PARAMETERS) });
  assert.deepEqual(style.values, all(50));
  assert.equal(style.join, NEUTRAL_FACTORS, 'join: the neutral object itself');
  assert.equal(style.own, NEUTRAL_FACTORS, 'own: all 50 gives exactly 1');
  assert.equal(motionStyleOf(null), NEUTRAL_STYLE);
  for (const axis of ['size', 'speed', 'often', 'approach'] as const) assert.equal(axisFactor(axis, all(0)), 1);
});

test('the join adds only set minus derived: a set value equal to the card\'s is no change, whatever the value', t => {
  joinOn(t);
  const lively = card({ playful: 1.8 }), derived = deriveDispositions(lively);
  assert.ok(derived.lively > 60, `this card derives a lively character (${derived.lively})`);
  const same = motionStyleOf({ derived: deriveDispositions(lively), stored: { ...derived } });
  assert.equal(same.join, NEUTRAL_FACTORS, 'stored == derived: the join is neutral (not the raw slider value)');
  assert.ok(same.own.size > 1 && same.own.often > 1, 'her own factors read the value itself');
  const dragged = motionStyleOf({ derived: deriveDispositions(lively), stored: { ...derived, lively: derived.lively + 15 } });
  assert.equal(dragged.delta.lively, 15);
  assert.ok(Math.abs(dragged.join.size - (1 + 0.15 * 15 / 50)) < 1e-12, `the join from the 15 points dragged: ${dragged.join.size}`);
  assert.ok(Math.abs(dragged.join.often - (1 + 0.2 * 15 / 50)) < 1e-12);
  // The host's derived values (ReactionDispositionsView.derived) give the same as the card.
  assert.deepEqual(motionStyleOf({ derived, stored: { ...derived, lively: derived.lively + 15 } }).join, dragged.join);
});

test('every factor stays within 0.8–1.2 for any six dispositions, and 50 gives exactly 1', t => {
  joinOn(t);
  const steps = [0, 20, 50, 80, 100];
  let low = Infinity, high = -Infinity;
  const ids = DISPOSITION_IDS, values = all(50);
  const walk = (i: number) => {
    if (i === ids.length) {
      for (const f of [motionStyleOf({ derived: deriveDispositions(DEFAULT_MOOD_PARAMETERS), stored: values }).own, motionStyleOf({ derived: deriveDispositions(DEFAULT_MOOD_PARAMETERS), stored: values }).join])
        for (const axis of ['size', 'speed', 'often', 'approach'] as const) { low = Math.min(low, f[axis]); high = Math.max(high, f[axis]); }
      return;
    }
    for (const v of steps) { values[ids[i]] = v; walk(i + 1); }
    values[ids[i]] = 50;
  };
  walk(0);
  assert.ok(low >= MOTION_STYLE_KNOBS.low - 1e-12 && high <= MOTION_STYLE_KNOBS.high + 1e-12, `${low}..${high}`);
  assert.ok(low < 0.85 && high > 1.15, 'the range is used');
  // The join's own extreme: a card deriving 0, set to 100.
  const far = motionStyleOf({ derived: all(0), stored: all(100) });
  for (const axis of ['size', 'speed', 'often', 'approach'] as const) assert.ok(far.join[axis] <= 1.2 && far.join[axis] >= 0.8);
});

test('the mapping: lively bigger, quicker, more; restrained smaller and fewer; volatile quicker; clingy approaches more', () => {
  const at = (id: DispositionId, v = 85) => motionStyleOf({ derived: deriveDispositions(DEFAULT_MOOD_PARAMETERS), stored: { ...all(50), [id]: v } }).own;
  const lively = at('lively'), restrained = at('restrained'), volatile = at('volatile'), clingy = at('clingy');
  assert.ok(lively.size > 1 && lively.speed > 1 && lively.often > 1 && lively.approach === 1);
  assert.ok(restrained.size < 1 && restrained.speed === 1 && restrained.often < 1);
  assert.ok(volatile.speed > 1 && volatile.size === 1 && volatile.often === 1);
  assert.ok(clingy.approach > 1 && clingy.size === 1);
  assert.equal(at('shy'), NEUTRAL_FACTORS); assert.equal(at('soothable'), NEUTRAL_FACTORS);
  assert.equal(lively.softness, 1); assert.equal(lively.asymmetry, 0);
});

test('the switch: her own factors reach the new layers only while it is on (default off)', () => {
  const style = motionStyleOf({ derived: deriveDispositions(DEFAULT_MOOD_PARAMETERS), stored: { ...all(50), lively: 85 } });
  assert.equal(MOTION_STYLE_KNOBS.enabled, false, 'default off');
  try {
    setMotionStyleOn(false);
    assert.equal(styleOwn(style), NEUTRAL_FACTORS);
    setMotionStyleOn(true);
    assert.equal(styleOwn(style), style.own);
    assert.equal(styleOwn(null), NEUTRAL_FACTORS);
  } finally { setMotionStyleOn(null); }
});

test('the joined mood view: the same object when nothing was dragged; scaled intensity, capped gesture, bounded idle gesture', () => {
  const view = faceView({ primary: 'happy' });
  view.gesture = { id: 'g1', at: 0, expiresAt: 10, intent: 'upbeat', strength: 0.65, reason: '' };
  view.idleGesture = { cueId: 'i1', kind: 'motion', shape: 'tilt', side: 1, amplitude: 0.08, eyes: 1, pace: 1, smile: 1 };
  assert.equal(joinedMoodView(view, NEUTRAL_FACTORS), view);
  const big = { ...NEUTRAL_FACTORS, size: 1.15, speed: 1.1 };
  const joined = joinedMoodView(view, big);
  assert.notEqual(joined, view);
  assert.equal(joinedMoodView(view, big), joined, 'the same inputs: the same object');
  assert.ok(Math.abs(joined.snapshot.intensity.expression - 57.5) < 1e-9 && Math.abs(joined.snapshot.intensity.posture - 57.5) < 1e-9);
  assert.equal(joined.snapshot.intensity.gaze, view.snapshot.intensity.gaze, 'gaze not joined');
  assert.equal(joined.gesture!.strength, CHAT_GESTURE_MAX_STRENGTH, 'never past the cap');
  assert.equal(joined.gesture!.id, 'g1');
  assert.ok(Math.abs(joined.idleGesture!.amplitude - 0.092) < 1e-9 && Math.abs(joined.idleGesture!.pace - 1 / 1.1) < 1e-9);
  assert.equal(view.snapshot.intensity.expression, 50, 'the host view is not changed');
  assert.equal(chatGestureStrengthFor(0.4, 0.85), 0.34);
  assert.equal(chatGestureStrengthFor(0.4, 1), 0.4);
  const bad = { ...view.idleGesture!, amplitude: 0.3 };
  assert.equal(styledIdleGesture(bad, 0.6, 1), bad, 'one the stage refuses stays refused');
  assert.equal(styledIdleGesture({ ...view.idleGesture!, amplitude: 0.19 }, 1.2, 1).amplitude, 0.2, 'within its bound');
});

test('the layers\' helpers: neutral hands back the input itself; hers scale it', () => {
  const motion = moodMotion({ D: 70, N: 65 });
  assert.equal(withCharacter(motion, NEUTRAL_FACTORS), motion);
  const own = { size: 1.1, speed: 1.08, approach: 1.15 };
  const m = withCharacter(motion, own);
  assert.ok(Math.abs(m.hz - motion.hz * 1.08) < 1e-12 && Math.abs(m.amp - motion.amp * 1.1) < 1e-12 && m.toward === 1.15 && m.zeta === motion.zeta && m.lag === motion.lag);
  const tempo = blinkTempoOf({ label: 'calm' });
  assert.equal(blinkTempoWithBase(tempo, NEUTRAL_FACTORS), tempo);
  assert.equal(blinkTempoWithBase(null, NEUTRAL_FACTORS), null);
  const based = blinkTempoWithBase(null, { often: 1.2, speed: 0.9 })!;
  assert.ok(Math.abs(based.intervalS - BLINK_CALM_TEMPO.intervalS / 1.2) < 1e-12 && Math.abs(based.lengthS - BLINK_CALM_TEMPO.lengthS / 0.9) < 1e-12);
  // The head's rhythm: join 1 is the card's own rhythm, bit for bit.
  const p = lifeParameters({ values: { N: 60 }, intensity: { posture: 50 } }, null, 1, emptyLifeParameters());
  assert.deepEqual(headTemper(p, null, { playful: 1.3 }, NEUTRAL_FACTORS), headTemper(p, null, { playful: 1.3 }));
  const quick = headTemper(p, null, { playful: 1.3 }, { often: 1.14, speed: 1.08 }), plain = headTemper(p, null, { playful: 1.3 });
  assert.ok(quick.often > plain.often && quick.quick > plain.quick && quick.size === plain.size);
});

test('speech beats: her how-often spaces them, never drops one; 1 is the schedule as before', () => {
  const play = (often: number | null) => {
    const s = new SpeechBeatSchedule();
    if (often !== null) s.setDensity(often);
    s.begin('r', 'shown', 0);
    s.add('r', [{ word: 'smile', at: 0 }, { word: 'nod', at: 2 }, { word: 'tilt', at: 4 }, { word: 'laugh', at: 6 }, { word: 'smile', at: 8 }] as never, 0);
    s.shown('r', 20, 0); s.done('r', 20, 0);
    const times: number[] = [];
    for (let t = 0; t <= 8000; t += 10) for (const _ of s.due(t)) times.push(t);
    return times;
  };
  const before = play(null);
  assert.deepEqual(play(1), before, 'density 1: identical');
  const lively = play(1.2), restrained = play(0.8);
  assert.equal(lively.length, 5); assert.equal(restrained.length, 5);
  assert.ok(lively[4] < before[4] && restrained[4] > before[4], `${lively} / ${before} / ${restrained}`);
  const gaps = (often: number) => { const s = new SpeechBeatSchedule(); s.setDensity(often); s.begin('r', 'shown', 0);
    s.add('r', [{ word: 'smile', at: 0 }, { word: 'nod', at: 1 }] as never, 0); s.performanceOnly('r', 0);
    const times: number[] = []; for (let t = 0; t <= 3000; t += 1) for (const _ of s.due(t)) times.push(t); return times[1] - times[0]; };
  assert.equal(gaps(1), 850); assert.ok(gaps(1.2) < 850 && gaps(0.8) > 850 && gaps(0.8) <= 1200);
});

test('the stage\'s mood path: only this character\'s really stored values count; nothing dragged hands the host\'s view back itself', t => {
  joinOn(t);
  const view = faceView({ primary: 'happy', characterId: 'a' });
  const derived = deriveDispositions(view.parameters), lively = { ...derived, lively: 85 };
  const kept = (characterId: string | null, stored: boolean, values = lively) => ({ characterId, stored, values, derived });
  assert.equal(storedFor(kept('a', true), 'a'), lively);
  assert.equal(storedFor(kept('b', true), 'a'), null, 'another character\'s sliders are not hers');
  assert.equal(storedFor(kept('a', false), 'a'), null, 'nothing stored: her card alone');
  assert.equal(storedFor(kept(null, true), null), null);
  assert.equal(storedFor(null, 'a'), null);
  // Nothing dragged (no view, another character's, or stored equal to her card): the very same view object.
  for (const d of [null, kept('b', true), kept('a', true, { ...derived }), kept('a', false)]) assert.equal(styleForMood(view, d, deriveDispositions).view, view, JSON.stringify(d));
  // Dragged: the layers that read the card see the join (not her own numbers), and the stage keeps her style.
  const moved = styleForMood(view, kept('a', true), deriveDispositions);
  assert.notEqual(moved.view, view);
  assert.ok(moved.style && moved.style.join.size > 1 && moved.view.snapshot!.intensity.posture! > view.snapshot!.intensity.posture!);
  assert.deepEqual(moved.style!.values, lively);
  // A card that derives lively with nothing stored: own is lively, the join is neutral, so the view is the host's.
  const card2 = structuredClone(view.parameters); card2.weights.playful = 1.8;
  const livelyCard = { ...view, parameters: card2 }, own = styleForMood(livelyCard, null, deriveDispositions);
  assert.equal(own.view, livelyCard, 'her card alone: the layers read it exactly as before');
  assert.ok(own.style!.own.size > 1);
  assert.equal(own.style!.join, NEUTRAL_FACTORS);
  assert.deepEqual(styleForMood(null, kept('a', true), deriveDispositions), { style: null, view: null });
});

test('the join is off by default (12-19): a character whose stored dispositions differ from her card moves exactly as today', () => {
  assert.equal(MOTION_STYLE_KNOBS.join, false, 'the knob: off');
  assert.equal(motionJoinOn(), false);
  const view = faceView({ primary: 'happy', characterId: 'a' });
  const derived = deriveDispositions(view.parameters);
  // Dragged on every axis the join reads (smaller, slower, fewer): the factors stay neutral and the stage gets the host's view itself.
  const stored = { ...derived, lively: 30, restrained: 75, volatile: 35, clingy: 35 };
  const style = motionStyleOf({ derived, stored, characterId: 'a' });
  assert.equal(style.join, NEUTRAL_FACTORS);
  assert.deepEqual(style.values, stored, 'her values are still hers (the new layers read them behind their own switch)');
  assert.equal(styleForMood(view, { characterId: 'a', stored: true, values: stored }, deriveDispositions).view, view);
  // Knobs a caller hands in keep their own join.
  assert.notEqual(motionStyleOf({ derived, stored }, { ...MOTION_STYLE_KNOBS, join: true }).join, NEUTRAL_FACTORS);
  setMotionJoinOn(true);
  try { assert.notEqual(motionStyleOf({ derived, stored }).join, NEUTRAL_FACTORS, 'the override turns it on'); } finally { setMotionJoinOn(null); }
});

test('her way of moving keeps its own copy of the six disposition ids (shared/mood cannot be imported under shared/stage): the same list as I-037', () => {
  assert.deepEqual([...MOTION_DISPOSITIONS], [...DISPOSITION_IDS]);
});

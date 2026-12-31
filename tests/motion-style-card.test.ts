// I-302 (docs/claude/2026-12-25-more-i302.md): the numbers each character's card gives her way of moving, and the idle model at her size
// and pace. Off, a default card, or the held idle: exactly as today. Three bundled characters: told apart, never past the bounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import gene from '../shared/cards/presets/gene-balanced-card.json';
import mumi from '../shared/cards/presets/mumi-card.json';
import one from '../shared/cards/presets/one-card.json';
import { DEFAULT_MOOD_PARAMETERS, type MoodParameters } from '../shared/foundation/mood';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { BeatsOften, MOTION_STYLE_KNOBS, NEUTRAL_FACTORS, motionStyleOf, setMotionStyleOn, styleOwn } from '../shared/behaviors/motion-style';
import { blinkTempoWithBase } from '../shared/behaviors/blink-rhythm/blink-rhythm';
import { IDLE_STYLE, IdleCharacter } from '../src/unbound/motion/idle-character';
import { REST_TARGETS, type PoseTargets } from '../src/unbound/motion/generator';
import { idleStyleNow } from '../src/unbound/window-mode/window-performance';
import { styleRun, styleHash, type StyleModel } from './helpers/motion-style-run';
import { surprises } from './helpers/unbound-window';
import { MEASURE_SCENE } from '../scripts/dev/motion-style/cases';
import { faceView } from './helpers/window-face-fixture';

const CARDS = { Gene: gene, Mumi: mumi, One: one } as const;
const parametersOf = (name: keyof typeof CARDS) => CARDS[name].card.mood.parameters as unknown as MoodParameters;
const styleFor = (parameters: MoodParameters) => motionStyleOf({ derived: deriveDispositions(parameters), card: parameters });
const AXES = ['size', 'speed', 'often', 'approach'] as const;

test('a default card, or no card, adds nothing: the very same factors', () => {
  const derived = deriveDispositions(DEFAULT_MOOD_PARAMETERS);
  assert.equal(motionStyleOf({ derived, card: DEFAULT_MOOD_PARAMETERS }).shown, NEUTRAL_FACTORS);
  assert.equal(motionStyleOf({ derived }).shown, NEUTRAL_FACTORS);
  assert.equal(motionStyleOf({ derived, card: { baseline: { D: NaN }, intensity: null } }).shown, NEUTRAL_FACTORS, 'unreadable numbers');
});

test('the three bundled characters are told apart, within the bounds; the switch off shows none of it', t => {
  t.after(() => setMotionStyleOn(null));
  const [g, m, o] = (['Gene', 'Mumi', 'One'] as const).map(name => styleFor(parametersOf(name)));
  setMotionStyleOn(false);
  for (const s of [g, m, o]) assert.equal(styleOwn(s), NEUTRAL_FACTORS);
  // What the stance, sleep and full screen read (own) does not move with the card: only the switched layers do.
  assert.deepEqual(g.own, motionStyleOf({ derived: deriveDispositions(parametersOf('Gene')) }).own);
  setMotionStyleOn(true);
  const [G, M, O] = [g, m, o].map(styleOwn);
  assert.ok(G.size / M.size > 1.4 && G.size / O.size > 1.4, `size ${G.size} ${M.size} ${O.size}`);
  assert.ok(G.speed / M.speed > 1.25 && O.speed / M.speed > 1.1, `speed ${G.speed} ${M.speed} ${O.speed}`);
  assert.ok(G.often / M.often > 1.5 && G.often / O.often > 1.5, `often ${G.often} ${M.often} ${O.often}`);
  for (const f of [G, M, O]) for (const axis of AXES) { const [low, high] = MOTION_STYLE_KNOBS.shown[axis]; assert.ok(f[axis] >= low && f[axis] <= high, axis); }
  // The furthest card there can be stays within the bounds too.
  const far = structuredClone(DEFAULT_MOOD_PARAMETERS);
  for (const key of ['D', 'N', 'E', 'C'] as const) far.baseline[key] = 95;
  far.intensity.posture = 100; far.intensity.playful = 100;
  for (const axis of AXES) assert.ok(styleOwn(styleFor(far))[axis] <= MOTION_STYLE_KNOBS.shown[axis][1], axis);
  // Blinks keep their own narrower range: never a tic, never a stare.
  const tempo = blinkTempoWithBase(null, { often: 1.45, speed: 0.6 })!, calm = blinkTempoWithBase(null, { often: 1.2, speed: 0.8 })!;
  assert.deepEqual(tempo, calm);
});

test('the spacing of her beats reads her card too, not her dispositions alone; only her own card', t => {
  t.after(() => setMotionStyleOn(null));
  const parameters = parametersOf('Gene'), derived = deriveDispositions(parameters);
  const view = { characterId: 'a', values: derived, derived, stored: false, items: [] };
  const beats = new BeatsOften();
  setMotionStyleOn(true);
  beats.dispositions(view);
  assert.equal(beats.seen({ characterId: 'a', parameters }), styleOwn(styleFor(parameters)).often);
  assert.equal(beats.seen({ characterId: 'b', parameters }), motionStyleOf({ derived }).own.often, "another character's card is not used");
  setMotionStyleOn(false);
  assert.equal(beats.seen({ characterId: 'a', parameters }), 1);
});

test('her idle: her size and pace on the targets any model has; arms less; eased; held as it is; off the very sample', () => {
  const sample: PoseTargets = { ...REST_TARGETS, head: { yaw: 0.1, pitch: -0.05, roll: 0.02 }, torso: { yaw: 0.02, pitch: 0.01, roll: 0 },
    pelvis: { lateral: 0.004, forward: 0, vertical: 0 }, armRot: { left: { upper: { yaw: 0.1, pitch: 0, roll: 0 }, elbow: { yaw: 0, pitch: 0.2, roll: 0 } }, right: { upper: { yaw: -0.1, pitch: 0, roll: 0 }, elbow: { yaw: 0, pitch: 0.2, roll: 0 } } } };
  const idle = new IdleCharacter();
  idle.frame(1 / 60);
  assert.equal(idle.sized(sample), sample);
  assert.equal(idle.pace, 1);
  idle.set({ size: 1.4, pace: 0.8 });
  idle.frame(1 / 60);
  assert.ok(idle.size > 1 && idle.size < 1.05, `eased in, not switched: ${idle.size}`);
  for (let i = 0; i < 600; i++) idle.frame(1 / 60);
  assert.equal(idle.size, 1.4); assert.equal(idle.pace, 0.8);
  const big = idle.sized(sample);
  assert.ok(Math.abs(big.head.yaw - 0.14) < 1e-12 && Math.abs(big.pelvis.lateral - 0.0056) < 1e-12 && Math.abs(big.torso.yaw - 0.028) < 1e-12);
  assert.ok(Math.abs(big.armRot!.left.upper.yaw - 0.1 * IDLE_STYLE.armsMost) < 1e-12, `arms: ${big.armRot!.left.upper.yaw}`);
  assert.equal(sample.head.yaw, 0.1, 'the sample itself is not changed');
  idle.frame(1 / 60, true);
  assert.equal(idle.sized(sample), sample, 'the held idle is the same on every model');
  idle.set({ size: 9, pace: NaN });
  for (let i = 0; i < 600; i++) idle.frame(1 / 60);
  assert.equal(idle.size, IDLE_STYLE.size[1]); assert.equal(idle.pace, 1);
});

test('her idle reads her mood against her own usual, on top of her character; the switch off: nothing', t => {
  t.after(() => setMotionStyleOn(null));
  const view = faceView({ primary: 'happy', characterId: 'a' });
  view.parameters = structuredClone(parametersOf('Mumi'));
  view.snapshot.values = { ...view.parameters.baseline };
  const style = styleFor(view.parameters);
  setMotionStyleOn(false);
  assert.equal(idleStyleNow(style, view), null);
  setMotionStyleOn(true);
  assert.deepEqual(idleStyleNow(style, view), { size: style.shown.size, pace: style.shown.speed }, 'at her usual: her character alone');
  view.snapshot.values = { ...view.parameters.baseline, D: 80, N: 80 };
  const excited = idleStyleNow(style, view)!;
  assert.ok(excited.size > style.shown.size && excited.pace > style.shown.speed);
  view.snapshot.values = { ...view.parameters.baseline }; view.fatigue = { A: 0.85, sleeping: false } as never;
  const sleepy = idleStyleNow(style, view)!;
  assert.ok(sleepy.pace < style.shown.speed && sleepy.size < style.shown.size);
});

test('on the real window frame loop: each bundled character, each on her own model and one bare face — different from today, no new jumps', async t => {
  t.after(() => setMotionStyleOn(null));
  const { seconds, script } = MEASURE_SCENE;
  const worst = (frames: Awaited<ReturnType<typeof styleRun>>['frames']) => Math.max(...surprises(frames.map(f => f.turns)).perFrame);
  for (const [model, name] of [['Gene', 'Gene'], ['Mumi', 'Mumi'], ['One', 'One'], ['Sparse', 'Gene'], ['One', 'Mumi']] as [StyleModel, keyof typeof CARDS][]) {
    const options = { parameters: parametersOf(name), atBaseline: true, join: false };
    const off = await styleRun(model, 30, seconds, script, { ...options, on: false });
    const on = await styleRun(model, 30, seconds, script, { ...options, on: true });
    assert.ok(on.frames.some((f, i) => styleHash(f) !== styleHash(off.frames[i])), `${name} on ${model} moves differently`);
    assert.ok(on.frames.every(f => f.turns.every(q => Number.isFinite(q.w))), `${name} on ${model}: finite`);
    assert.ok(worst(on.frames) <= Math.max(1.25 * worst(off.frames), 0.6), `${name} on ${model}: ${worst(on.frames).toFixed(3)}° (off ${worst(off.frames).toFixed(3)}°)`);
  }
});

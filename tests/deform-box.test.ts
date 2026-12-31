/**
 * The soft layer's box (src/stage/deform/box/), by itself:
 *  - the drive: the outside follows a moment later and comes back, the same at 30, 60 and 144 frames a second; a pause, a huge step, a cut or a
 *    number that is none never blows up or kicks; every size is under its own limit; her breath is her body's own value, nothing of its own;
 *    knobs and switches ease;
 *  - what her face and mood show is continuous (no name decides, no threshold);
 *  - the tool on a synthetic model, MMD and VRM: off (the tool or the layer) installs nothing and leaves every number at exactly zero; on, the
 *    materials are patched, the outline's too; off again everything is as before; a turned head moves the rim late, the other way, and back;
 *  - the shader's text is the field's formula and sits under the small limit;
 *  - 「试一下」: a deep breath and a head turn for her figure, eased even when cut short;
 *  - the jelly's layer 2 leaves the head and the neck to it, eased, and nothing else.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderLib, Vector3, type Material, type SkinnedMesh } from 'three';
import { ALWAYS_LIMIT, defaultDeformKnobs, type DeformKnobs } from '../shared/stage/deform-tuning';
import { deformOff, defaultDeformSettings, normalizeDeformSettings, resolveDeform } from '../shared/stage/deform-settings';
import { defaultJellyTuning } from '../shared/stage/jelly-tuning';
import { BoxDrive, LagSpring, STILL_FACE, TRIAL, TRIAL_SECONDS, TURN_LIMIT, TWIST_LIMIT, boxFace, trialBreath, trialTurn, type BoxStep } from '../src/stage/deform/box/box-drive';
import { FACE_SHARE, boxField, boxMove, boxStill, ease5 } from '../src/stage/deform/box/box-field';
import { BOX_KIND, type BoxTool } from '../src/stage/deform/box/box-tool';
import { TrialTurn } from '../src/stage/deform/box/trial-turn';
import { injectDeform } from '../src/stage/deform/deform-shader';
import { SoftLayer, TOOLS, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import { FollowThrough } from '../src/stage/jelly/follow-through';
import { HEAD_WIDTH, deformModel, type DeformModel } from './helpers/deform-model';
import { loadPublicGeneForTargets } from './public-gene-fixture';

const SIZES = { amount: 1, breath: 1, mood: 1, follow: { hz: 2.4, damping: 0.8 } };
const still = (dt: number): BoxStep => ({ dt, head: [0, 0, 0], chest: [0, 0, 0], breath: 0, face: STILL_FACE, lift: 0 });

// ---- the drive ------------------------------------------------------------------------------------------------------------------------

/** A head's way (rad) the tests turn: 20 degrees one way and back, smooth. */
const yawAt = (t: number) => t < 0.5 ? 0 : t < 1.2 ? 0.35 * ease5((t - 0.5) / 0.7) : t < 2 ? 0.35 : t < 2.6 ? 0.35 * (1 - ease5((t - 2) / 0.6)) : 0;
function run(fps: number, over: (t: number) => Partial<BoxStep> = () => ({}), seconds = 4) {
  const d = new BoxDrive(), out: { t: number; turn: number[]; twist: number[]; move: number[]; crown: number[]; shoulder: number[]; chest: number[] }[] = [];
  for (let i = 0; i < 2 * fps; i++) d.step(still(1 / fps), SIZES); // the knobs are in
  for (let i = 1; i <= seconds * fps; i++) {
    const t = i / fps, turned = yawAt(t) - yawAt(t - 1 / fps);
    d.step({ ...still(1 / fps), head: [0, turned, 0], chest: [0, turned * 0.5, 0], breath: 0.5 * Math.sin(2 * Math.PI * 0.24 * t), ...over(t) }, SIZES);
    out.push({ t, ...structuredClone(d.shown) });
  }
  return out;
}
const at = <T extends { t: number }>(list: T[], t: number): T => list.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a);

test('the outside follows later, the other way, and comes back with hardly an overshoot; still, it is exactly where she is', () => {
  const r = run(60, () => ({ breath: 0 }));
  assert.equal(at(r, 0.4).turn[1], 0, 'nothing turned yet: exactly nothing');
  const going = Math.min(...r.filter(e => e.t < 1.2).map(e => e.turn[1])), back = Math.max(...r.filter(e => e.t > 2).map(e => e.turn[1]));
  assert.ok(going < -0.015 && back > 0.015, `behind: ${going} / ${back}`);
  assert.ok(Math.abs(at(r, 2).turn[1]) < 2e-3, 'held: it has caught up');
  const overshoot = Math.max(...r.filter(e => e.t > 1.2 && e.t < 2).map(e => e.turn[1]));
  assert.ok(overshoot > 0 && overshoot < 0.3 * -going, `a little past, then still: ${overshoot}`);
  assert.ok(Math.abs(r.at(-1)!.turn[1]) < 2e-3);
  assert.ok(r.every(e => e.turn[0] === 0 && e.turn[2] === 0), 'only about the axis she turned on');
});

test('30, 60 and 144 frames a second: the same motion', t => {
  const events = (s: number): Partial<BoxStep> => ({ lift: s > 0.3 && s < 0.7 ? 0.4 * Math.sin(Math.PI * (s - 0.3) / 0.4) : 0,
    face: { sad: 0.4 * ease5(s - 1), surprise: ease5(1 - Math.abs(s - 1.5) * 2), joy: 0.5, laugh: ease5(1 - Math.abs(s - 2.6)), stress: ease5(1 - Math.abs(s - 0.6) * 4), pat: s > 3 ? 1 : 0 } });
  const runs = [30, 60, 144].map(fps => run(fps, events));
  let worst = 0, where = '';
  for (const key of ['turn', 'twist', 'move', 'crown', 'shoulder', 'chest'] as const) for (const s of Array.from({ length: 38 }, (_, i) => 0.2 + i * 0.1)) {
    const [a, b, c] = runs.map(r => at(r, s)[key]);
    for (let k = 0; k < 3; k++) for (const other of [a[k], b[k]]) { const d = Math.abs(other - c[k]); if (d > worst) { worst = d; where = `${key} at ${s.toFixed(1)} s`; } }
  }
  t.diagnostic(`the largest difference between 30 / 60 and 144 frames a second: ${(worst * 100).toFixed(3)}% of her head's width (or rad), ${where}`);
  assert.ok(worst < 0.0035, `${worst} ${where}`);
});

test('a pause, a huge step, a cut, a number that is none: never a kick, never unbounded, and it goes on from there', () => {
  for (const dt of [0.3, 5, 600, 0, Number.NaN, 1e-9]) {
    const d = new BoxDrive();
    for (let i = 0; i < 120; i++) d.step({ ...still(1 / 60), head: [0, 0.06, 0], breath: 0.4 }, SIZES);
    d.step({ ...still(dt), head: [0, 3, 0], breath: 0.4 }, SIZES);
    d.step({ ...still(1 / 60), head: [Number.NaN, 0, 0], breath: Number.NaN, lift: Number.NaN, face: { ...STILL_FACE, sad: Number.NaN } }, SIZES);
    for (let i = 0; i < 240; i++) { d.step(still(1 / 60), SIZES); for (const v of Object.values(d.shown).flat()) assert.ok(Number.isFinite(v) && Math.abs(v) < 0.06, `after ${dt}: ${v}`); }
    assert.ok(Math.hypot(...d.shown.turn) < 1e-3, 'at rest again');
  }
  const d = new BoxDrive();
  for (let i = 0; i < 120; i++) d.step({ ...still(1 / 60), head: [0, 0.06, 0], breath: 0.5, face: { ...STILL_FACE, sad: 1 } }, SIZES);
  const shoulder = [...d.shown.shoulder];
  d.cut(false); d.step({ ...still(1e-6), breath: 0.5, face: { ...STILL_FACE, sad: 1 } }, SIZES);
  assert.ok(Math.hypot(...d.shown.turn) < 1e-9 && Math.hypot(...d.shown.twist) < 1e-9, 'what moved is forgotten, no impulse');
  assert.ok(Math.abs(d.shown.shoulder[1] - shoulder[1]) < 1e-4, 'a shape she holds does not jump');
});

test('every size has its limit; the breath is her body\'s own value, at once and no deeper than it may be; asleep (a shallow breath) it is shallow', () => {
  const hard = run(60, s => ({ head: [0.3 * Math.sin(s * 9), 0.3 * Math.cos(s * 7), 0.2], chest: [0.3, -0.3, 0.1], lift: Math.sin(s * 20), breath: 9, face: { sad: 1, surprise: 1, joy: 1, laugh: 1, stress: 1, pat: 1 } }));
  for (const e of hard) {
    assert.ok(Math.hypot(...e.turn) <= TURN_LIMIT * (1 + 1e-12) && Math.hypot(...e.twist) <= TWIST_LIMIT * (1 + 1e-12));
    for (const v of [...e.move, ...e.crown, ...e.shoulder, ...e.chest]) assert.ok(Math.abs(v) < 0.075);
  }
  const breathAt = (value: number) => { const d = new BoxDrive(); for (let i = 0; i < 240; i++) d.step(still(1 / 60), SIZES); d.step({ ...still(1 / 60), breath: value }, SIZES); return d.shown; };
  const full = breathAt(0.5), half = breathAt(0.25), out = breathAt(-0.5), asleep = breathAt(0.5 * 0.5);
  assert.ok(full.chest[2] > 0.015 && full.shoulder[1] > 0.006, 'in: her chest forward, her shoulders up');
  assert.deepEqual(asleep.chest, half.chest);
  assert.ok(Math.abs(full.chest[2] + out.chest[2]) < 1e-12, 'out is in, the other way');
  assert.ok(half.chest[2] > 0.45 * full.chest[2] && half.chest[2] < 0.65 * full.chest[2]);
  const none = new BoxDrive(); for (let i = 0; i < 240; i++) none.step({ ...still(1 / 60), breath: 0.5 }, { ...SIZES, breath: 0 });
  assert.deepEqual([...none.shown.chest, ...none.shown.shoulder], [0, 0, 0, 0, 0, 0], 'the breath slider at 0: nothing');
});

test('a knob, the tool or the mood turned: eased, never a step; off it is exactly nothing in the end', () => {
  const d = new BoxDrive(), face = { ...STILL_FACE, sad: 1 };
  let last = 0, most = 0;
  const go = (n: number, sizes: typeof SIZES | null, f = face) => { for (let i = 0; i < n; i++) { d.step({ ...still(1 / 60), breath: 0.5, face: f }, sizes); const v = d.shown.shoulder[1] + d.shown.chest[2]; most = Math.max(most, Math.abs(v - last)); last = v; } };
  go(300, SIZES); go(200, { ...SIZES, amount: 0.2, breath: 0.1 }); go(200, SIZES, STILL_FACE); go(400, null);
  assert.ok(most < 0.002, `the largest step of a frame: ${most}`);
  assert.ok(Math.abs(last) < 1e-5 && !d.visible);
});

test('her mood, her pat and her laugh have the shape they should: down and in, up, pressed, shaking', () => {
  const shown = (face: Partial<typeof STILL_FACE>, frames = 360) => { const d = new BoxDrive(); for (let i = 0; i < 120; i++) d.step(still(1 / 60), SIZES); for (let i = 0; i < frames; i++) d.step({ ...still(1 / 60), face: { ...STILL_FACE, ...face } }, SIZES); return d; };
  const sad = shown({ sad: 1 }).shown, up = shown({ surprise: 1 }).shown, pat = shown({ pat: 1 }).shown;
  assert.ok(sad.shoulder[1] < -0.015 && sad.chest[2] < 0 && sad.move[1] < 0); assert.ok(up.shoulder[1] > 0.01 && up.move[1] > 0.01); assert.ok(pat.crown[1] < -0.015 && Math.abs(pat.move[1]) < 0.006);
  const d = shown({ laugh: 1 }, 60), ys: number[] = [];
  for (let i = 0; i < 120; i++) { d.step({ ...still(1 / 60), face: { ...STILL_FACE, laugh: 1 } }, SIZES); ys.push(d.shown.shoulder[1]); }
  const crossings = ys.filter((y, i) => i > 0 && Math.sign(y) !== Math.sign(ys[i - 1])).length;
  assert.ok(Math.max(...ys) > 0.006 && crossings >= 16 && crossings <= 20, `${crossings} turns in two seconds`);
  // Happy is looser: the same turn shows more.
  const lag = (joy: number) => { const e = new BoxDrive(); for (let i = 0; i < 240; i++) e.step({ ...still(1 / 60), face: { ...STILL_FACE, joy } }, SIZES); let most = 0; for (let i = 0; i < 40; i++) { e.step({ ...still(1 / 60), head: [0, 0.0012, 0], face: { ...STILL_FACE, joy } }, SIZES); most = Math.max(most, Math.abs(e.shown.turn[1])); } return most; };
  assert.ok(lag(1) > 1.1 * lag(0) && lag(0.5) > lag(0) && lag(0.5) < lag(1));
  // A landing: her shoulders and head go on down a little, then back.
  const hop = new BoxDrive(); for (let i = 0; i < 120; i++) hop.step(still(1 / 60), SIZES);
  let low = 0; for (let i = 0; i < 60; i++) { hop.step({ ...still(1 / 60), lift: i < 24 ? 0.4 * Math.sin(Math.PI * i / 24) : 0 }, SIZES); if (i > 18) low = Math.min(low, hop.shown.shoulder[1]); }
  assert.ok(low < -0.004, `pressed on landing: ${low}`);
});

test('what her face and mood show is read continuously: nothing steps when a number moves a little', () => {
  const base = { share: { pleasant: 0.3, sad: 0.2 }, sadBrow: 0.05, smile: 0.1, surprise: [0.2, undefined], laugh: [undefined, 0.4], stress: 0.5, pat: 0 };
  const zero = boxFace({ share: null, sadBrow: 0, smile: 0, surprise: [], laugh: [], stress: 0, pat: 0 });
  assert.deepEqual(zero, STILL_FACE);
  const here = boxFace(base);
  assert.deepEqual([here.surprise, here.laugh, here.stress], [0.2, 0.4, 0.5]);
  const slide = (make: (u: number) => Parameters<typeof boxFace>[0], read: (f: ReturnType<typeof boxFace>) => number) => { let last = read(boxFace(make(0))), step = 0; for (let i = 1; i <= 200; i++) { const now = read(boxFace(make(i / 200))); step = Math.max(step, Math.abs(now - last)); last = now; } return { step, end: last }; };
  for (const [make, read] of [[(u: number) => ({ ...base, share: { pleasant: 0, sad: u } }), (f: ReturnType<typeof boxFace>) => f.sad], [(u: number) => ({ ...base, sadBrow: 0.18 * u }), (f: ReturnType<typeof boxFace>) => f.sad], [(u: number) => ({ ...base, share: { pleasant: u, sad: 0 } }), (f: ReturnType<typeof boxFace>) => f.joy]] as const) {
    const r = slide(make as never, read);
    assert.ok(r.step < 0.011 && r.end > 0.5, `${r.step} / ${r.end}`);
  }
  for (const bad of [Number.NaN, Infinity, -3, 7]) for (const v of Object.values(boxFace({ ...base, sadBrow: bad, smile: bad, surprise: [bad], laugh: [bad], stress: bad, pat: bad }))) assert.ok(v >= 0 && v <= 1);
});

test('the lag alone: exact for any step, and a held turn is zero lag', () => {
  const spring = { hz: 2.4, damping: 0.8 }, one = new LagSpring(), many = new LagSpring();
  one.step(0.25, [0.1, 0, 0], spring);
  for (let i = 0; i < 25; i++) many.step(0.01, [0.004, 0, 0], spring);
  assert.ok(Math.abs(one.x[0] - many.x[0]) < 1e-12, 'one long step of a steady turn is the same as many short ones');
  one.step(1e6, [0, 0, 0], spring); assert.ok(Math.abs(one.x[0]) < 1e-12);
});

// ---- 试一下 -----------------------------------------------------------------------------------------------------------------------------

test('she does it by herself once: two small head turns for her figure, then one deep breath, each starting and ending in nothing; cut short, her head eases back', () => {
  let most = 0, last = 0, left = 0, right = 0;
  for (let t = 0; t <= TRIAL_SECONDS + 1; t += 1 / 60) {
    const turn = trialTurn(t); left = Math.max(left, turn); right = Math.min(right, turn); most = Math.max(most, Math.abs(turn - last)); last = turn;
    const breath = trialBreath(t); assert.ok(breath >= 0 && breath <= 1); if (t < TRIAL.turnS || t > TRIAL_SECONDS) assert.equal(breath, 0);
  }
  assert.ok(left > 0.15 && right < -0.15 && most < 0.02 && last === 0 && trialTurn(0) === 0 && trialTurn(-1) === 0);
  const d = new BoxDrive(); for (let i = 0; i < 120; i++) d.step(still(1 / 60), SIZES);
  d.start(false);
  let deepest = 0; for (let i = 0; i < 60 * (TRIAL_SECONDS + 0.5); i++) { d.step(still(1 / 60), SIZES); deepest = Math.max(deepest, d.shown.chest[2]); }
  assert.ok(deepest > 0.02 && d.trial === -1 && Math.abs(d.shown.chest[2]) < 1e-9);
  // Cut short in the middle of a turn: what her figure adds comes back over many frames, never in one.
  for (const fps of [60, 30]) {
    const turn = new TrialTurn(); let shown = 0, step = 0;
    for (let i = 0; i < 0.5 * fps; i++) { const now = turn.step(1 / fps, trialTurn(i / fps)); step = Math.max(step, Math.abs(now - shown)); shown = now; }
    const from = shown; assert.ok(from > 0.05);
    for (let i = 0; i < 2 * fps; i++) { const now = turn.step(1 / fps, 0); step = Math.max(step, Math.abs(now - shown)); shown = now; }
    assert.equal(shown, 0, 'and then exactly nothing');
    assert.ok(step < (fps === 60 ? 0.02 : 0.04), `${fps}: ${step} rad in a frame`);
  }
});

// ---- the tool on a synthetic model ------------------------------------------------------------------------------------------------------

const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
/** The synthetic head of the other tests with a head part that carries its face and hair, and a rib cage on the base bone. */
function boxed(format: 'mmd' | 'vrm'): DeformModel {
  const model = deformModel(format), { source, parts } = model.context, head = parts.head.part!;
  const weights = source.meshes.map(m => m.bone[0] === 1 ? new Float32Array(m.rest.length / 3).fill(1) : null);
  const torso = source.meshes.map(m => m.bone[0] === 0 ? new Float32Array(m.rest.length / 3).fill(1) : null);
  const k = head.frame.size / HEAD_WIDTH;
  return { ...model, context: { source, parts: { ...parts, head: { ...parts.head, part: { ...head, weights, hang: weights.map(() => null) } } as never,
    torso: { part: { frame: { bone: 0, origin: [0, 3 * k, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], size: 3 * k }, weights: torso }, sure: 1, why: 'synthetic' } } } };
}
const on = (change: (t: DeformKnobs) => void = () => {}): DeformKnobs => { const t = defaultDeformKnobs(); t.enabled = true; t.grab.enabled = false; t.box = { ...t.box, enabled: true, amount: 1, breath: 1 }; change(t); return t; };
function harness(format: 'mmd' | 'vrm', fps: number, knobs: DeformKnobs | null = on()) {
  const model = boxed(format), layer = new SoftLayer(model.context);
  layer.configure(knobs);
  const frame = (over: Partial<SoftLayerFrame> = {}, dt = 1 / fps) => { model.root.updateMatrixWorld(true); layer.update({ dt, view: model.view, pinch: null, ...over }); };
  const tool = layer.tools.find(t => t.name === 'box') as BoxTool;
  const vector = (name: string) => tool.uniforms[`shDeformBox${name}`].value as Vector3;
  return { model, layer, frame, tool, vector };
}
const hooked = (model: DeformModel) => model.meshes.flatMap(mesh => list(mesh.material)).map(m => Object.hasOwn(m, 'onBeforeCompile'));
const NAMES = ['Turn', 'Move', 'Crown', 'Twist', 'Shoulder', 'Chest'];

test('the box comes after the pinch, puff and pull (the press after it, then the tools made later), off by default, under the small limit; a model without a head has none; without a rib cage her head still has', () => {
  assert.equal(TOOLS[TOOLS.indexOf(BOX_KIND) + 1]?.name ?? null, 'press');
  assert.equal(defaultDeformSettings().tools.box.enabled, false);
  assert.ok(deformOff({ ...defaultDeformSettings(), enabled: true, tools: { ...defaultDeformSettings().tools, grab: { ...defaultDeformSettings().tools.grab, enabled: false } } }));
  const { context } = boxed('mmd');
  assert.equal(BOX_KIND.make(context)!.tier, 'always');
  assert.equal(BOX_KIND.missing({ ...context, parts: { ...context.parts, head: { part: null, sure: 0, why: 'none' } } }), 'no-head');
  const bare = BOX_KIND.make({ ...context, parts: { ...context.parts, torso: { part: null, sure: 0, why: 'none' } } })!;
  assert.equal(bare.state().body, 0);
  const knobs = resolveDeform(normalizeDeformSettings({ enabled: true, softness: 1, tools: { box: { enabled: true, amount: 1, breath: 1 } } }));
  assert.ok(knobs.box.enabled && knobs.box.amount === 1 && knobs.box.breath === 1, 'bounded once more whatever the softness');
});

for (const format of ['mmd', 'vrm'] as const) for (const fps of [60, 30]) {
  test(`${format}, ${fps} fps: off installs nothing and stays exactly zero; on, her materials and their outlines; a turned head: the rim late and back; off again: as before`, () => {
    for (const knobs of [null, on(t => { t.box.enabled = false; t.grab.enabled = true; }), on(t => { t.enabled = false; })]) {
      const h = harness(format, fps, knobs);
      for (let i = 0; i < fps; i++) { h.model.head.rotation.y = Math.sin(i / 5); h.frame({ breath: 0.5, box: { ...STILL_FACE, sad: 1, lift: 1 } }); }
      assert.ok(!hooked(h.model).some(Boolean) && h.layer.state().showing === false);
      for (const name of NAMES) assert.equal(h.vector(name).length(), 0, name);
    }
    const h = harness(format, fps), keys = h.model.meshes.flatMap(mesh => list(mesh.material)).map(m => m.customProgramCacheKey()), attributes = h.model.meshes.map(mesh => Object.keys(mesh.geometry.attributes).sort());
    for (let i = 0; i < 2 * fps; i++) h.frame();
    assert.ok(hooked(h.model).every(Boolean), 'the face, the hair, the body and the outline');
    assert.ok(h.vector('Turn').length() < 1e-9);
    let behind = 0, after = 0, step = 0, last = new Vector3();
    for (let i = 1; i <= 3 * fps; i++) {
      const t = i / fps;
      h.model.head.rotation.y = 0.4 * ease5(t / 0.6);
      h.frame();
      const now = h.vector('Turn').clone();
      if (t < 0.6) behind = Math.min(behind, now.y);
      if (t > 2) after = Math.max(after, Math.abs(now.y));
      step = Math.max(step, now.distanceTo(last)); last = now;
    }
    assert.ok(behind < -0.02, `late: ${behind}`); assert.ok(after < 2e-3, 'caught up');
    assert.ok(step < (fps === 60 ? 0.006 : 0.011), `the largest step of a frame ${step} rad`);
    // The shader is told where the box is: a rest point of her head is where it should be in it, whatever the head's pose or the root's size.
    const part = h.model.context.parts.head.part!, p = new Vector3(part.frame.origin[0] + part.frame.size * 0.3, part.frame.origin[1] + part.frame.size * 0.5, part.frame.origin[2]);
    const world = p.clone(), matrix = h.tool.uniforms.shDeformBoxHead.value as import('three').Matrix4;
    const head = h.layer as unknown as { head: { now(): { toWorld: import('three').Matrix4 } } };
    world.applyMatrix4(head.head.now().toWorld);
    const q = world.clone().applyMatrix4(matrix);
    assert.ok(q.distanceTo(new Vector3(0.3, 0.5, 0)) < 1e-5, q.toArray().join(', '));
    const out = new Vector3(0, 1, 0).applyMatrix3(h.tool.uniforms.shDeformBoxHeadOut.value as import('three').Matrix3);
    assert.ok(Math.abs(out.length() - HEAD_WIDTH) < 1e-4, `one head width in the world: ${out.length()}`);
    h.layer.configure(on(t => { t.box.enabled = false; t.grab.enabled = true; }));
    for (let i = 0; i < 4 * fps; i++) h.frame({ breath: 0.5 });
    assert.ok(!hooked(h.model).some(Boolean));
    assert.deepEqual(h.model.meshes.flatMap(mesh => list(mesh.material)).map(m => m.customProgramCacheKey()), keys);
    assert.deepEqual(h.model.meshes.map(mesh => Object.keys(mesh.geometry.attributes).sort()), attributes);
    for (const name of NAMES) assert.equal(h.vector(name).length(), 0);
  });
}

test('a hard cut, a pause, a teleport, hidden: no impulse; the drawn boxes are what the drive says times the layer\'s fade', () => {
  const h = harness('mmd', 60);
  for (let i = 0; i < 120; i++) { h.model.head.rotation.y = Math.sin(i / 8) * 0.4; h.frame({ breath: 0.3, resetSerial: 1 }); }
  assert.ok(h.vector('Turn').length() > 1e-3);
  h.model.head.rotation.y = 2; h.frame({ breath: 0.3, resetSerial: 2 });
  assert.ok(h.vector('Turn').length() < 1e-9, 'the guard reset her: nothing is owed for the jump');
  h.model.head.rotation.y = -2; h.frame({ breath: 0.3, resetSerial: 2 }, 3);
  assert.ok(h.vector('Turn').length() < 1e-9, 'a pause');
  h.model.head.rotation.y = 2; h.frame({ breath: 0.3, resetSerial: 2 }, 1 / 60);
  assert.ok(h.vector('Turn').length() < 1e-9, 'a turn faster than any motion is a cut');
  assert.ok(Math.abs(h.vector('Chest').z - h.tool.drive.shown.chest[2]) < 1e-12);
  h.layer.hide();
  assert.ok(!hooked(h.model).some(Boolean));
});

test('the shader text is the field\'s formula, in the small limit\'s tier; with the box still and every other tool the sum is untouched', () => {
  const h = harness('mmd', 60), text = injectDeform(ShaderLib.phong.vertexShader, h.layer.tools)!;
  const order = ['cross(shDeformBoxTurn, shDeformBoxQ)', 'shDeformBox.w * shDeformBoxChest', 'shDeformCap.z * tanh(', 'shDeformActed * tanh(', 'shDeformGrabMove[0]', 'length(shDeformSum)'].map(s => text.indexOf(s));
  assert.ok(order.every(p => p > 0), order.join(', ')); assert.deepEqual(order, [...order].sort((a, b) => a - b));
  for (const name of NAMES) assert.ok(text.includes(`uniform vec3 shDeformBox${name};`) && h.layer.uniforms[`shDeformBox${name}`], name);
  assert.ok(h.tool.body.includes(`${FACE_SHARE.toFixed(4)} * shDeformBoxT + shDeformBoxMove`) && h.tool.body.includes('shDeformBase'));
  assert.equal((h.tool.body.match(/shDeformMove \+=/g) ?? []).length, 2);
  const shown = { turn: [0.01, 0.02, -0.01], move: [0, 0.01, 0.002], crown: [0, -0.02, 0], twist: [0.01, -0.02, 0.005], shoulder: [0, 0.02, 0.001], chest: [0, 0.005, 0.02] };
  const w = [0.8, 0.5, 0.6, 0.4], q = [0.3, 0.6, 0.2] as const, b = [0.4, 0.5, 0.3] as const, moved = boxMove(w, q, b, 0.9, shown);
  assert.ok(Math.hypot(...moved.head) > 0 && Math.hypot(...moved.body) > 0);
  assert.deepEqual(boxMove([1, 1, 1, 1], q, b, 0.9, boxStill()), { head: [0, 0, 0], body: [0, 0, 0] });
  const face = boxMove([1, 0, 0, 0], q, b, 0.9, { ...boxStill(), turn: [0, 0.02, 0] }).head, rim = boxMove([1, 1, 0, 0], q, b, 0.9, { ...boxStill(), turn: [0, 0.02, 0] }).head;
  assert.ok(Math.abs(face[0] / rim[0] - FACE_SHARE) < 1e-12, 'her face has its share of the turn, the rim all of it');
  assert.equal(h.tool.tier, 'always'); assert.ok(ALWAYS_LIMIT === 0.03);
});

test('try it out through the layer: only when it is on, once at a time, and a deep breath shows; her figure is asked for a head turn', () => {
  const off = harness('mmd', 60, on(t => { t.box.enabled = false; t.grab.enabled = true; }));
  off.frame(); assert.equal(off.layer.tryOut('box'), false);
  const h = harness('mmd', 60);
  for (let i = 0; i < 120; i++) h.frame();
  assert.equal(h.layer.trialTurn, 0);
  assert.equal(h.layer.tryOut('box'), true); assert.equal(h.layer.tryOut('box'), false, 'not again while it plays');
  let turn = 0, chest = 0;
  for (let i = 0; i < 60 * (TRIAL_SECONDS + 1); i++) { h.frame(); turn = Math.max(turn, Math.abs(h.layer.trialTurn)); chest = Math.max(chest, h.vector('Chest').z); }
  assert.ok(turn > 0.15 && chest > 0.02);
  assert.equal(h.layer.trialTurn, 0); assert.equal(h.layer.tryOut('box'), true, 'and again');
});

// ---- where ------------------------------------------------------------------------------------------------------------------------------

test('the field: strictly nothing at the hips and below, whatever a part says; hair that physics carries has no lag of its own', () => {
  const model = boxed('mmd'), { source, parts } = model.context;
  const hipped = { ...source, bone: (slot: string) => slot === 'lowerBody' ? 0 : source.bone(slot as never), bones: [{ ...source.bones[0], rest: [0, 9.5, 0] as const }, source.bones[1]] } as typeof source;
  const field = boxField(hipped, parts, source.meshes.map(() => null))!, rest = source.meshes[0].rest;
  let moved = 0;
  for (let v = 0; v < rest.length / 3; v++) { const a = field.attribute[0]![v * 4]; if (rest[v * 3 + 1] <= 9.5) assert.equal(a, 0, `y ${rest[v * 3 + 1]}`); else if (a > 0) moved++; }
  assert.ok(moved > 100);
  const hang = source.meshes.map(m => new Float32Array(m.rest.length / 3).fill(1)), head = { ...parts.head, part: { ...parts.head.part!, hang } } as never;
  const free = boxField(source, { ...parts, head }, source.meshes.map(() => null))!, tied = boxField(source, { ...parts, head }, source.meshes.map(m => new Float32Array(m.rest.length / 3).fill(1)))!;
  const mean = (f: typeof free) => { let s = 0; for (let i = 1; i < f.attribute[0]!.length; i += 4) s += f.attribute[0]![i]; return s; };
  assert.ok(mean(free) > mean(tied) + 50, 'the ends of free hair lag');
  for (let i = 0; i < tied.attribute[0]!.length; i += 4) assert.ok(Math.abs(tied.attribute[0]![i] - free.attribute[0]![i]) < 1e-9, 'physics hair goes with the box as a whole all the same');
});

// ---- the jelly's layer 2 ----------------------------------------------------------------------------------------------------------------

for (const fps of [60, 30]) test(`${fps} fps: while the box is on the jelly's layer 2 leaves head and neck (eased), keeps the rest; without it every number is as before`, async () => {
  const fixture = await loadPublicGeneForTargets();
  try {
    const mesh: SkinnedMesh = fixture.mesh, tuning = { ...defaultJellyTuning().follow, enabled: true };
    const bone = (name: string) => mesh.skeleton.bones.find(b => b.name === name)!;
    const head = bone('頭'), chest = bone('上半身2');
    const go = (box: (t: number) => boolean) => {
      const follow = new FollowThrough(mesh); follow.configure(tuning);
      const out: { head: number; chest: number; q: number[] }[] = [];
      let last = 0, step = 0;
      for (let i = 0; i < 4 * fps; i++) {
        const t = i / fps;
        head.rotation.set(0, 0.5 * Math.sin(t * 5), 0); chest.rotation.set(0, 0.2 * Math.sin(t * 4), 0);
        const before = [head.quaternion.clone(), chest.quaternion.clone()];
        follow.yieldTo(box(t) ? new Set(['head', 'neck'] as const) : null);
        follow.apply(1 / fps);
        const shown = head.quaternion.angleTo(before[0]);
        step = Math.max(step, Math.abs(shown - last)); last = shown;
        out.push({ head: shown, chest: chest.quaternion.angleTo(before[1]), q: head.quaternion.toArray() });
        follow.remove();
      }
      return { out, step };
    };
    const plain = go(() => false), never = go(() => false), yielded = go(t => t > 2), most = (r: typeof plain, key: 'head' | 'chest', from: number) => Math.max(...r.out.slice(from * fps).map(e => e[key]));
    assert.deepEqual(plain.out, never.out);
    assert.ok(most(plain, 'head', 3) > 0.01 && most(plain, 'chest', 3) > 0.002, 'layer 2 moves both');
    assert.deepEqual(yielded.out.slice(0, 2 * fps), plain.out.slice(0, 2 * fps), 'before: bit for bit');
    assert.ok(most(yielded, 'head', 3) < 1e-7, 'the head is the box\'s');
    assert.ok(Math.abs(most(yielded, 'chest', 3) - most(plain, 'chest', 3)) < 1e-9, 'the rest goes on');
    assert.ok(yielded.step < 1.35 * plain.step + 1e-4, `eased out: ${yielded.step} / ${plain.step}`);
  } finally { fixture.close(); }
});

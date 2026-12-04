/**
 * The soft layer's tool "puff" (src/stage/deform/puff/, docs/claude/2026-12-01-deform-puff.md), on a synthetic MMD-like and VRM-like head
 * (tests/helpers/deform-model.ts): the cheeks swell from inside under the layer's small limit, left and right on their own, smoothly to 0
 * (so the eyes, the nose bridge and the mouth's midline stay), only what her face is already doing drives it (the cheek-puff action, a pout, a
 * chew), a model with its own cheekPuff shape is left alone for the action and the pout, the mouth speaking comes first, off is off, a hard
 * cut clears to zero, and the painted copies of her face carry it.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix3, ShaderLib, Vector3 } from 'three';
import { DEFORM_TOOL_COPY } from '../shared/stage/deform-tool-copy';
import { ACTED_LIMIT, ALWAYS_LIMIT, DEFORM_CAP, DEFORM_BOUNDS, DEFORM_TOOLS, PUFF_AMOUNT, defaultDeformKnobs, defaultDeformTuning as defaultDeformKnobsTuning, knobsOff, type DeformKnobs } from '../shared/stage/deform-tuning';
import { defaultDeformSettings, deformOff, normalizeDeformSettings, resolveDeform } from '../shared/stage/deform-settings';
import { deformKey, injectDeform } from '../src/stage/deform/deform-shader';
import { SoftLayer, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import { CHEW_PUFF_SHARE, NO_PUFF, POUT_PUFF_SHARE, puffTargets, type PuffInput } from '../src/stage/deform/puff/puff-drive';
import { puffField, quintic } from '../src/stage/deform/puff/puff-field';
import { PuffTool, hasOwnCheekPuff } from '../src/stage/deform/puff/puff-tool';
import type { PartMesh, PartSource } from '../src/stage/deform/parts/types';
import { HEAD_WIDTH, deformModel, type DeformModel } from './helpers/deform-model';

const input = (over: Partial<PuffInput> = {}): PuffInput => ({ ...NO_PUFF, ...over });
const knobs = (change: (k: DeformKnobs) => void = () => {}): DeformKnobs => { const k = defaultDeformKnobs(); k.enabled = true; k.grab.enabled = false; k.puff.enabled = true; change(k); return k; };
const ATTRIBUTE = 'shDeformPuff';
const LIMIT = ACTED_LIMIT * HEAD_WIDTH;

/** A layer with only the puff on, stepped frame by frame; `moved()` is what the shader does to a mesh's vertices (world) by its formula, the 'always' limit included. */
function harness(format: 'mmd' | 'vrm', fps: number, k: DeformKnobs | null = knobs(), model: DeformModel = deformModel(format)) {
  const layer = new SoftLayer(model.context);
  layer.configure(k);
  const frame = (puff: PuffInput | null, over: Partial<SoftLayerFrame> = {}, dt = 1 / fps) => { model.root.updateMatrixWorld(true); layer.update({ dt, view: model.view, pinch: null, puff, ...over }); };
  const tool = layer.tools.find(t => t.name === 'puff') as PuffTool;
  const moved = (m = model.meshes.length - 1): Vector3[] => {
    const values = model.meshes[m].geometry.getAttribute(ATTRIBUTE), side = tool.uniforms.shDeformPuffSide.value, mat = tool.uniforms.shDeformPuffMat.value as Matrix3, out: Vector3[] = [];
    for (let v = 0; v < model.meshes[m].geometry.getAttribute('position').count; v++) {
      const d = new Vector3();
      if (values) {
        const amount = side.y + (side.x - side.y) * values.getW(v);
        d.set(values.getX(v), values.getY(v), values.getZ(v)).applyMatrix3(mat).multiplyScalar(amount);
        const own = d.length();
        if (own > 0) d.multiplyScalar(LIMIT * Math.tanh(own / LIMIT) / own);
      }
      out.push(d);
    }
    return out;
  };
  const largest = () => Math.max(...moved().map(d => d.length()));
  const run = (puff: PuffInput | null, seconds: number) => { for (let i = 0; i < Math.round(seconds * fps); i++) frame(puff); };
  return { model, layer, frame, moved, largest, run, tool };
}
const list = (m: unknown) => Array.isArray(m) ? m : [m];
const hooked = (model: DeformModel) => model.meshes.flatMap(mesh => list(mesh.material)).map(m => Object.hasOwn(m as object, 'onBeforeCompile'));
const withData = (model: DeformModel) => model.meshes.map(mesh => !!mesh.geometry.getAttribute(ATTRIBUTE));

test('what asks for a puff: the action, a pout by its own share, a chew taking turns; a model\'s own shape keeps the first two; speech comes first; nonsense is nothing', () => {
  assert.deepEqual(puffTargets(null, false), { left: 0, right: 0 });
  assert.deepEqual(puffTargets(NO_PUFF, false), { left: 0, right: 0 });
  assert.deepEqual(puffTargets(input({ action: 0.8 }), false), { left: 0.8, right: 0.8 });
  const pout = puffTargets(input({ pout: 1 }), false);
  assert.ok(Math.abs(pout.left - POUT_PUFF_SHARE) < 1e-12 && pout.left === pout.right, 'a pout is the share the showcase gives a cheekPuff shape');
  assert.equal(puffTargets(input({ action: 0.5, pout: 1 }), false).left, POUT_PUFF_SHARE, 'the larger of the two, never the sum');
  assert.deepEqual(puffTargets(input({ action: 1 }), true), { left: 0, right: 0 }, 'her own shape plays the action');
  assert.deepEqual(puffTargets(input({ action: 1, pout: 1 }), true), { left: POUT_PUFF_SHARE, right: POUT_PUFF_SHARE }, 'a pout\'s cheek is the soft layer\'s on every model (2026-12-01): her own shape only moves the mouth');
  // The chew: left's turn at 0.5, right's at 1.5, nothing at the end of a chew, both only as big as this chew is.
  const chew = (phase: number, amount = 1, own = false) => puffTargets(input({ chew: { amount, phase } }), own);
  assert.ok(chew(0.5).left > 0.45 * 2 * CHEW_PUFF_SHARE * 0.99 && chew(0.5).right < 1e-9, 'left');
  assert.ok(chew(1.5).right > 0.99 * CHEW_PUFF_SHARE && chew(1.5).left < 1e-9, 'then right');
  assert.ok(chew(2.5).left > 0.99 * CHEW_PUFF_SHARE && chew(3.5).right > 0.99 * CHEW_PUFF_SHARE, 'and again');
  for (const phase of [0, 1, 2, 7]) assert.deepEqual(chew(phase), { left: 0, right: 0 }, `the end of a chew (${phase}) is flat`);
  assert.equal(chew(0.5, 0.4).left, 0.4 * chew(0.5).left, 'a smaller chew is smaller');
  assert.ok(chew(0.5, 1, true).left > 0, 'a model with its own shape still chews with the soft layer');
  assert.equal(puffTargets(input({ action: 1, chew: { amount: 1, phase: 0.5 } }), false).left, 1, 'never past a full puff');
  assert.deepEqual(puffTargets(input({ action: 1, free: 0 }), false), { left: 0, right: 0 });
  assert.deepEqual(puffTargets(input({ action: 1, free: 0.25 }), false), { left: 0.25, right: 0.25 });
  assert.deepEqual(puffTargets(input({ action: NaN, pout: NaN, free: NaN }), false), { left: 0, right: 0 });
  assert.deepEqual(puffTargets(input({ action: 5, pout: -3 }), false), { left: 1, right: 1 }, 'clamped');
  assert.deepEqual(puffTargets(input({ chew: { amount: 1, phase: NaN } }), false), { left: 0, right: 0 });
  // The chewing is smooth: no step between neighbouring phases.
  let last = chew(0), step = 0;
  for (let p = 0.001; p < 8; p += 0.001) { const now = chew(p); step = Math.max(step, Math.abs(now.left - last.left), Math.abs(now.right - last.right)); last = now; }
  assert.ok(step < 0.01, `largest step ${step}`);
});

test('where it swells: the cheek weights through a quintic, outward, each cheek its own; nothing off the cheeks, nothing physics owns', () => {
  const quintics = [1e-3, 0.1, 0.5, 0.9];
  assert.equal(quintic(0), 0); assert.equal(quintic(1), 1); assert.ok(quintic(quintics[0]) < 1e-8, 'flat at 0: value, slope and curvature are all gone');
  assert.ok(quintics.every((x, i) => i === 0 || quintic(x) > quintic(quintics[i - 1])));
  const model = deformModel('mmd'), head = model.context.parts.head.part!, cheeks = model.context.parts.cheeks.part!;
  const field = puffField(model.context.source, cheeks, head.frame, model.context.source.meshes.map(() => null), head.frame.size);
  const values = field.attribute[0]!, reach = field.reach[0]!, mesh = model.context.source.meshes[0];
  let cheekVertices = 0, left = 0, right = 0;
  for (let v = 0; v < reach.length; v++) {
    const [x, y, z, share] = [values[v * 4], values[v * 4 + 1], values[v * 4 + 2], values[v * 4 + 3]], weight = reach[v];
    if (!(weight > 0)) { assert.deepEqual([x, y, z], [0, 0, 0], `vertex ${v}: no way where there is no weight`); continue; }
    cheekVertices++;
    assert.ok(weight <= 1 + 1e-6);
    assert.ok(Math.abs(Math.hypot(x, y, z) - weight) < 1e-5, 'the way is a unit vector times the weight');
    const side = mesh.rest[v * 3] > 0 ? 1 : -1;
    assert.ok(x * side > 0 && z >= 0, `vertex ${v}: out to the side, never back`);
    assert.ok(Math.abs(y) < Math.abs(x) + Math.abs(z), 'not up or down');
    assert.ok(side > 0 ? share === 1 : share === 0, 'a cheek belongs to its side');
    left += side > 0 ? 1 : 0; right += side > 0 ? 0 : 1;
  }
  assert.ok(cheekVertices > 20 && left === right, `${cheekVertices} vertices, ${left} / ${right}`);
  // Never at the eye, the nose bridge, the mouth's midline: where the cheek weights say 0 it stays 0 (the finder's own rule), and where it is
  // weaker than the cheek it is weaker still (the quintic is below the weight itself).
  cheeks.forEach(cheek => cheek.weights[0]!.forEach((w, v) => { if (w > 0 && w < 1) assert.ok(reach[v] <= w + 1e-6, `vertex ${v}`); }));
  // What a physics part owns stays where it is (half owned: none).
  const owned = model.context.source.meshes.map(m => Float32Array.from({ length: m.rest.length / 3 }, (_, v) => v % 3 === 0 ? 0.6 : 0));
  const kept = puffField(model.context.source, cheeks, head.frame, owned, head.frame.size).reach[0]!;
  for (let v = 0; v < kept.length; v++) if (v % 3 === 0) assert.equal(kept[v], 0);
  assert.ok(kept.some(w => w > 0));
});

for (const format of ['mmd', 'vrm'] as const) for (const fps of [60, 30]) {
  test(`${format}, ${fps} fps: a full puff swells the cheeks under the small limit, only there, smoothly; let go it settles and she is exactly as before`, () => {
    const h = harness(format, fps), amount = PUFF_AMOUNT * HEAD_WIDTH, keys = h.model.meshes.flatMap(mesh => list(mesh.material)).map(m => (m as { customProgramCacheKey(): string }).customProgramCacheKey());
    for (let i = 0; i < fps; i++) h.frame(null);
    assert.ok(!hooked(h.model).some(Boolean) && !withData(h.model).some(Boolean) && h.layer.idle === false && h.layer.state().showing === false, 'on but nothing asked: nothing is touched');
    let last = 0, step = 0, widest = 0;
    for (let i = 1; i <= 1.2 * fps; i++) {
      h.frame(input({ action: 1 }));
      const now = h.largest();
      assert.ok(now <= LIMIT * (1 + 1e-9), `${i}: ${now} > ${LIMIT}`);
      step = Math.max(step, Math.abs(now - last)); last = now; widest = Math.max(widest, now);
      if (i === Math.round(0.8 * fps)) {
        const face = h.model.context.source.meshes.at(-1)!;
        h.moved().forEach((d, v) => {
          const x = Math.abs(face.rest[v * 3]) * (format === 'vrm' ? 12.5 : 1);
          if (x < 0.14 || v >= 17 * 17) assert.equal(d.length(), 0, `vertex ${v} (x ${x.toFixed(2)}): not a cheek, or hair`);
        });
        const out = h.moved().filter(d => d.length() > 0.5 * widest);
        assert.ok(out.length > 4 && out.every(d => d.z >= -1e-9) && out.some(d => d.z > 0), 'sideways or forward, never back');
        assert.deepEqual(withData(h.model), format === 'mmd' ? [true] : [false, true], 'only the mesh with a cheek');
        assert.deepEqual(hooked(h.model), format === 'mmd' ? [true, false] : [false, true, true], 'only the materials that draw it, the outline too');
      }
    }
    assert.ok(widest > 0.55 * amount && widest < 1.001 * amount, `full: ${(widest / HEAD_WIDTH).toFixed(4)} of her head's width`);
    // A step in what is asked is the harshest input (her action's own envelope is smooth): a critically damped 6.5 Hz cheek covers a share of it a frame.
    assert.ok(step < (fps === 60 ? 0.25 : 0.45) * amount, `largest step ${(step / amount).toFixed(3)} of a full puff in one frame`);
    for (let i = 0; i < 3 * fps; i++) h.frame(NO_PUFF);
    assert.equal(h.largest(), 0);
    assert.ok(!hooked(h.model).some(Boolean) && !withData(h.model).some(Boolean), 'settled: the materials and the geometry are as before');
    assert.deepEqual(h.model.meshes.flatMap(mesh => list(mesh.material)).map(m => (m as { customProgramCacheKey(): string }).customProgramCacheKey()), keys);
  });
}

test('the same swelling at 30, 60 and 144 frames a second, and the two formats move the same amount in the world', () => {
  const at = (format: 'mmd' | 'vrm', fps: number) => { const h = harness(format, fps); h.run(input({ action: 1 }), 0.4); h.run(input({ action: 0.3 }), 0.4); return h.moved().slice(0, 17 * 17); };
  const base = at('mmd', 144);
  for (const fps of [60, 30]) at('mmd', fps).forEach((d, v) => assert.ok(d.distanceTo(base[v]) < 2e-3 * LIMIT, `${fps} fps, vertex ${v}`));
  at('vrm', 60).forEach((d, v) => assert.ok(d.distanceTo(at('mmd', 60)[v]) < 1e-5 || v > 0 && d.distanceTo(base[v]) < 3e-3 * LIMIT, `vertex ${v}: ${d.toArray()}`));
});

test('left and right on their own: a chew takes turns, neither side moves in a jump, and an action swells both together', () => {
  const h = harness('mmd', 60), face = h.model.context.source.meshes[0];
  const sides = () => { const d = h.moved(); let l = 0, r = 0; d.forEach((m, v) => { if (face.rest[v * 3] > 0) l = Math.max(l, m.length()); else r = Math.max(r, m.length()); }); return { l, r }; };
  let phase = 0, big = 0, last = { l: 0, r: 0 }, step = 0, left = 0, right = 0;
  for (let i = 0; i < 60 * 4; i++) {
    phase += 2.6 / 60;
    h.frame(input({ chew: { amount: 1, phase } }));
    const now = sides();
    step = Math.max(step, Math.abs(now.l - last.l), Math.abs(now.r - last.r)); last = now; big = Math.max(big, now.l, now.r);
    if (now.l > 3 * now.r && now.l > 0.2 * big) left++;
    if (now.r > 3 * now.l && now.r > 0.2 * big) right++;
  }
  assert.ok(left > 15 && right > 15, `left's turns ${left} frames, right's ${right}`);
  assert.ok(big > 0.2 * PUFF_AMOUNT * HEAD_WIDTH && big < PUFF_AMOUNT * HEAD_WIDTH, 'a chew is a part of a full puff');
  assert.ok(step < 0.25 * big, `largest step ${(step / big).toFixed(3)} of the chew`);
  h.run(NO_PUFF, 1);
  h.run(input({ action: 1 }), 1);
  const both = sides();
  assert.ok(Math.abs(both.l - both.r) < 1e-9 && both.l > 0.5 * PUFF_AMOUNT * HEAD_WIDTH, 'the action swells both the same');
});

test('a pout swells the cheeks by its own strength: half a pout is half of what a full one gives', () => {
  const full = harness('mmd', 60), half = harness('mmd', 60);
  full.run(input({ pout: 1 }), 1.5); half.run(input({ pout: 0.5 }), 1.5);
  const a = full.largest(), b = half.largest();
  assert.ok(a > 0 && b > 0.35 * a && b < 0.65 * a, `${a} / ${b}`);
  assert.ok(Math.abs(a - POUT_PUFF_SHARE * PUFF_AMOUNT * HEAD_WIDTH * 1) < 0.2 * a, 'a pout is the showcase\'s share of a full puff');
});

test('a model with its own cheekPuff shape: the action and the pout are its own, only the chewing is the soft layer\'s', () => {
  const plain = deformModel('mmd'), shaped = deformModel('mmd');
  const withShape = (model: DeformModel, name: string, value: number): PartSource => {
    const meshes = model.context.source.meshes.map((m, i): PartMesh => ({ ...m, morphNames: [name], morph: n => n === name ? new Float32Array(m.rest.length).fill(value) : null, mesh: model.meshes[i] }));
    return { ...model.context.source, meshes };
  };
  for (const name of ['cheekPuff', 'ぷくー', 'cheek_puff', '頬膨らみ']) assert.equal(hasOwnCheekPuff(withShape(shaped, name, 0.01)), true, name);
  assert.equal(hasOwnCheekPuff(withShape(shaped, 'cheekPuff', 0)), false, 'a shape that moves nothing is not a shape');
  assert.equal(hasOwnCheekPuff(withShape(shaped, 'mouthPucker', 0.01)), false);
  assert.equal(hasOwnCheekPuff(plain.context.source), false);
  const own = harness('mmd', 60, knobs(), Object.assign(shaped, { context: { ...shaped.context, source: withShape(shaped, 'cheekPuff', 0.01) } }));
  assert.equal(own.tool.ownShape, true); assert.equal(harness('mmd', 60, knobs(), plain).tool.ownShape, false);
  own.run(input({ action: 1 }), 1.5);
  assert.equal(own.largest(), 0, 'the action is the shape that plays it, not stacked');
  assert.equal(own.layer.state().showing, false);
  own.run(input({ pout: 1 }), 1.5);
  assert.ok(own.largest() > 0, 'a pout\'s cheek is the soft layer\'s on every model (2026-12-01): that shape only pulls the mouth');
  own.run(input({ chew: { amount: 1, phase: 0.5 } }), 0.6);
  assert.ok(own.largest() > 0, 'but the chewing is ours');
});

test('speech comes first: the mouth being used takes the swelling away at the speed of the face\'s own ease, and it comes back with the pause', () => {
  const h = harness('mmd', 60);
  h.run(input({ action: 1 }), 1.2);
  const full = h.largest();
  assert.ok(full > 0);
  let last = full, step = 0;
  for (let i = 0; i < 90; i++) { h.frame(input({ action: 1, free: Math.max(0, 1 - i / 12) })); const now = h.largest(); step = Math.max(step, Math.abs(now - last)); last = now; }
  assert.equal(h.largest(), 0);
  assert.ok(step < 0.3 * full, `largest step ${(step / full).toFixed(3)}`);
  h.run(input({ action: 1 }), 1.2);
  assert.ok(Math.abs(h.largest() - full) < 0.01 * full, 'back to the same');
});

test('off is off: the defaults, the switch alone, or the tool alone put nothing on her, however much her face asks', () => {
  assert.equal(defaultDeformKnobs().puff.enabled, false); assert.equal(defaultDeformSettings().tools.puff.enabled, false);
  assert.equal(deformOff(defaultDeformSettings()), true);
  assert.equal(deformOff({ ...defaultDeformSettings(), enabled: true, tools: { ...defaultDeformSettings().tools, grab: { ...defaultDeformSettings().tools.grab, enabled: false } } }), true, 'the layer on with the pinch off and the puff off: off');
  assert.equal(deformOff({ ...defaultDeformSettings(), enabled: true, tools: { ...defaultDeformSettings().tools, grab: { ...defaultDeformSettings().tools.grab, enabled: false }, puff: { enabled: true, amount: 0.02 } } }), false);
  for (const k of [null, defaultDeformKnobs(), knobs(t => { t.puff.enabled = false; t.grab.enabled = false; }), knobs(t => { t.enabled = false; })]) {
    const h = harness('mmd', 60, k), before = Object.keys(h.model.meshes[0].geometry.attributes).sort();
    h.run(input({ action: 1, pout: 1, chew: { amount: 1, phase: 0.5 } }), 1);
    assert.ok(!hooked(h.model).some(Boolean)); assert.deepEqual(Object.keys(h.model.meshes[0].geometry.attributes).sort(), before);
    assert.equal(h.layer.state().showing, false); assert.equal(h.tool.state().left, 0);
  }
  // The pinch alone (puff off, her face puffing): the pinch's own tool is all that shows.
  const pinchOnly = harness('mmd', 60, knobs(t => { t.grab.enabled = true; t.puff.enabled = false; }));
  pinchOnly.run(input({ action: 1 }), 1);
  assert.equal(pinchOnly.layer.state().showing, false);
  assert.equal(knobsOff(knobs()), false); assert.equal(knobsOff(knobs(t => { t.puff.enabled = false; })), true);
});

test('a hard cut clears to zero and gives no impulse: the guard\'s reset, a teleport, hidden, a pause; the switch fades', () => {
  const cuts: [string, (h: ReturnType<typeof harness>) => void, boolean][] = [
    ['the guard reset', h => h.frame(input({ action: 1 }), { resetSerial: 1 }), false],
    ['a teleport', h => { h.model.head.position.x += 30; h.frame(input({ action: 1 })); }, false],
    ['hidden', h => h.layer.hide(), false],
    ['a pause', h => h.frame(input({ action: 1 }), {}, 1.5), true],
  ];
  for (const [name, cut, goesOn] of cuts) {
    const h = harness('mmd', 60);
    for (let i = 0; i < 90; i++) h.frame(input({ action: 1 }), { resetSerial: 0 });
    const held = h.largest();
    assert.ok(held > 0.5 * PUFF_AMOUNT * HEAD_WIDTH);
    cut(h);
    if (name === 'hidden') assert.equal(h.largest(), 0, `${name}: zero at once`);
    let first = -1;
    for (let i = 0; i < 40; i++) { h.frame(input({ action: 1 }), { resetSerial: name === 'the guard reset' ? 1 : 0 }); if (first < 0) first = h.largest(); }
    assert.ok(goesOn ? first > 0.9 * held : first < 0.5 * held,`${name}: after the cut it is a new start (a pause goes on), not the old swelling (${(first / held).toFixed(2)})`);
    h.run(input({ action: 1 }), 1.5);
    assert.ok(h.largest() > 0.9 * held, `${name}: and it swells again`);
  }
  const h = harness('vrm', 60);
  h.run(input({ action: 1 }), 1.5);
  const held = h.largest();
  h.layer.configure(null);
  let last = held, step = 0;
  for (let i = 0; i < 25; i++) { h.frame(input({ action: 1 })); const now = h.largest(); step = Math.max(step, last - now); last = now; }
  assert.equal(last, 0); assert.ok(step < 0.25 * held, `largest step ${(step / held).toFixed(3)}`);
  assert.ok(!hooked(h.model).some(Boolean) && !withData(h.model).some(Boolean) && h.layer.idle);
  const d = harness('mmd', 60);
  d.run(input({ action: 1 }), 0.5); d.layer.dispose();
  assert.ok(!hooked(d.model).some(Boolean) && !withData(d.model).some(Boolean));
});

test('she does it by herself (「试一下」): it swells and settles, only while the tool is on, and bounded', () => {
  const off = harness('mmd', 60, knobs(t => { t.puff.enabled = false; t.grab.enabled = true; }));
  assert.equal(off.layer.tryOut('puff'), false);
  const h = harness('mmd', 60);
  assert.equal(h.layer.tryOut('puff', 1), true); assert.equal(h.layer.tryOut('puff', 1), false, 'not twice at once');
  let widest = 0;
  for (let i = 0; i < 60 * 1.5; i++) { h.frame(null); widest = Math.max(widest, h.largest()); }
  assert.ok(widest > 0.5 * PUFF_AMOUNT * HEAD_WIDTH && widest <= LIMIT);
  h.run(null, 3);
  assert.equal(h.largest(), 0); assert.equal(h.layer.state().showing, false);
  assert.equal(h.layer.tryOut('puff'), true, 'again');
});

test('the blush and the tears (copies of her face) carry the same swelling: the shader reads the skin\'s place before it, and the key names the tool', () => {
  const h = harness('vrm', 60), mesh = h.model.meshes.at(-1)!, originals = list(mesh.material), copy = (originals[0] as { clone(): typeof originals[0] }).clone() as typeof originals[0] & { onBeforeCompile: (s: unknown, r: unknown) => void; customProgramCacheKey: () => string };
  h.run(input({ action: 1 }), 1);
  const prior = (originals[0] as { onBeforeCompile: (s: unknown, r: unknown) => void }).onBeforeCompile;
  copy.onBeforeCompile = (shader: unknown, renderer: unknown) => { prior.call(copy, shader, renderer); };
  copy.customProgramCacheKey = () => 'blush';
  mesh.material = [copy, ...originals.slice(1)] as never;
  h.frame(input({ action: 1 }));
  const shader = { vertexShader: ShaderLib.phong.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlushUv = (blushMatrix * vec4(transformed, 1.0)).xyz;'), fragmentShader: '', uniforms: {} } as unknown as Parameters<typeof copy.onBeforeCompile>[0];
  copy.onBeforeCompile(shader as never, null as never);
  const text = (shader as unknown as { vertexShader: string }).vertexShader;
  assert.ok(text.includes('shDeformBase') && text.includes('attribute vec4 shDeformPuff;') && text.includes('shDeformPuffMat * shDeformPuff.xyz'), 'the copy has the move');
  assert.ok(text.includes('vBlushUv = (blushMatrix * vec4(shDeformBase, 1.0)).xyz'), 'and a painted layer reads the skin\'s place, so it goes with the skin');
  assert.equal((shader as unknown as { uniforms: Record<string, unknown> }).uniforms.shDeformPuffSide, h.tool.uniforms.shDeformPuffSide, 'the same numbers as the skin beside it');
  assert.equal(copy.customProgramCacheKey(), `blush${deformKey(h.layer.tools)}`);
  assert.match(deformKey(h.layer.tools), /grab\+puff(?:\+|$)/);
  assert.ok(injectDeform(ShaderLib.phong.vertexShader, [h.tool])!.includes('float shDeformOwn'), 'under its own limit (tier acted)');
  h.run(NO_PUFF, 4);
  assert.equal(h.layer.state().showing, false);
});

test('the layer reads: no bone, no morph weight, no position changes while she swells', () => {
  const h = harness('vrm', 60);
  const snapshot = () => JSON.stringify(h.model.meshes.map(m => [Array.from(m.geometry.getAttribute('position').array).slice(0, 60), m.skeleton.bones.map(b => [b.position.toArray(), b.quaternion.toArray(), b.scale.toArray()]), m.morphTargetInfluences ?? null]));
  const before = snapshot();
  h.run(input({ action: 1, chew: { amount: 1, phase: 0.5 } }), 1.5); h.run(NO_PUFF, 3);
  assert.equal(snapshot(), before);
});

test('three limits: what she does on purpose has its own (6% of her head), above the small one and under the total; what shows at full is about 4%', () => {
  assert.ok(ALWAYS_LIMIT < ACTED_LIMIT && ACTED_LIMIT < DEFORM_CAP.knee);
  const h = harness('mmd', 60);
  assert.ok(Math.abs((h.layer.uniforms.shDeformActed.value as number) - ACTED_LIMIT * HEAD_WIDTH) < 1e-9 || h.layer.state().showing === false);
  h.run(input({ action: 1 }), 1.5);
  assert.ok(Math.abs((h.layer.uniforms.shDeformActed.value as number) - ACTED_LIMIT * HEAD_WIDTH) < 1e-9, 'the uniform is the head\'s 6%');
  const full = h.largest() / HEAD_WIDTH;
  assert.ok(full > 0.034 && full < 0.045, `a full puff shows ${(full * 100).toFixed(2)}% of her head's width`);
  const text = injectDeform(ShaderLib.phong.vertexShader, [h.tool])!;
  assert.ok(text.includes('uniform float shDeformActed;') && text.includes('shDeformActed * tanh(') && !text.includes('shDeformCap.z * tanh('), 'its own limit, not the small one');
  assert.ok(text.includes('shDeformBack += length(shDeformMove)'), 'and what she swells is counted a little behind the side hair');
});

test('every tool of the layer has its name and its one-line note, both languages, for the settings page', () => {
  assert.deepEqual(Object.keys(DEFORM_TOOL_COPY).sort(), [...DEFORM_TOOLS].sort());
  for (const tool of DEFORM_TOOLS) {
    const copy = DEFORM_TOOL_COPY[tool];
    for (const text of [copy.name.zh, copy.name.en, copy.note.zh, copy.note.en]) assert.ok(text.trim().length > 0, tool);
    assert.match(copy.name.zh, /[一-鿿]/); assert.doesNotMatch(copy.name.en, /[一-鿿]/); assert.doesNotMatch(copy.note.en, /[一-鿿]/);
  }
});

test('the settings: off until turned on, the amount held to its bounds and eased by the layer\'s softness, a model\'s knob on top', () => {
  const b = DEFORM_BOUNDS.puff;
  const on = normalizeDeformSettings({ enabled: true, tools: { puff: { enabled: true, amount: 9 } } });
  assert.deepEqual(on.tools.puff, { enabled: true, amount: b.amount[1] });
  assert.equal(normalizeDeformSettings({ tools: { puff: { amount: -1 } } }).tools.puff.amount, b.amount[0]);
  assert.equal(normalizeDeformSettings({ tools: { puff: { enabled: 'yes', amount: 'a lot' } } }).tools.puff.enabled, false, 'only a real true');
  assert.deepEqual(normalizeDeformSettings({ tools: { grab: { feel: 'soft' } } }, on).tools.puff, on.tools.puff, 'another tool\'s change keeps it');
  const knobsOf = (softness: number, scale = 1) => resolveDeform({ ...on, softness }, { ...defaultDeformKnobsTuning(), puff: { amountScale: scale } }).puff;
  assert.equal(resolveDeform(on).puff.enabled, true); assert.equal(resolveDeform(defaultDeformSettings()).puff.enabled, false);
  assert.ok(knobsOf(0).amount < knobsOf(0.5).amount && knobsOf(0.5).amount <= knobsOf(1).amount);
  assert.equal(knobsOf(1, 99).amount, b.amount[1], 'never past the bound, whatever the knobs say');
  assert.ok(b.amount[1] <= ACTED_LIMIT + 1e-12, 'the bound is the layer\'s small limit');
  assert.equal(resolveDeform({ ...defaultDeformSettings(), enabled: true, tools: { ...defaultDeformSettings().tools, puff: { enabled: true, amount: PUFF_AMOUNT } } }).puff.amount, PUFF_AMOUNT);
});

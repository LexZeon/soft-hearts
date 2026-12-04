/**
 * The soft layer's life (src/stage/deform/soft-layer.ts) with the pinched cheek (grab/pinch-tool.ts), on a synthetic MMD-like and VRM-like
 * head (tests/helpers/deform-model.ts), at 30 and 60 frames a second:
 *  - off, or on and untouched: no material, no vertex data, nothing; after a pinch has rung out: exactly that again;
 *  - the held spot follows the hand, under the limit, only where the cheek's weights are; it never jumps from one frame to the next;
 *  - her head coming along takes the pull off her cheek; a turned head keeps the pull where the hand is;
 *  - a new press while the last one rings moves nothing at once; hidden, another reset, a teleport, a pause: zero, no impulse;
 *  - the switch fades; what the shader is given stays within the one cap.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type Material } from 'three';
import { DEFORM_CAP, FEELS, defaultDeformKnobs, type DeformKnobs } from '../shared/stage/deform-tuning';
import { SoftLayer, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import { HOLDS, PINCH_KIND, type PinchTool } from '../src/stage/deform/grab/pinch-tool';
import { PUFF_KIND } from '../src/stage/deform/puff/puff-tool';
import type { PinchSpot } from '../src/stage/deform/tool';
import { HEAD_WIDTH, deformModel, type DeformModel } from './helpers/deform-model';

/** The soft feel: the farthest usual pull and the springs that ring longest. */
const on = (changes: (t: DeformKnobs) => void = () => {}): DeformKnobs => { const t = defaultDeformKnobs(); Object.assign(t.grab, FEELS.soft); t.enabled = true; changes(t); return t; };
const ATTRIBUTE = 'shDeformGrab';
const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
const hooked = (model: DeformModel) => model.meshes.flatMap(mesh => list(mesh.material)).map(m => Object.hasOwn(m, 'onBeforeCompile'));
const withData = (model: DeformModel) => model.meshes.map(mesh => !!mesh.geometry.getAttribute(ATTRIBUTE));
const spotAt = (model: DeformModel, side: 1 | -1, width = 100): PinchSpot => { const { x, y } = model.onCanvas(model.cheek(side)); return { x, y, u: 0, v: 0, width }; };

/** A layer, stepped frame by frame; `moved(m)` is what the shader does to a mesh's vertices (world), by its formula. */
function harness(format: 'mmd' | 'vrm', fps: number, tuning: DeformKnobs | null = on()) {
  const model = deformModel(format), layer = new SoftLayer(model.context);
  layer.configure(tuning);
  const frame = (over: Partial<SoftLayerFrame> = {}, dt = 1 / fps) => { model.root.updateMatrixWorld(true); layer.update({ dt, view: model.view, pinch: null, ...over }); };
  for (let i = 0; i < fps; i++) frame();
  const tool = layer.tools[0] as PinchTool | undefined;
  const moved = (m = model.meshes.length - 1) => {
    const values = model.meshes[m].geometry.getAttribute(ATTRIBUTE), out: Vector3[] = [];
    for (let v = 0; v < model.meshes[m].geometry.getAttribute('position').count; v++) {
      const d = new Vector3();
      if (values) for (let s = 0; s < HOLDS; s++) d.addScaledVector(tool!.uniforms.shDeformGrabMove.value[s], values.getComponent(v, s));
      out.push(d);
    }
    return out;
  };
  const largest = () => Math.max(...moved().map(d => d.length()));
  return { model, layer, frame, moved, largest, tool: tool! };
}

test('off, and on but untouched: no material, no vertex data, no cost beyond looking at her head; a model without the parts stays as it is', () => {
  for (const tuning of [null, defaultDeformKnobs(), on(t => { t.grab.enabled = false; }), on()]) {
    const h = harness('mmd', 60, tuning), before = Object.keys(h.model.meshes[0].geometry.attributes).sort(), spot = spotAt(h.model, 1);
    for (let i = 0; i < 30; i++) h.frame({ pinch: { pinching: tuning !== null && tuning.enabled && tuning.grab.enabled ? false : true, x: 1, y: 0, spot } });
    assert.ok(!hooked(h.model).some(Boolean)); assert.deepEqual(Object.keys(h.model.meshes[0].geometry.attributes).sort(), before);
    assert.equal(h.layer.state().showing, false);
    assert.equal(h.layer.idle, !tuning?.enabled || !tuning.grab.enabled);
  }
  const model = deformModel(), none = { part: null, sure: 0, why: 'not sure' } as const;
  for (const parts of [{ ...model.context.parts, head: none }, { ...model.context.parts, cheeks: none }]) {
    const layer = new SoftLayer({ source: model.context.source, parts }, [PINCH_KIND, PUFF_KIND]);
    layer.configure(on());
    for (let i = 0; i < 30; i++) layer.update({ dt: 1 / 60, view: model.view, pinch: { pinching: true, x: 1, y: 0, spot: spotAt(model, 1) } });
    assert.equal(layer.supported, false); assert.deepEqual(layer.state().status.map(s => [s.tool, s.usable, s.reason]), [['grab', false, parts.head === none ? 'no-head' : 'no-cheeks'], ['puff', false, parts.head === none ? 'no-head' : 'no-cheeks']]);
    assert.ok(!hooked(model).some(Boolean));
  }
});

for (const format of ['mmd', 'vrm'] as const) for (const fps of [60, 30]) {
  test(`${format}, ${fps} fps: the cheek follows the hand under its limit, only there, never in a jump; let go it rings out and she is exactly as before`, () => {
    const h = harness(format, fps), spot = spotAt(h.model, 1), limit = FEELS.soft.amount * HEAD_WIDTH;
    const keys = h.model.meshes.flatMap(mesh => list(mesh.material)).map(m => m.customProgramCacheKey());
    let last = 0, widest = 0, step = 0;
    const seconds = { press: 0.1, drag: 0.4, hold: 0.8, end: 2.6 };
    for (let i = 1; i <= seconds.end * fps; i++) {
      const t = i / fps, held = t <= seconds.hold, reach = Math.min(1, Math.max(0, (t - seconds.press) / (seconds.drag - seconds.press)));
      h.frame({ pinch: held ? { pinching: true, x: 1.2 * reach, y: 0.3 * reach, spot } : { pinching: false, x: 0, y: 0 } });
      const now = h.largest();
      assert.ok(now <= limit * (1 + 1e-9), `${t.toFixed(2)} s: ${now} > ${limit}`);
      step = Math.max(step, Math.abs(now - last)); last = now; widest = Math.max(widest, now);
      if (Math.abs(t - seconds.drag) < 0.5 / fps) {
        const face = h.model.context.source.meshes.at(-1)!, all = h.moved();
        all.forEach((d, v) => {
          const x = face.rest[v * 3] * (format === 'vrm' ? 12.5 : 1);
          if (x < 0.14 || v >= 17 * 17) assert.equal(d.length(), 0, `vertex ${v} (x ${x.toFixed(2)}): not this cheek, or hair`);
        });
        const main = all.reduce((a, b) => a.length() > b.length() ? a : b);
        assert.ok(main.x > 0.8 * main.length(), 'pulled toward the hand: out to her left');
        assert.ok(main.y < 0, 'and down, as the hand');
        assert.deepEqual(withData(h.model), format === 'mmd' ? [true] : [false, true], 'only the mesh with a cheek');
        assert.deepEqual(hooked(h.model), format === 'mmd' ? [true, false] : [false, true, true], 'only the materials that draw it, the outline too');
      }
    }
    assert.ok(widest > 0.6 * limit, `pulled out fully: ${(widest / HEAD_WIDTH).toFixed(4)} of her head's width`);
    // At 13 Hz a full pull may cover most of it in a couple of frames, never all of it in one.
    assert.ok(step < (fps === 60 ? 0.35 : 0.62) * limit, `largest step ${(step / limit).toFixed(3)} of the limit in one frame`);
    assert.equal(h.largest(), 0);
    assert.ok(!hooked(h.model).some(Boolean) && !withData(h.model).some(Boolean), 'rung out: the materials and the geometry are as before');
    assert.deepEqual(h.model.meshes.flatMap(mesh => list(mesh.material)).map(m => m.customProgramCacheKey()), keys);
  });
}

test('the two formats move the same amount in the world', () => {
  const run = (format: 'mmd' | 'vrm') => {
    const h = harness(format, 60), spot = spotAt(h.model, -1);
    for (let i = 0; i < 60; i++) h.frame({ pinch: { pinching: true, x: -0.8, y: -0.4, spot } });
    return h.moved().slice(0, 17 * 17);
  };
  const a = run('mmd'), b = run('vrm');
  assert.ok(Math.max(...a.map(d => d.length())) > 0.15);
  a.forEach((d, v) => assert.ok(d.distanceTo(b[v]) < 1e-5, `vertex ${v}: ${d.toArray()} / ${b[v].toArray()}`));
});

test('her head coming along takes the pull off her cheek; with a turned head the spot still goes toward the hand', () => {
  const pull = (move: (model: DeformModel) => void) => {
    const h = harness('mmd', 60), spot = spotAt(h.model, 1);
    for (let i = 0; i < 10; i++) h.frame({ pinch: { pinching: true, x: 0, y: 0, spot } });
    for (let i = 0; i < 90; i++) { if (i === 5) move(h.model); h.frame({ pinch: { pinching: true, x: 0.25, y: 0, spot } }); }
    return h.moved().reduce((a, b) => a.length() > b.length() ? a : b);
  };
  const still = pull(() => {}), along = pull(model => { model.head.position.x += 0.12; }), turned = pull(model => { model.head.rotation.y = -0.35; });
  assert.ok(along.length() < 0.8 * still.length(), `${along.length().toFixed(3)} / ${still.length().toFixed(3)}`);
  assert.ok(turned.x > 0.5 * turned.length() && turned.length() > 0.05);
});

test('a new press while the last one still rings: nothing on her face jumps (the same cheek, the other one, and more presses than holds)', () => {
  const h = harness('mmd', 60);
  let before = h.moved(), step = 0, frame = 0;
  const drive = (spot: PinchSpot | null, x: number, frames: number) => {
    for (let i = 0; i < frames; i++) {
      h.frame({ pinch: spot ? { pinching: true, x: x * (i + 1) / frames, y: 0, spot } : { pinching: false, x: 0, y: 0 } });
      const now = h.moved();
      step = Math.max(step, ...now.map((d, v) => d.distanceTo(before[v]))); before = now; frame++;
      assert.ok(now.every(d => d.length() <= 2 * 0.135 * HEAD_WIDTH), 'two holds on one spot stay bounded');
    }
  };
  for (let k = 0; k < 8; k++) {
    const side = k % 3 === 1 ? -1 : 1, spot = { ...spotAt(h.model, side), y: spotAt(h.model, side).y + (k % 2) * 8 };
    // The press itself, in no time at all: nothing may be anywhere else because of it.
    h.frame({ pinch: { pinching: true, x: 0, y: 0, spot } }, 1e-7);
    const pressed = h.moved();
    assert.ok(pressed.every((d, v) => d.distanceTo(before[v]) < 1e-4), `press ${k}: a vertex jumped`);
    before = pressed;
    drive(spot, side * 0.8, 5); drive(null, 0, 3);
  }
  assert.ok(frame === 64 && step < 0.52 * 0.135 * HEAD_WIDTH, `no vertex moves faster than the hand itself: ${(step / (0.135 * HEAD_WIDTH)).toFixed(3)} of the limit`);
  drive(null, 0, 120);
  assert.equal(h.largest(), 0);
});

test('a hard cut clears to zero and gives no impulse: the guard\'s reset, a teleport, a pause, hidden', () => {
  const cuts: [string, (h: ReturnType<typeof harness>, spot: PinchSpot) => void, boolean][] = [
    ['the guard reset', (h, spot) => h.frame({ resetSerial: 1, pinch: { pinching: true, x: 0.8, y: 0, spot } }), false],
    ['a teleport', (h, spot) => { h.model.head.position.x += 30; h.frame({ pinch: { pinching: true, x: 0.8, y: 0, spot } }); }, false],
    ['hidden', h => h.layer.hide(), false],
    ['a pause', (h, spot) => h.frame({ pinch: { pinching: true, x: 0.8, y: 0, spot } }, 1.5), true],
  ];
  for (const [name, cut, goesOn] of cuts) {
    const h = harness('mmd', 60), spot = spotAt(h.model, 1);
    for (let i = 0; i < 40; i++) h.frame({ resetSerial: 0, pinch: { pinching: true, x: 0.8, y: 0, spot } });
    const held = h.largest();
    assert.ok(held > 0.1);
    cut(h, spot);
    if (!goesOn) assert.equal(h.largest(), 0, `${name}: zero at once`);
    let after = 0, first = 0;
    for (let i = 0; i < 30; i++) { h.frame({ resetSerial: name === 'the guard reset' ? 1 : 0, pinch: { pinching: true, x: 0.8, y: 0, spot } }); if (!i) first = h.largest(); after = Math.max(after, h.largest()); }
    if (goesOn) { assert.ok(after > 0.5 * held, 'a pause: still holding, it goes on'); continue; }
    assert.equal(after, 0, `${name}: what was held stays dropped (first frame ${first})`);
    h.frame({ pinch: { pinching: false, x: 0, y: 0 } });
    if (name === 'a teleport') continue;
    const again = spotAt(h.model, 1);
    for (let i = 0; i < 40; i++) h.frame({ resetSerial: name === 'the guard reset' ? 1 : 0, pinch: { pinching: true, x: 0.8, y: 0, spot: again } });
    assert.ok(h.largest() > 0.1, `${name}: the next press is a press again`);
  }
});

test('switched off while held: it fades within its time, no jump, then nothing is left; disposing clears at once', () => {
  const h = harness('vrm', 60), spot = spotAt(h.model, 1);
  for (let i = 0; i < 40; i++) h.frame({ pinch: { pinching: true, x: 0.8, y: 0, spot } });
  const held = h.largest();
  h.layer.configure(null);
  let last = held, step = 0;
  for (let i = 0; i < 25; i++) { h.frame({ pinch: { pinching: true, x: 0.8, y: 0, spot } }); const now = h.largest(); step = Math.max(step, last - now); last = now; }
  assert.equal(last, 0); assert.ok(step < 0.25 * held, `largest step ${(step / held).toFixed(3)}`);
  assert.ok(!hooked(h.model).some(Boolean) && !withData(h.model).some(Boolean) && h.layer.idle);
  // Another feel chosen while she is held: eased too.
  const c = harness('mmd', 60), at = spotAt(c.model, 1); let was = 0, jump = 0;
  for (let i = 0; i < 60; i++) c.frame({ pinch: { pinching: true, x: 0.8, y: 0, spot: at } });
  was = c.largest();
  for (const feel of [FEELS.real, FEELS.toon]) { c.layer.configure(on(t => { Object.assign(t.grab, feel); })); for (let i = 0; i < 60; i++) { c.frame({ pinch: { pinching: true, x: 0.8, y: 0, spot: at } }); const now = c.largest(); jump = Math.max(jump, Math.abs(now - was)); was = now; } }
  assert.ok(jump < 0.03 * HEAD_WIDTH, `largest step ${(jump / HEAD_WIDTH).toFixed(4)} of her head's width`);
  const d = harness('mmd', 60);
  for (let i = 0; i < 20; i++) d.frame({ pinch: { pinching: true, x: 0.8, y: 0, spot: spotAt(d.model, 1) } });
  d.layer.dispose();
  assert.ok(!hooked(d.model).some(Boolean) && !withData(d.model).some(Boolean));
});

test('a press off her cheeks, with no view, or with nonsense numbers takes hold of nothing; the one cap is her head\'s, in the world', () => {
  for (const format of ['mmd', 'vrm'] as const) {
    const h = harness(format, 60), good = spotAt(h.model, 1);
    const bad: Partial<SoftLayerFrame>[] = [
      { pinch: { pinching: true, x: 1, y: 0, spot: { ...good, x: 5, y: 5 } } }, { view: null, pinch: { pinching: true, x: 1, y: 0, spot: good } },
      { pinch: { pinching: true, x: 1, y: 0, spot: { ...good, x: NaN } } }, { pinch: { pinching: true, x: 1, y: 0 } }, { pinch: { pinching: true, x: 1, y: 0, spot: null } },
      { view: { ...h.model.view, width: 0 }, pinch: { pinching: true, x: 1, y: 0, spot: good } }];
    for (const over of bad) {
      for (let i = 0; i < 10; i++) h.frame(over);
      assert.equal(h.largest(), 0); h.frame();
    }
    for (let i = 0; i < 10; i++) h.frame({ pinch: { pinching: true, x: NaN, y: 0, spot: good } });
    assert.ok(Number.isFinite(h.largest()));
    const cap = h.layer.uniforms.shDeformCap.value as Vector3;
    assert.ok(Math.abs(cap.x - DEFORM_CAP.knee * HEAD_WIDTH) < 1e-6 && Math.abs(cap.y - DEFORM_CAP.limit * HEAD_WIDTH) < 1e-6, `${cap.x} ${cap.y}`);
  }
});

test('the layer reads: no bone, no morph weight, no position changes while she is pinched', () => {
  const h = harness('vrm', 60), spot = spotAt(h.model, 1);
  const snapshot = () => JSON.stringify(h.model.meshes.map(m => [Array.from(m.geometry.getAttribute('position').array).slice(0, 60), m.skeleton.bones.map(b => [b.position.toArray(), b.quaternion.toArray(), b.scale.toArray()]), m.morphTargetInfluences ?? null]));
  const before = snapshot();
  for (let i = 0; i < 60; i++) h.frame({ pinch: { pinching: i < 40, x: 0.8, y: 0, spot } });
  assert.equal(snapshot(), before);
});

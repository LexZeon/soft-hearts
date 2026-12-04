/**
 * The soft layer's pulled piece (src/stage/deform/spot/) on a synthetic body, as MMD and as VRM (tests/helpers/synthetic-parts-body.ts):
 *  - off, or on and untouched: nothing; a press it does not take (physics, the face, a foot, beside her) is left to what was there;
 *  - taken: the piece goes with the hand, one to one at first and never past its limit; only the pressed layer, only where it is joined;
 *  - who goes how far: what the bones have gone is out of what the soft part takes; hand and spot stay together until the limit is full;
 *  - 30, 60 and 144 frames a second the same; a hard cut is zero without an impulse; a new press moves nothing that still rings;
 *  - a tap dents, by the touch strength, and rings back; nothing jumps, everything comes back to exactly nothing.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DoubleSide, PerspectiveCamera, ShaderLib, Vector3, type Material, type SkinnedMesh } from 'three';
import { DEFORM_BOUNDS, FEELS, SPOT_AMOUNT, SPOT_AMOUNTS, SPOT_CLOTH, defaultDeformKnobs, defaultDeformTuning, normalizeDeformKnobs, normalizeDeformTuning, type DeformKnobs } from '../shared/stage/deform-tuning';
import { defaultDeformSettings, deformOff, normalizeDeformSettings, resolveDeform } from '../shared/stage/deform-settings';
import { injectDeform } from '../src/stage/deform/deform-shader';
import { findParts } from '../src/stage/deform/parts';
import { SoftLayer, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import { SPOT_HOLDS, SPOT_KIND, spotTarget, type SpotTool } from '../src/stage/deform/spot/spot-tool';
import { posedVertices, skinnedPoint, type SkinSpot } from '../src/stage/deform/spot/skin-pick';
import type { DeformView } from '../src/stage/deform/tool';
import { asMmd, asVrmLike, synthBody, type BodyOptions } from './helpers/synthetic-parts-body';

const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
const on = (changes: (k: DeformKnobs) => void = () => {}): DeformKnobs => { const k = defaultDeformKnobs(); k.enabled = true; k.spot.enabled = true; changes(k); return k; };
const ON = on();
type Place = readonly [number, number, number];
const SLEEVE: Place = [3.5, 15.4, 0.5], BELLY: Place = [0, 14.5, 0.55], SHOE: Place = [0.88, 0.5, 0.6], SKIRT: Place = [0, 9.5, 1.45], FACE: Place = [0, 17.5, 1.1];

/** A body, the layer with this one tool, a camera straight in front of `at`. */
function body(format: 'mmd' | 'vrm', fps = 60, knobs: DeformKnobs | null = ON, options: BodyOptions = { sleeve: true, feet: true, skirt: 'physics' }) {
  const made = format === 'mmd' ? asMmd(synthBody(options)) : asVrmLike(synthBody(options)), source = made.source, root = source.root;
  for (const { mesh } of source.meshes) for (const material of list(mesh.material)) material.side = DoubleSide;
  const layer = new SoftLayer({ source, parts: findParts(source) }, [SPOT_KIND]), tool = layer.tools[0] as SpotTool | undefined;
  layer.configure(knobs);
  const width = findParts(source).head.part!.frame.size, camera = new PerspectiveCamera(30, 1, 0.1, 500), view: DeformView = { camera, width: 800, height: 800 };
  // Model units of the source (a VRM's are metres under a scaled root).
  const unit = format === 'mmd' ? 1 : 1 / 12.5, world = (p: Place) => new Vector3(p[0] * unit, p[1] * unit, p[2] * unit).applyMatrix4(root.matrixWorld);
  const look = (p: Place, from: Place = [0, 0, 12]) => { const at = world(p); camera.position.copy(at).add(new Vector3(...from)); camera.lookAt(at); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); };
  const onCanvas = (p: Vector3) => { const q = p.clone().project(camera); return { x: (q.x + 1) * 400, y: (1 - q.y) * 400 }; };
  let pull: SoftLayerFrame['pull'] = null;
  const frame = (over: Partial<SoftLayerFrame> = {}, dt = 1 / fps) => { root.updateMatrixWorld(true); layer.update({ dt, view, pinch: null, pull, ...over }); };
  const press = (p: Place, strength = 0) => {
    look(p); const { x, y } = onCanvas(world(p)), grip = {};
    const taken = layer.press({ grip, view, x, y, strength });
    if (taken) pull = { grip, x, y };
    return { taken, x, y };
  };
  /** What the shader does to a mesh's vertices (world). */
  const moved = (): Map<string, { d: Vector3; rest: Place }[]> => {
    const out = new Map<string, { d: Vector3; rest: Place }[]>();
    source.meshes.forEach(({ mesh, rest, materials }) => {
      const values = mesh.geometry.getAttribute('shDeformSpot'), posed = posedVertices(mesh)!;
      for (const material of materials) for (const v of material.vertices) {
        const d = new Vector3();
        if (values && tool) for (let s = 0; s < SPOT_HOLDS; s++) {
          const w = values.getComponent(v, s), p = tool.uniforms.shDeformSpotPress.value[s];
          if (!(w > 0)) continue;
          d.addScaledVector(tool.uniforms.shDeformSpotMove.value[s], w);
          d.addScaledVector(new Vector3(p.x - posed[v * 3], p.y - posed[v * 3 + 1], p.z - posed[v * 3 + 2]), w * p.w);
        }
        (out.get(material.name) ?? out.set(material.name, []).get(material.name)!).push({ d, rest: [rest[v * 3] / unit, rest[v * 3 + 1] / unit, rest[v * 3 + 2] / unit] });
      }
    });
    return out;
  };
  const largest = () => Math.max(0, ...[...moved().values()].flat().map(e => e.d.length()));
  const hand = (x: number, y: number) => { if (pull) pull = { grip: pull.grip, x, y }; };
  const letGo = () => { pull = null; };
  /** The held spot as the bones carry it, and as drawn (world). */
  const spot = () => {
    const hold = tool!.shown()[0], at = skinnedPoint(source.meshes[hold.at!.mesh].mesh, hold.at as SkinSpot, new Vector3()); // the first hold: these tests hold one
    return { at, drawn: at.clone().addScaledVector(tool!.uniforms.shDeformSpotMove.value[0], hold.share), share: hold.share, limit: hold.limit };
  };
  const worldWidth = width * new Vector3().setFromMatrixColumn(root.matrixWorld, 0).length();
  const px = worldWidth * 400 / (12 * Math.tan(15 * Math.PI / 180)); // CSS px of one head width at the pressed depth
  const bones = new Map(source.meshes.flatMap(({ mesh }) => mesh.skeleton.bones.map(bone => [bone.name, bone] as const)));
  for (let i = 0; i < fps; i++) frame();
  return { source, layer, tool: tool!, view, camera, world, look, onCanvas, frame, press, hand, letGo, moved, largest, spot, width, worldWidth, px, bones, unit };
}
const hooked = (b: ReturnType<typeof body>) => b.source.meshes.flatMap(({ mesh }) => list(mesh.material).filter(m => Object.hasOwn(m, 'onBeforeCompile')).map(m => m.name));
const withData = (b: ReturnType<typeof body>) => b.source.meshes.filter(({ mesh }) => !!mesh.geometry.getAttribute('shDeformSpot')).length;

test('the settings: off until switched on, bounded whatever they say, the feel\'s springs; one overall feel', () => {
  assert.equal(defaultDeformSettings().tools.spot.enabled, false); assert.equal(deformOff(normalizeDeformSettings({ enabled: true, tools: { grab: { enabled: false } } })), true, 'the master switch does not switch it on');
  const s = normalizeDeformSettings({ enabled: true, tools: { spot: { enabled: true, amount: 9, rebound: -2 } } });
  assert.deepEqual(s.tools.spot, { enabled: true, amount: DEFORM_BOUNDS.spot.amount[1], rebound: 0 });
  assert.deepEqual(normalizeDeformSettings({ tools: { spot: { amount: 0.05 } } }, s).tools, { ...s.tools, spot: { ...s.tools.spot, amount: 0.05 } });
  for (const bad of [1, 'true', null]) assert.equal(normalizeDeformSettings({ tools: { spot: { enabled: bad } } }).tools.spot.enabled, false);
  const knobs = resolveDeform(normalizeDeformSettings({ enabled: true, tools: { spot: { enabled: true } } }));
  assert.deepEqual(knobs.spot, { enabled: true, amount: SPOT_AMOUNT, cloth: SPOT_CLOTH, reach: 1, press: 1, hold: { ...FEELS.real.hold }, release: { ...FEELS.real.release } });
  assert.deepEqual(resolveDeform(normalizeDeformSettings({ enabled: true, tools: { grab: { feel: 'soft' }, spot: { enabled: true } } })).spot.hold, FEELS.soft.hold, 'one hand: the pinch\'s springs');
  const wild = resolveDeform(normalizeDeformSettings({ enabled: true, softness: 1, tools: { spot: { enabled: true, amount: 5, rebound: 1 } } }),
    normalizeDeformTuning({ spot: { amountScale: 99, clothScale: 99, reachScale: 99, pressScale: 99, hold: { hzScale: 1e9 }, release: { hzScale: 50, dampingScale: NaN } } }));
  assert.deepEqual([wild.spot.amount, wild.spot.cloth, wild.spot.reach, wild.spot.press, wild.spot.hold.hz, wild.spot.release.hz], [0.12, 1.6, 1.5, 2, 18, 9]);
  assert.equal(normalizeDeformKnobs({ spot: { enabled: 'yes' } }).spot.enabled, false);
  assert.deepEqual(normalizeDeformKnobs(null).spot, defaultDeformKnobs().spot); assert.deepEqual(normalizeDeformTuning({ spot: 7 }), defaultDeformTuning());
  for (const feel of ['real', 'soft', 'toon'] as const) assert.equal(normalizeDeformSettings({ tools: { grab: { feel } } }, s.tools.grab.feel === feel ? normalizeDeformSettings({ tools: { grab: { feel: 'toon' === feel ? 'soft' : 'toon' } } }) : s).tools.spot.amount, SPOT_AMOUNTS[feel], 'one step of the overall feel brings it its amount');
  assert.equal(normalizeDeformSettings({ tools: { grab: { feel: 'soft' }, spot: { amount: 0.04 } } }, s).tools.spot.amount, 0.04);
});

test('the target: one to one at first, harder the farther, never past the limit; into her only a share; a spot that takes part of a move is moved more', () => {
  const out: [number, number, number] = [0, 0, 1], limit = 0.06;
  assert.ok(Math.abs(spotTarget([0.006, 0, 0], out, limit, 1)[0] - 0.006) < 2e-5 && Math.abs(spotTarget([0, 0.03, 0], out, limit, 1)[1] / 0.03 - 0.925) < 0.01);
  let last = 0;
  for (let x = 0.01; x < 3; x *= 1.2) { const t = spotTarget([x, 0, 0], out, limit, 1)[0]; assert.ok(t >= last - 1e-12 && t <= limit * (1 + 1e-12)); last = t; }
  assert.ok(Math.abs(spotTarget([0, 0, -0.01], out, limit, 1)[2] + 0.0025) < 1e-4, 'in: a quarter'); assert.ok(Math.abs(spotTarget([0, 0, 0.01], out, limit, 1)[2] - 0.01) < 1e-4);
  assert.ok(Math.abs(0.5 * spotTarget([0.006, 0, 0], out, limit, 0.5)[0] - 0.006) < 1.5e-4, 'its own share of the move is the hand\'s way');
  for (const bad of [NaN, Infinity]) assert.deepEqual(spotTarget([bad, 0, 0], out, limit, 1), [0, 0, 0]);
  assert.deepEqual(spotTarget([1, 0, 0], out, 0, 1), [0, 0, 0]);
});

test('off, or on and untouched: no material, no vertex data, a press is not taken, and nothing shows', () => {
  for (const knobs of [null, defaultDeformKnobs(), on(k => { k.spot.enabled = false; }), on(k => { k.enabled = false; })]) {
    const b = body('mmd', 60, knobs);
    assert.equal(b.press(SLEEVE, 1).taken, false);
    for (let i = 0; i < 20; i++) b.frame();
    assert.deepEqual(hooked(b), []); assert.equal(withData(b), 0); assert.equal(b.layer.state().showing, false);
  }
  const b = body('mmd');
  for (let i = 0; i < 20; i++) b.frame();
  assert.deepEqual(hooked(b), []); assert.equal(withData(b), 0);
  assert.equal(b.layer.state().status.find(s => s.tool === 'spot')!.usable, true);
});

for (const format of ['mmd', 'vrm'] as const) for (const fps of [60, 30]) {
  test(`${format}, ${fps} fps: the sleeve goes with the hand under its limit, only the sleeve, in no frame a jump; let go it rings out to exactly nothing`, t => {
    const b = body(format, fps), keys = b.source.meshes.flatMap(({ mesh }) => list(mesh.material)).map(m => m.customProgramCacheKey());
    const { taken, x, y } = b.press(SLEEVE);
    assert.ok(taken);
    const limit = SPOT_AMOUNT * SPOT_CLOTH * b.worldWidth;
    let last = 0, widest = 0, step = 0, surprise = 0, lastStep = 0;
    for (let i = 1; i <= 3 * fps; i++) {
      const s = i / fps, reach = Math.min(1, s / 0.4);
      if (s > 1) b.letGo(); else b.hand(x + 60 * reach, y - 20 * reach);
      b.frame();
      const now = b.largest();
      assert.ok(now <= limit * (1 + 1e-6), `${s.toFixed(2)} s: ${now} > ${limit}`);
      const jump = Math.abs(now - last);
      step = Math.max(step, jump); surprise = Math.max(surprise, Math.abs(jump - lastStep)); lastStep = jump; last = now; widest = Math.max(widest, now);
      if (Math.abs(s - 0.8) < 0.5 / fps) {
        for (const [name, entries] of b.moved()) {
          const most = Math.max(...entries.map(e => e.d.length()));
          if (name === 'Sleeve_CLOTH') { assert.ok(most > 0.5 * limit); const main = entries.reduce((p, q) => p.d.length() > q.d.length() ? p : q).d; assert.ok(main.x > 0.8 * main.length() && main.y > 0, 'toward the hand'); }
          else assert.equal(most, 0, `${name} is another layer`);
        }
        // Ever less away from the spot, nothing on the sleeve's far side.
        for (const e of b.moved().get('Sleeve_CLOTH')!) if (e.rest[2] < -0.45) assert.ok(e.d.length() < 0.05 * limit, 'the sleeve\'s far side stays on the arm');
        assert.deepEqual([...new Set(hooked(b))], ['Sleeve_CLOTH'], 'only the material that draws it');
        assert.equal(withData(b), 1);
      }
    }
    t.diagnostic(`${format} ${fps} fps: ${(widest / b.worldWidth * 100).toFixed(2)}% of her head's width (limit ${(limit / b.worldWidth * 100).toFixed(1)}%), largest step ${(step / b.worldWidth * 100).toFixed(2)}%, unexpected ${(surprise / b.worldWidth * 100).toFixed(2)}% (off: 0)`);
    assert.ok(widest > 0.85 * limit); assert.ok(step < (fps === 60 ? 0.25 : 0.45) * limit, `${step / limit}`);
    assert.equal(b.largest(), 0); assert.deepEqual(hooked(b), []); assert.equal(withData(b), 0);
    assert.deepEqual(b.source.meshes.flatMap(({ mesh }) => list(mesh.material)).map(m => m.customProgramCacheKey()), keys);
  });

  test(`${format}, ${fps} fps: hand and spot stay together while the limit has room; what the bones go, the soft part gives back; the limit full, the rest is the bones'`, t => {
    const b = body(format, fps), { x, y } = b.press(SLEEVE), arm = b.bones.get('左腕')!;
    const handWorld = (px: number) => { const depth = -b.spot().at.clone().applyMatrix4(b.camera.matrixWorldInverse).z; const start = b.world(SLEEVE); return start.add(new Vector3(px * depth * Math.tan(15 * Math.PI / 180) / 400, 0, 0)); };
    const errors: Record<string, number> = {};
    const settle = () => { for (let i = 0; i < fps; i++) b.frame(); };
    // Well inside the limit: the hand has the sleeve.
    const small = 0.35 * SPOT_AMOUNT * b.px;
    b.hand(x + small, y); settle();
    const near = b.spot(), gap = near.drawn.distanceTo(handWorld(small)), alone = near.at.distanceTo(handWorld(small));
    errors.small = gap / b.worldWidth; assert.ok(gap < 0.12 * alone, `off by ${gap / alone} of the way`);
    // Far: the limit is full, the gap that is left is the bones'.
    const far = 3 * SPOT_AMOUNT * SPOT_CLOTH * b.px;
    b.hand(x + far, y); settle();
    const full = b.spot(), fullGap = full.drawn.distanceTo(handWorld(far));
    assert.ok(Math.abs(full.at.distanceTo(full.drawn) - full.share * full.limit * b.worldWidth / b.width) < 0.12 * full.limit * b.worldWidth / b.width, 'the limit is full');
    assert.ok(fullGap < full.at.distanceTo(handWorld(far)) - 0.8 * SPOT_AMOUNT * b.worldWidth, 'closer by what the soft part took');
    // The bones come along (the arm's root moves toward the hand): the soft part gives back exactly that, hand and spot meet.
    const before = full.drawn.clone(), target = handWorld(far), scale = new Vector3().setFromMatrixColumn(arm.parent!.matrixWorld, 0).length();
    const way = target.clone().sub(full.at);
    let widest = 0, lastGap = fullGap;
    for (let i = 1; i <= fps; i++) {
      arm.position.x += way.x / scale / fps;
      b.frame();
      const now = b.spot(), g = now.drawn.distanceTo(target);
      widest = Math.max(widest, now.drawn.distanceTo(before));
      assert.ok(g < lastGap + 0.004 * b.worldWidth, 'never farther from the hand while the bones come'); lastGap = g;
    }
    settle();
    const met = b.spot();
    errors.met = met.drawn.distanceTo(target) / b.worldWidth; errors.softLeft = met.at.distanceTo(met.drawn) / b.worldWidth;
    t.diagnostic(`${format} ${fps} fps: small pull ${(errors.small * 100).toFixed(2)}% of a head width apart (the bones alone: ${(alone / b.worldWidth * 100).toFixed(2)}%); far pull ${(fullGap / b.worldWidth * 100).toFixed(1)}% left; bones there: apart ${(errors.met * 100).toFixed(3)}%, soft part left ${(errors.softLeft * 100).toFixed(3)}%`);
    assert.ok(errors.met < 0.002 && errors.softLeft < 0.002, 'the bones are there: nothing is left to take');
    // Past the hand (the bones went too far): the soft part goes the other way, back to the hand.
    arm.position.x += 0.02 * b.worldWidth / scale; settle();
    const past = b.spot(); assert.ok(past.drawn.distanceTo(target) < 0.3 * past.at.distanceTo(target));
  });
}

test('30, 60 and 144 frames a second: the same way there and back for the same hand', () => {
  const run = (fps: number) => {
    const b = body('mmd', fps), { x, y } = b.press(SLEEVE, 1), out: Vector3[] = [];
    for (let i = 1; i <= 1.5 * fps; i++) {
      const s = i / fps;
      if (s > 1 + 1e-9) b.letGo(); else b.hand(x + 40 * Math.min(1, s / 0.5), y);
      b.frame();
      if (Math.abs(s * 6 - Math.round(s * 6)) < 1e-9) out.push(b.tool.uniforms.shDeformSpotMove.value[0].clone().multiplyScalar(1 / b.worldWidth));
    }
    return out;
  };
  const [a, b, c] = [30, 60, 144].map(run);
  assert.equal(a.length, 9);
  a.forEach((v, i) => { assert.ok(v.distanceTo(b[i]) < 1.5e-3 && v.distanceTo(c[i]) < 1.5e-3, `${i}: ${v.toArray()} / ${b[i].toArray()} / ${c[i].toArray()}`); });
  assert.ok(a[4].length() > 0.04);
});

test('not taken: what physics moves, her face, a foot, beside her; taken: her body, and a hem over the foot; the foot under it never moves', () => {
  for (const format of ['mmd', 'vrm'] as const) {
    const b = body(format);
    for (const [name, place] of [['a skirt on its physics', SKIRT], ['her face', FACE], ['a shoe', SHOE], ['beside her', [9, 17, 0] as Place]] as const) {
      assert.equal(b.press(place).taken, false, `${format}: ${name}`);
      for (let i = 0; i < 10; i++) b.frame();
      assert.equal(b.layer.state().showing, false, name);
    }
    for (const place of [BELLY, [0.88, 3.2, 0.75] as Place]) {
      const { taken, x, y } = b.press(place);
      assert.ok(taken, `${format}: ${place}`);
      for (let i = 0; i < 40; i++) { b.hand(x + 2 * i, y); b.frame(); }
      for (const [name, entries] of b.moved()) for (const e of entries) {
        if (name === 'Shoe_CLOTH' || /Face|Eye|Hair/.test(name)) assert.equal(e.d.length(), 0, name);
        if (name === 'Body_SKIN' && e.rest[1] < 1.2) assert.equal(e.d.length(), 0, `a foot at ${e.rest}`);
        if (name === 'Skirt_CLOTH') assert.equal(e.d.length(), 0, 'physics');
      }
      assert.ok(b.largest() > 0);
      b.letGo(); for (let i = 0; i < 200; i++) b.frame();
    }
    assert.equal(b.largest(), 0);
  }
});

test('a shirt lying close over the skin: pressed, only the shirt goes; pressed in, it stays in front of the skin by depth, not by taking it along', () => {
  for (const format of ['mmd', 'vrm'] as const) {
    const b = body(format, 60, ON, { shirt: true }), { taken, x, y } = b.press(BELLY, 1);
    assert.ok(taken);
    for (let i = 0; i < 30; i++) {
      b.hand(x + 2 * i, y); b.frame();
      for (const [name, entries] of b.moved()) { const most = Math.max(...entries.map(e => e.d.length())); if (name === 'Shirt_CLOTH') assert.ok(most > 0); else assert.equal(most, 0, name); }
    }
  }
});

test('an arm thinner than the reach: the side you hold comes, square to it less, the far side stays', t => {
  const b = body('mmd'), { taken, x, y } = b.press([-3.5, 15.4, 0.3]);
  assert.ok(taken);
  for (let i = 0; i < 40; i++) { b.hand(x - 2 * i, y); b.frame(); }
  const here = b.moved().get('Body_SKIN')!.filter(e => Math.abs(e.rest[0] + 3.5) < 0.12 && Math.abs(e.rest[1] - 15.4) < 0.35), side = (from: number, to: number) => Math.max(0, ...here.filter(e => e.rest[2] >= from && e.rest[2] < to).map(e => e.d.length())) / b.worldWidth;
  t.diagnostic(`held side ${(side(0.2, 1) * 100).toFixed(2)}%, square to it ${(side(-0.1, 0.1) * 100).toFixed(2)}%, far side ${(side(-1, -0.25) * 100).toFixed(2)}% of a head width`);
  assert.ok(side(0.2, 1) > 0.04 && side(-0.1, 0.1) < 0.7 * side(0.2, 1) && side(-1, -0.25) < 0.05 * side(0.2, 1));
});

test('a share of physics gives a share, half of it and more nothing', () => {
  const b = body('mmd', 60, ON, { sleeve: true, skirt: 'named' }), source = b.source, mesh = source.meshes[0], physics = source.bones as unknown as { physics: boolean }[];
  const arm = source.bones.findIndex(bone => bone.name === '左腕'), upper = source.bones.findIndex(bone => bone.name === '右ひじ');
  physics[upper].physics = true;
  const sleeve = mesh.materials.find(m => m.name === 'Sleeve_CLOTH')!.vertices;
  for (const v of sleeve) { const share = Math.max(0, Math.min(1, (mesh.rest[v * 3] - 3) / 1)); mesh.bone[v * 4] = arm; mesh.bone[v * 4 + 1] = upper; mesh.weight[v * 4] = 1 - share; mesh.weight[v * 4 + 1] = share; }
  const tool = SPOT_KIND.make({ source, parts: findParts(source) }) as SpotTool;
  for (const v of sleeve) {
    const share = Math.max(0, Math.min(1, mesh.rest[v * 3] - 3));
    assert.ok(Math.abs(tool.reach[0]![v] - Math.max(0, 1 - 2 * share)) < 1e-3, `${share}: ${tool.reach[0]![v]}`);
  }
  physics[upper].physics = false;
});

test('a tap: the piece dents and draws together, by the touch strength, under the limit, and rings back; strength 0 dents nothing', t => {
  const deepest = (strength: number, press = 1) => {
    const b = body('mmd', 60, on(k => { k.spot.press = press; }));
    assert.ok(b.press(SLEEVE, strength).taken);
    b.frame();
    let most = b.largest(), jump = most, last = most;
    b.letGo();
    for (let i = 0; i < 180; i++) { b.frame(); const now = b.largest(); jump = Math.max(jump, Math.abs(now - last)); last = now; most = Math.max(most, now); assert.ok(now <= SPOT_AMOUNT * SPOT_CLOTH * b.worldWidth * (1 + 1e-6)); }
    assert.equal(last, 0, 'rung out'); assert.deepEqual(hooked(b), []);
    return { most: most / b.worldWidth, jump: jump / b.worldWidth };
  };
  const none = deepest(0), half = deepest(0.5), full = deepest(1), twice = deepest(2), knob = deepest(1, 0.5), off = deepest(1, 0);
  t.diagnostic(`dents: strength 0.5 ${(half.most * 100).toFixed(2)}%, 1 ${(full.most * 100).toFixed(2)}%, 2 ${(twice.most * 100).toFixed(2)}% of a head width; largest step at 1 ${(full.jump * 100).toFixed(2)}%`);
  // The hardest press and the farthest pull together: still one limit for what is drawn.
  const b = body('mmd', 60, on(k => { k.spot.press = 2; })), { x, y } = b.press(SLEEVE, 2);
  for (let i = 0; i < 60; i++) { b.hand(x + 400, y); b.frame(); assert.ok(b.largest() <= SPOT_AMOUNT * SPOT_CLOTH * b.worldWidth * (1 + 1e-6), `${i}: ${b.largest() / b.worldWidth}`); }
  assert.equal(none.most, 0); assert.equal(off.most, 0);
  assert.ok(half.most < full.most && full.most < twice.most && Math.abs(knob.most - half.most) < 1e-9);
  assert.ok(full.most > 0.025 && full.most < 0.06 && full.jump < 0.6 * full.most);
});

test('a hard cut is zero with no impulse: a reset, a teleport, hidden; a pause keeps the hold; a change of amount is eased', () => {
  const start = () => { const b = body('mmd'), { x, y } = b.press(SLEEVE, 1); for (let i = 0; i < 30; i++) { b.hand(x + 2 * i, y); b.frame(); } assert.ok(b.largest() > 0.03); return { b, x, y }; };
  const root = (b: ReturnType<typeof body>) => b.source.root;
  for (const [name, cut] of [['a reset', b => b.frame({ resetSerial: 1 })], ['a teleport', b => { root(b).position.x += 60; b.frame(); }], ['hidden', b => { b.layer.hide(); b.frame(); }]] as [string, (b: ReturnType<typeof body>) => void][]) {
    const { b } = start();
    b.frame({ resetSerial: 0 });
    cut(b);
    assert.equal(b.largest(), 0, name);
    for (let i = 0; i < 60; i++) { b.frame({ resetSerial: name === 'a reset' ? 1 : 0 }); assert.equal(b.largest(), 0, `${name}: nothing comes back by itself`); }
    assert.deepEqual(hooked(b), []);
    root(b).position.x = 0; b.letGo(); b.frame({ resetSerial: name === 'a reset' ? 1 : 0 });
    const { x, y } = b.press(SLEEVE); for (let i = 0; i < 20; i++) { b.hand(x + 30, y); b.frame({ resetSerial: name === 'a reset' ? 1 : 0 }); }
    assert.ok(b.largest() > 0.02, `${name}: the next press is taken anew`);
  }
  const { b } = start();
  b.frame({}, 0.4);
  for (let i = 0; i < 40; i++) b.frame();
  assert.ok(b.largest() > 0.03, 'a pause: still holding, it goes on');
  b.layer.configure(on(k => { k.spot.amount = 0.12; }));
  let last = b.largest(), step = 0;
  for (let i = 0; i < 60; i++) { b.frame(); const now = b.largest(); step = Math.max(step, Math.abs(now - last)); last = now; }
  assert.ok(step < 0.2 * 0.06 * SPOT_CLOTH * b.worldWidth, `eased: ${step}`);
  b.layer.configure(on(k => { k.spot.enabled = false; }));
  for (let i = 0; i < 240; i++) { b.frame(); const now = b.largest(); step = Math.max(step, Math.abs(now - last)); last = now; }
  assert.equal(last, 0, 'switched off while held: it springs back');
});

test('a new press while an old spot rings: nothing jumps, the old one rings on; a fifth is not taken; what is joined nowhere is never moved', () => {
  const b = body('mmd'), places: Place[] = [SLEEVE, BELLY, [0.88, 3.2, 0.75], [-3.5, 15.4, 0.3]];
  for (const place of places) {
    const { taken, x, y } = b.press(place);
    assert.ok(taken, String(place));
    const before = b.largest();
    b.frame({}, 1e-7);
    assert.ok(Math.abs(b.largest() - before) < 1e-4, 'the press itself moves nothing');
    for (let i = 0; i < 4; i++) { b.hand(x + 15 * i, y); b.frame(); }
    b.letGo();
  }
  b.frame();
  assert.equal(b.press(SLEEVE).taken, false, 'every hold still rings');
  b.letGo();
  for (let i = 0; i < 240; i++) b.frame();
  assert.equal(b.largest(), 0);
  assert.ok(b.press(SLEEVE).taken);
});

test('the bone carries it: turned with her, the piece stays with the hand, the same amount in the world for both formats', () => {
  const run = (format: 'mmd' | 'vrm') => { const b = body(format), { x, y } = b.press(SLEEVE, 1); for (let i = 0; i < 40; i++) { b.hand(x + 40, y - 10); b.frame(); } return { b, move: b.tool.uniforms.shDeformSpotMove.value[0].clone() }; };
  const mmd = run('mmd'), vrm = run('vrm');
  assert.ok(mmd.move.distanceTo(vrm.move) < 0.01 * mmd.move.length(), `${mmd.move.toArray()} / ${vrm.move.toArray()}`);
  const { b } = mmd; b.bones.get('上半身')!.rotation.y = 0.5;
  for (let i = 0; i < 60; i++) b.frame();
  const now = b.spot();
  assert.ok(b.tool.state().pulled > 0.9 && now.drawn.distanceTo(now.at) > 0.03, 'still held, still pulled');
});

test('try it out: she does it by herself, the sleeve on that side, no hand; your press takes over; off it does nothing', () => {
  const b = body('mmd');
  assert.equal(b.layer.tryOut('spot', 1), true); assert.equal(b.layer.tryOut('spot', 1), false, 'one at a time');
  let most = 0; for (let i = 0; i < 60; i++) { b.frame({ view: null }); most = Math.max(most, b.largest()); }
  assert.ok(most > 0.05); assert.ok(b.tool.uniforms.shDeformSpotMove.value.some(v => v.x > 0));
  for (let i = 0; i < 240; i++) b.frame({ view: null });
  assert.equal(b.largest(), 0); assert.deepEqual(hooked(b), []);
  assert.equal(b.layer.tryOut('spot', -1), true); for (let i = 0; i < 20; i++) b.frame({ view: null });
  assert.ok(b.press(SLEEVE).taken); b.frame(); assert.equal(b.tool.state().held, 1, 'her own lets go');
  b.layer.configure(null); assert.equal(b.layer.tryOut('spot', 1), false);
});

test('the shader: its sum, held, counted no farther than it was; a cheek\'s pull alone is counted farther; both leave the limits as they are', () => {
  const b = body('mmd'), full = new SoftLayer({ source: b.source, parts: findParts(b.source) });
  const text = injectDeform(ShaderLib.phong.vertexShader, full.tools.filter(tool => tool.tier === 'held'))!, at = (part: string) => { const i = text.indexOf(part); assert.ok(i > 0, part); return i; };
  assert.ok(full.tools.map(tool => tool.name).join().startsWith('grab') && full.tools.some(tool => tool.name === 'spot'));
  const places = [at('shDeformGrabMove[0] * shDeformGrab[0]'), at('shDeformBack += length(shDeformMove);'), at('vec3 shDeformWasspot = shDeformMove;'), at('shDeformSpot[0] * (shDeformSpotMove[0]'), at('shDeformKeep += max(0.0, -(viewMatrix * vec4(shDeformMove - shDeformWasspot, 0.0)).z);'), text.lastIndexOf('shDeformSum += shDeformMove;'), at('transformed = shDeformBase'), at('* shDeformBack + shDeformKeep')];
  assert.deepEqual(places, [...places].sort((p, q) => p - q));
  assert.equal(text.split('shDeformBack += ').length, 2, 'only the cheek\'s pull sinks');
  assert.equal(injectDeform(ShaderLib.phong.vertexShader, [full.tools[0]])!.includes('shDeformKeep += '), false);
  assert.equal(full.tools.find(tool => tool.name === 'spot')!.tier, 'held');
});

test('which programs are made ahead: those of the tools that are on; the cheeks are the jelly\'s while only the body is held', () => {
  const b = body('vrm', 60, null), layer = new SoftLayer({ source: b.source, parts: findParts(b.source) }), names = () => layer.warmMeshes.map(mesh => mesh.name).sort();
  layer.configure(on(k => { k.spot.enabled = false; })); const cheeks = names();
  layer.configure(on(k => { k.grab.enabled = false; })); const bodyOnly = names();
  layer.configure(null); assert.deepEqual(names(), []);
  assert.deepEqual(cheeks, ['mesh-Face_SKIN']); assert.ok(bodyOnly.includes('mesh-Sleeve_CLOTH') && !bodyOnly.includes('mesh-Shoe_CLOTH') && !bodyOnly.includes('mesh-Skirt_CLOTH'), bodyOnly.join());
  const copy = (mesh: SkinnedMesh) => { const m = list(mesh.material)[0].clone(); layer.patchCopies(mesh, [m]); return Object.hasOwn(m, 'onBeforeCompile'); };
  layer.configure(on(k => { k.spot.enabled = false; }));
  for (const mesh of layer.meshes) assert.equal(copy(mesh), mesh.name === 'mesh-Face_SKIN', mesh.name);
  layer.configure(on(k => { k.spot.enabled = true; })); for (let i = 0; i < 60; i++) layer.update({ dt: 1 / 60, view: b.view, pinch: null });
  b.look(SLEEVE); const { x, y } = b.onCanvas(b.world(SLEEVE)), grip = {};
  assert.ok(layer.press({ grip, view: b.view, x, y, strength: 1 })); layer.update({ dt: 1 / 60, view: b.view, pinch: null, pull: { grip, x: x + 10, y } });
  assert.equal(layer.state().showing, true); assert.equal(layer.hasCheeks, false);
});

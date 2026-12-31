// The shadow under her feet (docs/claude/2026-12-25-ground-shadow.md): darker and tighter as a foot comes down, smaller and
// fainter as it lifts, to scale for any model; only while her legs carry her (none kneeling, sitting or lying, fading
// between); no straight edge where the drawn rectangle ends; nothing with the setting off; drawn after the click-through probe.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Bone, BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Skeleton, SkinnedMesh } from 'three';
import { FloorShadow } from '../src/unbound/ground-shadow/floor';
import { blobOf, eased, GROUND_SHADOW_KNOBS as K, MAX_BLOBS, setGroundShadowOn, strongest, uprightBySpan, uprightOf, type Blob } from '../shared/unbound/ground-shadow';
import { GroundShadow } from '../src/unbound/ground-shadow';
import { measureOutline, placeGroup } from '../src/unbound/ground-shadow/points';


beforeEach(() => setGroundShadowOn(true));

/** A sole: a flat rectangle of points 4% of her height long, `lift` (share of height) above the floor. */
function sole(height: number, lift: number): number[] {
  const out: number[] = [];
  for (const x of [-0.015, 0.015]) for (const z of [-0.02, 0.055]) out.push(x * height, lift * height, z * height);
  return out;
}
const cast = (height: number, lift: number) => blobOf(sole(height, lift), 4, 0, height, K);

test('darker and tighter as the foot comes down, faint when well up, gone past the lift height', () => {
  const down = cast(20, 0)!, low = cast(20, K.lift * 0.3)!, high = cast(20, K.lift * 0.75)!;
  assert.ok(down.s > low.s && low.s > high.s, 'darker nearer');
  assert.ok(down.soft < low.soft && low.soft < high.soft, 'tighter nearer');
  assert.equal(down.s, 1);
  assert.ok(high.s > 0.02 && high.s < 0.3, `a raised foot still casts a faint one: ${high.s}`);
  assert.equal(cast(20, K.lift), null, 'far up: nothing');
  // No step anywhere on the way up.
  let last = 1;
  for (let i = 1; i <= 100; i++) { const s = cast(20, K.lift * i / 100)?.s ?? 0; assert.ok(last - s >= 0 && last - s < 0.03, `at ${i}: ${last} ${s}`); last = s; }
});

test('the footprint follows the sole: long along the foot, and it moves with the step', () => {
  const blob = cast(20, 0)!;
  assert.ok(Math.abs(blob.bz - blob.az) > Math.abs(blob.bx - blob.ax), 'long axis is the foot');
  const stepped = sole(20, 0).map((v, i) => i % 3 === 2 ? v + 5 : v);
  const after = blobOf(stepped, 4, 0, 20, K)!;
  assert.ok(Math.abs((after.az + after.bz) - (blob.az + blob.bz) - 10) < 1e-6);
});

test('a very small and a very large model cast the same shadow, to scale', () => {
  const a = cast(2, 0)!, b = cast(2000, 0)!;
  for (const key of ['ax', 'az', 'bx', 'bz', 'r', 'soft'] as const) assert.ok(Math.abs(a[key] / 2 - b[key] / 2000) < 1e-6, key);
});

test('a raised foot’s shadow is smaller, rounder and fainter than the planted one, so the two read apart', () => {
  const long = (b: Blob) => Math.hypot(b.bx - b.ax, b.bz - b.az) / 2 + b.r + b.soft;
  const planted = cast(20, 0)!, raised = cast(20, K.lift * 0.5)!;
  assert.ok(long(raised) < long(planted), `raised ${long(raised)} planted ${long(planted)}`);
  assert.ok(raised.s < planted.s * 0.6);
});

/** Knee and hip heights as shares of the bind pose's, measured in the running app. */
const legs = (knee: number, hip: number, rest = [5.8, 10.5]) => [
  [[knee * rest[0], rest[0]], [knee * rest[0], rest[0]]], [[hip * rest[1], rest[1]], [hip * rest[1], rest[1]]],
] as [number, number][][];
const upright = (knee: number, hip: number) => uprightOf(...legs(knee, hip) as [[number, number][], [number, number][]]);

test('only her standing and walking has it: not kneeling, sitting or lying, and it fades between', () => {
  assert.equal(upright(1, 1), 1, 'standing');
  assert.equal(upright(0.9, 0.92), 1, 'a walking step');
  assert.equal(upright(0.1, 0.5), 0, 'kneeling');
  assert.equal(upright(0.9, 0.3), 0, 'sitting on the floor with a knee up');
  assert.equal(upright(0.1, 0.1), 0, 'lying');
  assert.equal(uprightOf([[0.2, 5.8], [5.8, 5.8]], [[10.5, 10.5]]), 0, 'one knee down is a kneel');
  let last = 1;
  for (let t = 0; t <= 1; t += 0.01) { const now = upright(1 - t, 1 - t * 0.8); assert.ok(now <= last && last - now < 0.1, `${t} ${last} ${now}`); last = now; }
  assert.equal(last, 0);
  assert.equal(uprightBySpan(0.88 * 20, 20), 1);
  assert.equal(uprightBySpan(0.6 * 20, 20), 0);
  assert.equal(uprightBySpan(1, 0), 0);
});

test('a pose that changes at once still fades', () => {
  assert.equal(eased(null, 1, 0, 0.6), 1, 'the first frame shows what is there');
  assert.ok(Math.abs(eased(1, 0, 0.06, 0.6) - 0.9) < 1e-9);
  assert.ok(Math.abs(eased(0, 1, 0.06, 0.6) - 0.1) < 1e-9);
  assert.equal(eased(1, 0, 5, 0.6), 0);
});

test('only the biggest blobs are kept', () => {
  const many = Array.from({ length: MAX_BLOBS + 10 }, (_, i) => ({ ax: i, az: 0, bx: i, bz: 0, r: 1, soft: 0.1, s: i / 100, y: 0 }));
  const kept = strongest(many);
  assert.equal(kept.length, MAX_BLOBS);
  assert.equal(kept[0].ax, MAX_BLOBS + 9);
});

/** A two-bone "model" with no standard names: a box of vertices on each bone, plus a hidden material far below. */
function model(): SkinnedMesh {
  const root = new Bone(), tip = new Bone();
  root.name = 'whatever'; tip.name = 'xyz'; tip.position.y = 10; root.add(tip);
  const positions: number[] = [], indices: number[] = [], weights: number[] = [];
  const box = (y: number, bone: number) => { for (const x of [-1, 1]) for (const dy of [0, 1]) for (const z of [-1, 1]) { positions.push(x, y + dy, z); indices.push(bone, 0, 0, 0); weights.push(1, 0, 0, 0); } };
  box(0, 0); box(10, 1); box(-50, 0);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(indices), 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4));
  geometry.setIndex(Array.from({ length: 24 }, (_, i) => i));
  geometry.addGroup(0, 16, 0); geometry.addGroup(16, 8, 1);
  const mesh = new SkinnedMesh(geometry, [new MeshBasicMaterial(), new MeshBasicMaterial({ visible: false })]);
  mesh.add(root); mesh.updateMatrixWorld(true); mesh.bind(new Skeleton([root, tip]));
  return mesh;
}

test('her outline comes from the drawn vertices, with any bone names, and follows the bones', () => {
  const mesh = model(), outline = measureOutline([mesh]);
  assert.equal(outline.length, 2);
  const out = new Float32Array(3 * 26);
  const lowest = () => { let low = Infinity; for (const g of outline) { const n = placeGroup(g, 100, out); for (let i = 0; i < n; i++) low = Math.min(low, out[3 * i + 1]); } return low; };
  assert.equal(lowest(), 0, 'the hidden material 50 below casts nothing');
  mesh.position.y = 4; mesh.updateMatrixWorld(true);
  assert.equal(lowest(), 4);
  assert.equal(placeGroup(outline[0], -100, out), 0, 'a bone too high is skipped');
});

test('with the setting off nothing is made and the renderer is not touched; switched on it draws from the next frame', () => {
  let renders = 0;
  const renderer = { autoClear: true, render() { renders++; }, getDrawingBufferSize: (v: { set(x: number, y: number): unknown }) => v.set(360, 600) };
  const mesh = model(), scene = new Scene(), camera = new PerspectiveCamera(), figure = { mesh, heightUnits: 11, floorUnits: 0 };
  camera.position.set(0, 10, 40);
  scene.add(mesh);
  const shadow = new GroundShadow(renderer as never);
  setGroundShadowOn(false);
  shadow.draw(figure, camera, scene);
  assert.deepEqual([renders, renderer.autoClear, shadow.last.groups], [0, true, 0], 'nothing measured, nothing drawn');
  setGroundShadowOn(true);
  shadow.draw(figure, camera, scene);
  assert.equal(renders, 1);
  setGroundShadowOn(false);
  shadow.draw(figure, camera, scene);
  assert.equal(renders, 1, 'off again at once');
  const held = shadow as unknown as { measured: unknown; outline: unknown[] };
  assert.deepEqual([held.measured, held.outline.length], [null, 0], 'off: nothing of the model is held, so a changed model is let go');
});

test('it draws behind her into the same frame and puts the renderer back as it was', () => {
  const calls: { autoClear: boolean }[] = [];
  const renderer = { autoClear: true, render() { calls.push({ autoClear: this.autoClear }); }, getDrawingBufferSize: (v: { set(x: number, y: number): { x: number; y: number } }) => v.set(360, 600) };
  const mesh = model(), scene = new Scene(), camera = new PerspectiveCamera();
  camera.position.set(0, 10, 40);
  scene.add(mesh);
  const shadow = new GroundShadow(renderer as never);
  shadow.draw({ mesh, heightUnits: 11, floorUnits: 0 }, camera, scene);
  assert.deepEqual(calls, [{ autoClear: false }]);
  assert.equal(renderer.autoClear, true);
  assert.ok(shadow.last.floor >= 1);
  mesh.position.y = 40; mesh.updateMatrixWorld(true);
  shadow.draw({ mesh, heightUnits: 11, floorUnits: 40 }, camera, scene);
  assert.equal(calls.length, 1, 'lifted far off the floor: nothing drawn');
});

test('both pages draw it only after the click-through probe has read the frame', () => {
  const full = readFileSync('src/unbound/main.ts', 'utf8');
  assert.ok(full.indexOf('pixelProbe.afterRender(') >= 0 && full.indexOf('ground.draw(') > full.indexOf('pixelProbe.afterRender('));
  const small = readFileSync('src/unbound/window-mode/window-stage.ts', 'utf8');
  const render = small.slice(small.indexOf('  private render(): void {'), small.indexOf('  private shade()'));
  assert.ok(render.includes('pixelProbe.afterRender') && !render.includes('ground'), 'render() itself (which probes) draws no shadow');
  assert.ok(small.indexOf('this.shade(); // after the probe') > small.indexOf('    this.render();\n'));
});

test('a part a tenth of her height up (a coat hem) lays no wide haze on the floor', () => {
  assert.ok(cast(20, 0.1)!.s < 0.05);
  assert.equal(cast(20, 0.115), null);
  assert.ok(cast(20, 0.04)!.s > 0.4, 'a foot just off the ground still casts');
});

/** Her legs by the standard names, each bone with a box of its own: hips at 10, knees at 5, soles at 0. */
function walker(): { mesh: SkinnedMesh; bones: Record<string, Bone> } {
  const bones: Record<string, Bone> = {}, list: Bone[] = [], root = new Bone();
  list.push(root);
  const add = (name: string, parent: Bone, x: number, y: number) => { const bone = new Bone(); bone.name = name; bone.position.set(x, y, 0); parent.add(bone); bones[name] = bone; list.push(bone); return bone; };
  for (const [side, x] of [['左', -1], ['右', 1]] as const) { const hip = add(side + '足', root, x, 10), knee = add(side + 'ひざ', hip, 0, -5); add(side + '足首', knee, 0, -4); } // ui-zh-ok: MMD bone names
  const positions: number[] = [], indices: number[] = [], weights: number[] = [];
  for (const [side, x] of [['左', -1], ['右', 1]] as const) for (const dx of [-0.5, 0.5]) for (const y of [0, 1]) for (const z of [-0.5, 1]) { positions.push(x + dx, y, z); indices.push(list.indexOf(bones[side + '足首']), 0, 0, 0); weights.push(1, 0, 0, 0); }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(indices), 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(new Float32Array(weights), 4));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  mesh.add(root); mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(list));
  return { mesh, bones };
}

function stage() {
  const draws: { count: number; dark: number }[] = [];
  const renderer = { autoClear: true, getDrawingBufferSize: (v: { set(x: number, y: number): unknown }) => v.set(360, 600),
    render(scene: Scene) {
      const u = (scene.children[0] as unknown as { material: { uniforms: Record<string, { value: any }> } }).material.uniforms;
      draws.push({ count: u.gsCount.value, dark: Math.max(...u.gsShape.value.slice(0, u.gsCount.value).map((v: { z: number }) => v.z)) });
    } };
  const camera = new PerspectiveCamera(30, 0.6, 1, 500);
  camera.position.set(0, 12, 60); camera.updateMatrixWorld(true);
  return { draws, camera, scene: new Scene(), shadow: new GroundShadow(renderer as never) };
}

test('on the stage: two feet standing, fading as she kneels, nothing of hers once down', () => {
  const { mesh, bones } = walker(), { draws, camera, scene, shadow } = stage(), figure = { mesh, heightUnits: 20, floorUnits: 0 };
  scene.add(mesh);
  shadow.knobs = { ...K, fadeS: 1e-12 as typeof K.fadeS };
  const frame = () => { mesh.updateMatrixWorld(true); shadow.draw(figure, camera, scene); };
  frame();
  assert.equal(shadow.last.upright, 1);
  assert.deepEqual(draws.map(d => d.count), [2]);
  // Down on her knees: the hips come down, the shins lie back.
  for (const side of ['左', '右']) { bones[side + '足'].position.y = 6; bones[side + 'ひざ'].position.y = -5; bones[side + '足首'].position.set(0, 0, -4); }
  frame();
  assert.equal(shadow.last.upright, 0);
  assert.equal(draws.length, 1, 'kneeling: nothing drawn');
});

test('the desk keeps the small spots under its legs when she is down', () => {
  const { mesh, bones } = walker(), { draws, camera, scene, shadow } = stage();
  for (const side of ['左', '右']) { bones[side + '足'].position.y = 1; bones[side + 'ひざ'].position.y = -1; }
  const props = new Group(), desk = new Group();
  props.name = 'sleep-props'; desk.name = 'sleep-desk';
  const block = (x: number, y: number) => { const m = new Mesh(new BoxGeometry(1, 2, 1), new MeshBasicMaterial()); m.position.set(x, y, 0); return m; };
  desk.add(block(0, 3), block(-4, 1), block(4, 1)); props.add(desk); scene.add(mesh, props);
  mesh.updateMatrixWorld(true);
  shadow.draw({ mesh, heightUnits: 20, floorUnits: 0 }, camera, scene);
  assert.equal(shadow.last.upright, 0);
  assert.deepEqual(draws.map(d => d.count), [2], 'two legs here, none of her');
});

test('no straight edge: where the drawn rectangle ends, the soft blob is already gone', () => {
  let size = { x: 0, z: 0 };
  const renderer = { autoClear: true, getDrawingBufferSize: (v: { set(x: number, y: number): unknown }) => v.set(360, 600),
    render(scene: Scene) { const q = scene.children[0]; size = { x: q.scale.x, z: q.scale.z }; } };
  const camera = new PerspectiveCamera(30, 0.6, 1, 500);
  camera.position.set(0, 10, 60); camera.updateMatrixWorld(true);
  for (const [r, soft] of [[1, 0.24], [3, 0.24], [0.4, 0.8]]) {
    new FloorShadow().draw(renderer as never, camera, [{ ax: 0, az: 0, bx: 0, bz: 0, r, soft, s: 1, y: 0 }], K.strength, camera.position, 1, 1);
    for (const half of [size.x / 2, size.z / 2]) {
      const out = (half - r * 0.6) / (r * 0.4 + soft); // the same Gaussian as the shader's (shader.ts)
      assert.ok(K.strength * Math.exp(-out * out * 1.6) * 255 < 1.5, `r ${r} soft ${soft}: ${K.strength * Math.exp(-out * out * 1.6) * 255} of 255 at the edge`);
    }
  }
});

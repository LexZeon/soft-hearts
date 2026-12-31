/**
 * 「碰了才软」 on a VRM (src/stage/jelly/soft-body.ts, docs/claude/2026-12-25-more-vrmsoft.md). A VRM's figure is the standard skeleton, whose
 * mesh has no vertices; the jelly hung there, so its springs swung and nothing drawn moved. Read here: what a draw of the model's OWN meshes is
 * given, on her real frame loop (figure, then the model posed), the bundled One and synthetic VRMs of both versions, beside Gene.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, MeshBasicMaterial, PerspectiveCamera, Scene, SkinnedMesh, Vector3, type Bone, type Material, type Object3D } from 'three';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import type { StandardBone } from '../shared/foundation/universal-skeleton';
import { SOFT_DEFAULTS, defaultJellyTuning } from '../shared/stage/jelly-tuning';
import type { SoftBody } from '../src/stage/jelly/soft-body';
import { drawnSoft } from '../src/stage/jelly/soft-drawn';
import { JellyMaterialPatch, createJellyUniforms } from '../src/stage/jelly/soft-shader';
import type { StageJelly } from '../src/stage/jelly/stage-jelly';
import { physicsRigSignature } from '../src/stage/physics-rig';
import { UnboundFigure } from '../src/unbound/figure';
import { drawnMoves, untouched, type DrawnMove } from './helpers/jelly-drawn';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { geneFigure } from './helpers/unbound-gene';
import { syntheticStandardBody } from './helpers/unbound-vrm';

const TOUCH = normalizeModelPhysicsSettings({ touchSoft: { enabled: true, strength: 1 } });
const VIEW = { width: 600, height: 1000 };
interface Her { figure: UnboundFigure; meshes: readonly SkinnedMesh[]; bone(slot: StandardBone): Vector3; frame(dt: number): void; close(): void }

const MMD: Partial<Record<StandardBone, string>> = { legLeft: '左足', kneeLeft: '左ひざ', legRight: '右足', kneeRight: '右ひざ', armLeft: '左腕', elbowLeft: '左ひじ', armRight: '右腕', elbowRight: '右ひじ', upperBody: '上半身', lowerBody: '下半身' };
async function vrm(bytes: Uint8Array, version: '1.0' | '0.x' = '1.0'): Promise<Her & { present(dt: number): void; model: Awaited<ReturnType<typeof syntheticStandardBody>>['model'] }> {
  const standard = await syntheticStandardBody(version, bytes), figure = new UnboundFigure(standard.mesh, { xM: 0.3, depthM: 0 });
  return { figure, model: standard.model, meshes: standard.model.meshes, bone: slot => (standard.model.bone(slot) as Bone).getWorldPosition(new Vector3()),
    frame: dt => { figure.frame(dt); standard.present(dt); }, present: dt => standard.present(dt), close: () => { figure.dispose(); standard.dispose(); } };
}
const one = async () => vrm(new Uint8Array(await readFile('assets/bundled/one/one.vrm')));
async function gene(): Promise<Her> {
  const { fixture, figure } = await geneFigure({ xM: 0.3, depthM: 0 });
  return { figure, meshes: [fixture.mesh], bone: slot => fixture.mesh.skeleton.bones.find(b => b.name === MMD[slot])!.getWorldPosition(new Vector3()),
    frame: dt => figure.frame(dt), close: () => { figure.dispose(); fixture.close(); } };
}
function look(her: Her): { camera: PerspectiveCamera; width: number; height: number } {
  const camera = new PerspectiveCamera(30, VIEW.width / VIEW.height, 0.1, 1000), middle = her.bone('upperBody');
  camera.position.copy(middle).add(new Vector3(0, 0, 45)); camera.lookAt(middle); camera.updateMatrixWorld(true);
  return { camera, ...VIEW };
}
const layerOf = (her: Her) => (her.figure as unknown as { soft: { jelly: StageJelly | null } }).soft.jelly?.softLayer ?? null;
const most = (moves: readonly DrawnMove[]) => moves.reduce((best, now) => now.move.length() > best ? now.move.length() : best, 0);
const mm = (units: number) => (units * 80).toFixed(2); // 12.5 units a metre
const place = ({ mesh, vertex }: DrawnMove) => mesh.localToWorld(mesh.getVertexPosition(vertex, new Vector3()));

/** Pressed at a share of the way between two of her bones, held (pulled a little), let go: the drawn move of every frame. */
function touch(her: Her, from: StandardBone, to: StandardBone, share: number, fps = 60) {
  const view = look(her), at = her.bone(from).lerp(her.bone(to), share), p = at.clone().project(view.camera);
  const x = (p.x + 1) / 2 * VIEW.width, y = (1 - p.y) / 2 * VIEW.height, hit = her.figure.pullHit(view, x, y);
  assert.ok(hit && her.figure.pullStart(hit, view), `the press between ${from} and ${to} lands on her`);
  const sizes: number[] = []; let first: DrawnMove[] = [], held = 0;
  for (let i = 0; i < 1.2 * fps; i++) {
    if (i > 0.2 * fps) her.figure.pullTo(view, x + 40, y);
    her.frame(1 / fps);
    const moves = drawnMoves(her.meshes); sizes.push(most(moves));
    if (i === Math.round(0.08 * fps)) first = moves;
  }
  held = sizes[sizes.length - 1];
  her.figure.pullEnd();
  for (let i = 0; i < 5 * fps; i++) { her.frame(1 / fps); sizes.push(most(drawnMoves(her.meshes))); }
  return { at, sizes, first, held, peak: Math.max(...sizes) };
}

for (const [name, load] of [['One', one], ['a synthetic VRM 1.0', () => vrm(syntheticVrm({ body: 'full' }))], ['a synthetic VRM 0.x', () => vrm(syntheticVrm({ version: '0.x', body: 'full' }), '0.x')]] as const)
  test(`${name}: what is touched gives on her own meshes, right there, as on Gene; held it stays, let go it returns and nothing is left on`, async t => {
    const her = await load(), mmd = await gene();
    try {
      for (const who of [her, mmd]) { who.figure.configureJelly(TOUCH); for (let i = 0; i < 20; i++) who.frame(i ? 1 / 60 : 0); }
      assert.ok(untouched(her.meshes), 'on, untouched: her meshes and materials are exactly the model\'s');
      for (const [from, to, share] of [['legLeft', 'kneeLeft', 0.4], ['legRight', 'kneeRight', 0.4], ['armLeft', 'elbowLeft', 0.55], ['armRight', 'elbowRight', 0.55]] as const) {
        const got = touch(her, from, to, share), like = touch(mmd, from, to, share);
        const length = her.bone(from).distanceTo(her.bone(to)), cap = 0.45 * length * 0.05;
        t.diagnostic(`${name} ${from}: ${got.first.length} vertices, peak ${mm(got.peak)} mm, held ${mm(got.held)} mm (Gene ${mm(like.peak)}, ${mm(like.held)})`);
        assert.ok(got.first.length > 10, `${from}: her skin there moves (${got.first.length} vertices)`);
        assert.ok(got.peak > 0.15 * cap && got.peak <= cap * 1.001, `${from}: a dent of this size of limb (${got.peak.toFixed(4)} of ${cap.toFixed(4)})`);
        const ratio = (got.peak / length) / (like.peak / mmd.bone(from).distanceTo(mmd.bone(to)));
        assert.ok(ratio > 0.6 && ratio < 2.5, `${from}: as much of her limb as on Gene, whose sleeves are thicker (${ratio.toFixed(2)})`);
        const strays = got.first.filter(m => place(m).distanceTo(got.at) > 0.75 * length).length;
        assert.equal(strays, 0, `${from}: only around the touch`);
        assert.ok(got.held > 0.1 * got.peak, `${from}: held, it stays given`);
        assert.equal(got.sizes.at(-1), 0, `${from}: let go, it is back`);
        assert.ok(untouched(her.meshes), `${from}: and her meshes and materials are the model's again`);
      }
    } finally { her.close(); mmd.close(); }
  });

test('One: no frame jumps, at 60 and 30 frames a second', async () => {
  for (const fps of [60, 30]) {
    const her = await one();
    try {
      her.figure.configureJelly(TOUCH); for (let i = 0; i < 20; i++) her.frame(i ? 1 / fps : 0);
      const { sizes, peak } = touch(her, 'legLeft', 'kneeLeft', 0.4, fps), steps = sizes.slice(1).map((s, i) => Math.abs(s - sizes[i]));
      assert.ok(peak > 0 && Math.max(...steps) < (fps === 60 ? 0.35 : 0.65) * peak, `${fps}: the largest step is ${(Math.max(...steps) / peak).toFixed(2)} of the dent`);
    } finally { her.close(); }
  }
});

test('One: her model posed twice in a frame is one step of the jelly, not two', async () => {
  const run = async (twice: boolean) => {
    const her = await one();
    try {
      her.figure.configureJelly(TOUCH); for (let i = 0; i < 20; i++) her.frame(i ? 1 / 60 : 0);
      const view = look(her), p = her.bone('legLeft').lerp(her.bone('kneeLeft'), 0.4).project(view.camera), sizes: number[] = [];
      her.figure.pullStart(her.figure.pullHit(view, (p.x + 1) / 2 * VIEW.width, (1 - p.y) / 2 * VIEW.height)!, view);
      for (let i = 0; i < 12; i++) { her.frame(1 / 60); if (twice) her.present(0); sizes.push(most(drawnMoves(her.meshes))); }
      return sizes;
    } finally { her.close(); }
  };
  const [once, again] = [await run(false), await run(true)];
  assert.ok(Math.max(...once) > 0);
  once.forEach((size, i) => assert.ok(Math.abs(size - again[i]) < 1e-3 * Math.max(...once), `frame ${i}: ${size.toFixed(5)} and ${again[i].toFixed(5)}`));
});

test('One: her coat and her leg under it both give, and where her own physics moves her chest the jelly leaves it alone', async () => {
  const her = await one();
  try {
    her.figure.configureJelly(TOUCH); for (let i = 0; i < 20; i++) her.frame(i ? 1 / 60 : 0);
    const { first } = touch(her, 'legLeft', 'kneeLeft', 0.4), meshes = new Set(first.map(m => m.mesh));
    assert.ok(meshes.size >= 2, `her coat and what is under it (${[...meshes].map(m => m.name).join(', ')})`);
    const tuning = defaultJellyTuning(); tuning.soft.enabled = true;
    her.figure.configureJelly(normalizeModelPhysicsSettings({ tuning: { version: 1, rig: physicsRigSignature(her.figure.mesh), substepHz: 120, collisions: {}, groups: {}, jelly: tuning } as never }));
    her.frame(1 / 60);
    const kinds = layerOf(her)?.regions.map(r => r.kind) ?? [];
    for (const kind of ['belly', 'hips', 'thighs', 'upperArms', 'cheeks'] as const) assert.ok(kinds.includes(kind), `${kind} is found on her (${kinds.join(' ')})`);
    assert.equal(kinds.includes('chest'), false, 'her bust has springs of its own');
    assert.ok(SOFT_DEFAULTS.chest.enabled);
  } finally { her.close(); }
});

const listOf = (mesh: SkinnedMesh): Material[] => Array.isArray(mesh.material) ? mesh.material : [mesh.material];
test('One: every program a touch needs is compiled ahead on her own meshes (nothing compiles under your hand); touching asks for no other', async () => {
  const her = await one();
  try {
    her.figure.configureJelly(TOUCH); her.frame(0);
    const ready = new Set<string>(), scene = new Scene(), camera = new PerspectiveCamera();
    const renderer = { properties: { get: () => ({ currentProgram: { isReady: () => true } }) }, compile: (ghost: Object3D) => { for (const m of listOf(ghost as SkinnedMesh)) ready.add(m.customProgramCacheKey()); return new Set(listOf(ghost as SkinnedMesh)); } };
    for (const mesh of her.meshes) mesh.onBeforeRender(renderer as never, scene, camera, mesh.geometry, listOf(mesh)[0], null as never);
    await new Promise(resolve => setTimeout(resolve, 1)); // pause-ok: the warmers' own zero timers were set before this one and run in order
    assert.ok(untouched(her.meshes), 'and her own materials are not touched by it');
    const view = look(her), p = her.bone('legLeft').lerp(her.bone('kneeLeft'), 0.4).project(view.camera);
    her.figure.pullStart(her.figure.pullHit(view, (p.x + 1) / 2 * VIEW.width, (1 - p.y) / 2 * VIEW.height)!, view);
    for (let i = 0; i < 6; i++) her.frame(1 / 60);
    const live = her.meshes.flatMap(listOf).map(m => m.customProgramCacheKey()).filter(key => key.includes('soft-hearts-jelly'));
    assert.ok(live.length > 0); assert.ok(live.length < her.meshes.flatMap(listOf).length, 'only what draws a soft vertex (her hair and eyes are left alone)');
    for (const key of live) assert.ok(ready.has(key), 'this program was there before the touch');
  } finally { her.close(); }
});

test('one mesh with two materials, soft only where the first draws: the second keeps its program', () => {
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(18), 3)); geometry.addGroup(0, 3, 0); geometry.addGroup(3, 3, 1);
  const materials = [new MeshBasicMaterial(), new MeshBasicMaterial()], mesh = new SkinnedMesh(geometry, materials), zero = () => new Float32Array(18), slotWeight = zero();
  slotWeight[0] = 1; // the first corner of the first triangle
  const [drawn, ...more] = drawnSoft({ form: 'parts', skins: [{ mesh }] } as unknown as SoftBody, [{ regions: [], slotRegion: zero(), slotWeight, slotFar: zero(), counts: [] }]);
  assert.equal(more.length, 0);
  drawn.install(new JellyMaterialPatch(createJellyUniforms(), 'parts'));
  assert.deepEqual(materials.map(m => m.customProgramCacheKey().includes('soft-hearts-jelly')), [true, false]);
});

test('a VRM with hardly a body (no skin where a part would be): quiet, nothing on it, no error', async () => {
  const her = await vrm(syntheticVrm({ version: '1.0' }));
  try {
    her.figure.configureJelly(TOUCH); for (let i = 0; i < 5; i++) her.frame(i ? 1 / 60 : 0);
    const view = look(her);
    for (let y = 50; y < VIEW.height; y += 60) for (let x = 200; x < 400; x += 40) {
      const hit = her.figure.pullHit(view, x, y);
      if (hit) her.figure.pullStart(hit, view);
      for (let i = 0; i < 3; i++) her.frame(1 / 60);
      her.figure.pullEnd();
      for (const { move } of drawnMoves(her.meshes)) assert.ok(Number.isFinite(move.lengthSq()));
    }
    for (let i = 0; i < 300; i++) her.frame(1 / 60);
    assert.ok(untouched(her.meshes));
  } finally { her.close(); }
});

test('One with the wobble of soft places open: she wobbles on her own meshes while she walks, as Gene does, and is still again once she stands', async t => {
  const her = await one(), mmd = await gene();
  try {
    const tuning = defaultJellyTuning(); tuning.soft.enabled = true;
    const walked = (who: Her) => {
      who.figure.configureJelly(normalizeModelPhysicsSettings({ tuning: { version: 1, rig: physicsRigSignature(who.figure.mesh), substepHz: 120, collisions: {}, groups: {}, jelly: tuning } as never }));
      for (let i = 0; i < 300; i++) who.frame(i ? 1 / 60 : 0);
      const still = most(drawnMoves(who.meshes));
      who.figure.place({ xM: 1.1, depthM: 0 });
      let peak = 0;
      for (let i = 0; i < 300; i++) { who.frame(1 / 60); if (who.figure.walking && i % 3 === 0) peak = Math.max(peak, most(drawnMoves(who.meshes))); }
      for (let i = 0; i < 500; i++) who.frame(1 / 60);
      return { still, peak, after: most(drawnMoves(who.meshes)) };
    };
    const got = walked(her), like = walked(mmd);
    t.diagnostic(`standing ${mm(got.still)} mm, walking ${mm(got.peak)} mm (Gene ${mm(like.still)}, ${mm(like.peak)})`);
    const ratio = got.peak / like.peak;
    assert.ok(ratio > 0.5 && ratio < 2.5, `walking: about as much as Gene (${ratio.toFixed(2)})`);
    for (const rest of [got.still, got.after]) assert.ok(rest < 0.05 * got.peak, `standing she is all but still (${mm(rest)} mm)`);
  } finally { her.close(); mmd.close(); }
});

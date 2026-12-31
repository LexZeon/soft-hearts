// Going to sleep in a skirt (src/stage/sleep-hem.ts, docs/claude/2026-12-24-twelve-together.md): seen in the real window, the bundled Mumi knelt
// and lay down with her thighs toward the camera and it looked into her hem; sitting down at the desk her knees and skirt came through its top.
// The real sleep body on the real figure (the page's own frame loop), her whole way down and up again, both poses.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { Mesh, PerspectiveCamera, Quaternion, Scene, Vector3, type Bone, type BufferAttribute } from 'three';
import { framingCamera, framingTopBand, loadLivelinessForEngine } from '../src/stage';
import { StageModelProfile } from '../src/stage/model-profile';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { partSourceFromLoaded, partSourceFromMmd } from '../src/stage/deform/parts/source';
import { sleepBodyInput } from '../src/stage/sleep-body';
import { sleepCandidates } from '../src/stage/sleep-framing';
import { SLEEP_BODY_KNOBS } from '../shared/behaviors/sleep-body/knobs';
import { SKIRT, skirtLength, wearsSkirt } from '../src/stage/sleep-hem';
import { deskAway } from '../src/stage/sleep-props';
import { geneFigure, TRACKED } from './helpers/unbound-gene';
import { surprises } from './helpers/unbound-window';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

const MUMI = path.resolve('assets/bundled/mumi/model.pmx'), W = 420, H = 640;

async function night(model: 'mumi' | 'gene', kind: 'lie' | 'desk' | 'any', fps: number, options: { points?: boolean; yaw?: number } = {}) {
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0, ...(model === 'mumi' ? { modelPath: MUMI } : {}) }), mesh = fixture.mesh;
  try {
    const profile = new StageModelProfile(mesh, { reviewed: true }), lib = await loadLivelinessForEngine(), lift = figure.floorUnits;
    const config = framingCamera('full', { height: figure.heightUnits, width: 8, baseY: -lift, centerX: 0 }, { aspect: W / H, fov: 32, topBand: framingTopBand(H, 0) });
    const camera = new PerspectiveCamera(config.fov, W / H, 0.1, 3000), yaw = options.yaw ?? 0;
    camera.position.set(Math.sin(yaw) * config.distance, config.targetY, Math.cos(yaw) * config.distance); camera.lookAt(0, config.targetY, 0); camera.updateMatrixWorld(true);
    let s = 5; const body = new lib.SleepBody(() => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; });
    const scene = new Scene(), view = (phase: string) => ({ expressions: true, fatigue: { phase, A: 0.9, F: 0.9, W: 0 }, snapshot: { intensity: { posture: 1 }, values: { D: 50, O: kind === 'lie' ? 95 : 10, E: 60, N: 40, C: 40 } },
      parameters: { baseline: { D: 50, O: 50, E: 50, N: 50, C: 50 } } }) as never;
    if (kind !== 'any') (body as unknown as { lastKind: string }).lastKind = kind === 'lie' ? 'desk' : 'lie'; // she varies: the other one comes next
    const bones = TRACKED.map(name => mesh.skeleton.bones.find(b => b.name === name)!), at = (slot: 'legLeft' | 'legRight' | 'kneeLeft' | 'kneeRight') => profile.bone(slot)!;
    const under = new Set(['左足', '右足', '下半身', '左ひざ', '右ひざ']);
    const low = mesh.skeleton.bones.map(b => { for (let x: { name: string; parent: unknown } | null = b; x; x = x.parent as never) if (under.has(x.name)) return true; return false; });
    const skin = mesh.geometry.getAttribute('skinIndex') as BufferAttribute, points = Array.from({ length: skin.count }, (_, i) => i).filter(i => low[skin.getX(i)] && i % 2 === 0);
    const saved = new Map<Bone, { q: Quaternion; p: Vector3 }>(), frames: Quaternion[][] = [], toward: number[] = [], through: number[] = [], desk: Vector3[] = [], v = new Vector3(), hip = new Vector3();
    let rigCache: never | undefined, choice = '';
    for (let i = 0; i <= 34 * fps; i++) {
      const t = i / fps, dt = i ? 1 / fps : 0;
      for (const [b, was] of saved) { b.quaternion.copy(was.q); b.position.copy(was.p); } saved.clear();
      figure.frame(dt);
      const args = sleepBodyInput({ mesh, rigCache, profile, baseY: 0, view: view(t < 1 ? 'awake' : t < 20 ? 'falling-asleep' : t < 26 ? 'asleep' : 'awake'), sleepPose: true, camera, width: W, height: H, scene, yielding: false, busy: true });
      rigCache = args.rigCache as never;
      body.frame(dt, args, { remember: b => { if (!saved.has(b)) saved.set(b, { q: b.quaternion.clone(), p: b.position.clone() }); } });
      mesh.updateMatrixWorld(true); scene.updateMatrixWorld(true);
      choice = body.getState().choice;
      frames.push(bones.map(b => b.getWorldQuaternion(new Quaternion())));
      // How straight the opening of the hem points at the camera: her thighs' way against the way to it (1: right into it).
      toward.push(Math.max(...(['Left', 'Right'] as const).map(side => { at(`leg${side}`).getWorldPosition(hip); at(`knee${side}`).getWorldPosition(v).sub(hip).normalize();
        return v.dot(camera.position.clone().setY(camera.position.y + lift).sub(hip).normalize()); })));
      const top = scene.getObjectByName('sleep-desk')?.children[0] as Mesh | undefined;
      if (top && (body.getState().props?.desk ?? 0) > 0.05) {
        desk.push(top.parent!.position.clone());
        if (options.points && i % Math.round(fps / 6) === 0) {
          mesh.skeleton.update(); top.geometry.computeBoundingBox();
          const box = top.geometry.boundingBox!, inverse = top.matrixWorld.clone().invert(); let n = 0;
          for (const k of points) { mesh.getVertexPosition(k, v); mesh.localToWorld(v); v.y -= lift; if (box.containsPoint(v.applyMatrix4(inverse))) n++; }
          through.push(n);
        }
      }
    }
    const steps = desk.slice(1).map((p, k) => p.distanceTo(desk[k]) / figure.heightUnits * fps);
    return { choice, toward: Math.max(...toward), through: Math.max(0, ...through), looked: through.length, surprise: Math.max(...surprises(frames).perFrame), deskSpeed: Math.max(0, ...steps) };
  } finally { fixture.close(); }
}

test('a skirt is read from the shape: Mumi wears one, Gene and a bare body do not, and a coat down to the ankles closes by itself', async () => {
  const { fixture } = await geneFigure({ modelPath: MUMI }), gene = await geneFigure();
  try {
    const length = skirtLength(partSourceFromMmd(fixture.mesh)); assert.ok(length > 0.9 && length < 1.3, `Mumi's hem at her knees: ${length}`);
    assert.equal(wearsSkirt(fixture.mesh), true); assert.ok(skirtLength(partSourceFromMmd(gene.fixture.mesh)) < SKIRT.from); assert.equal(wearsSkirt(gene.fixture.mesh), false);
  } finally { fixture.close(); gene.fixture.close(); }
  const vrm = async (bytes: Uint8Array) => skirtLength(partSourceFromLoaded(await parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false })));
  assert.equal(await vrm(syntheticVrm({ face: 'full' })), 0); assert.ok(await vrm(new Uint8Array(await readFile('assets/bundled/one/one.vrm'))) > SKIRT.long);
});

for (const kind of ['lie', 'desk'] as const) for (const fps of [60, 30] as const) test(`in a skirt she goes down to the ${kind === 'lie' ? 'pillow' : 'desk'} and up again with the hem away from you, ${fps} fps`, async () => {
  const run = await night('mumi', kind, fps, { points: fps === 30 });
  assert.match(run.choice, new RegExp(`^${kind}`));
  assert.ok(run.toward < 0.35, `her hem at most ${run.toward.toFixed(2)} toward the camera (it was 0.98)`);
  assert.equal(run.through, 0, 'nothing of her legs or skirt in the desk top');
  if (kind === 'desk' && fps === 30) assert.ok(run.looked > 60);
  assert.ok(run.surprise < (fps === 60 ? 0.15 : 0.6), `unforetold step ${run.surprise}`);
  assert.ok(run.deskSpeed < 0.6, `the desk comes at ${run.deskSpeed} heights a second`);
});

test('from the side the hem stays away too', async () => { for (const yaw of [-0.6, 0.6]) assert.ok((await night('mumi', 'lie', 30, { yaw })).toward < 0.35); });

test('Gene sits on her heels as before, and her knees no longer go through the desk', async () => {
  const run = await night('gene', 'desk', 30, { points: true });
  assert.match(run.choice, /^desk/); assert.equal(run.through, 0);
  assert.equal(deskAway(0), 1); assert.equal(deskAway(0.9), 1); assert.equal(deskAway(1.4), 0); assert.equal(deskAway(2), 0);
});

test('the pillow and the desk still take turns in a skirt, in a small window as in a wide one', async () => {
  const { fixture, figure } = await geneFigure({ modelPath: MUMI });
  try {
    const mesh = fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true }), lift = figure.floorUnits, { lie, desk, variety } = SLEEP_BODY_KNOBS.prefer;
    for (const [width, height] of [[400, 560], [420, 640], [820, 560], [1536, 912]] as const) {
      const c = framingCamera('full', { height: figure.heightUnits, width: 8, baseY: -lift, centerX: 0 }, { aspect: width / height, fov: 32, topBand: framingTopBand(height, 0) }), camera = new PerspectiveCamera(c.fov, width / height, 0.1, 3000);
      camera.position.set(0, c.targetY, c.distance); camera.lookAt(0, c.targetY, 0); camera.updateMatrixWorld(true);
      const input = sleepBodyInput({ mesh, rigCache: undefined, profile, baseY: 0, view: { expressions: true, fatigue: { phase: 'awake', A: 0.9, F: 0.9, W: 0 }, snapshot: { intensity: { posture: 1 }, values: {} }, parameters: { baseline: {} } } as never,
        sleepPose: true, camera, width, height, scene: new Scene(), yielding: false, bubble: null } as never);
      const next = (last: 'lie' | 'desk') => sleepCandidates({ rig: input.rig!, view: input.view!, prefer: { lie: lie + (last === 'desk' ? variety : 0), desk: desk + (last === 'lie' ? variety : 0) } })[0]!.kind;
      const lying = sleepCandidates({ rig: input.rig!, view: input.view!, prefer: { lie } })[0]!.placed.body.map(p => Math.abs(p.clone().project(camera).x));
      assert.ok(Math.max(...lying) < 0.9, `her feet stay in the window: ${Math.max(...lying).toFixed(2)}`);
      assert.deepEqual([next('desk'), next('lie')], ['lie', 'desk'], `${width}x${height}`);
    }
  } finally { fixture.close(); }
});

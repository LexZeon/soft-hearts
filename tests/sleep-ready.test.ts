/**
 * Going to bed made ready while she stands there (src/stage/sleep-ready.ts, src/unbound/sleep-warm.ts; docs/claude/2026-12-28-sleepy-way-round13.md):
 * the frame she is told to go she has chosen and her way down is made, nothing is measured or solved in it; the pieces give the very same pose; what
 * she lies on is compiled in a task of its own, once, and her meshes' hooks are as they were.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, MeshBasicMaterial, PlaneGeometry, type Material, type Object3D } from 'three';
import { setGoingToBedOn } from '../shared/behaviors/going-to-bed';
import { SleepWarmer } from '../src/unbound/sleep-warm';
import { DEFAULT_BLUSH_CALIBRATION } from '../shared/mood';
import { eyeBones } from '../src/unbound/window-mode/window-model';
import { WindowBlush } from '../src/unbound/window-mode/window-blush';
import { geneFigure } from './helpers/unbound-gene';
import { asleepPage } from './helpers/unbound-asleep-page';

const choiceOf = (page: Awaited<ReturnType<typeof asleepPage>>, standing: number, frames: number) => { for (let i = 0; i < standing; i++) page.frame('awake', 1 / 60); return Array.from({ length: frames }, () => page.frame('falling-asleep', 1 / 60).choice); };
for (const kind of ['Mumi', 'One'] as const) test(`${kind}: stood a while, she has chosen in the first frame of going; just loaded, a few frames later, and the same`, async () => {
  const stood = await asleepPage(kind, 'laptop', { bed: ['desk', 'side'] }), fresh = await asleepPage(kind, 'laptop', { bed: ['desk', 'side'] });
  try {
    setGoingToBedOn('night', true);
    const long = choiceOf(stood, 240, 1), short = choiceOf(fresh, 6, 40), at = short.findIndex(c => c !== 'stand');
    assert.notEqual(long[0], 'stand', 'all of it was ready'); assert.ok(at > 1 && at < 30, `made as she goes, in pieces: ${at}`); assert.equal(short.at(-1), long[0]);
    const plan = (page: typeof stood) => { const { plan, ready } = page.her.sleep.sleep['body'] as unknown as { plan: { ground: Float32Array; rot: Map<number, unknown> }; ready: { plan: { plan: { ground: Float32Array } } | null } }; return { plan, ready }; };
    const one = plan(stood), two = plan(fresh); assert.equal(one.plan.ground, one.ready.plan?.plan.ground, 'the way down is the one made ready'); assert.equal(two.ready.plan, null);
    assert.deepEqual([...one.plan.ground], [...two.plan.ground], 'and the same as one made now');
    const warmer = (stood.her.sleep.sleep as unknown as { warmer: { ghosts: { children: { material: Material }[] } } | null }).warmer; assert.equal(warmer?.ghosts.children.length, 2, 'its programs are asked for ahead: the shadow and what she lies on');
  } finally { setGoingToBedOn('night', false); stood.close(); fresh.close(); }
});

test('the programs of what she sleeps on: once, after the frame, against her scene; her meshes as they were', async () => {
  const her = new Mesh(new PlaneGeometry(), new MeshBasicMaterial()), own = her.onBeforeRender, later: (() => void)[] = [], asked: { scene: Object3D; target: unknown }[] = [], materials = [new MeshBasicMaterial(), new MeshBasicMaterial()];
  const renderer = { compile: (scene: Object3D, _camera: unknown, target: unknown) => { asked.push({ scene, target }); return new Set<Material>(materials); }, properties: { get: () => ({ currentProgram: { isReady: () => true } }) } };
  const warmer = new SleepWarmer([her], materials, run => later.push(run)), draw = () => her.onBeforeRender(renderer as never, 'her scene' as never, null as never, null as never, null as never, null as never);
  draw(); draw(); assert.equal(asked.length, 0, 'never inside a render'); assert.equal(later.length, 1);
  later[0](); await new Promise(r => setTimeout(r)); assert.equal(asked.length, 1); assert.equal(asked[0].target, 'her scene'); assert.deepEqual(asked[0].scene.children.map(m => (m as Mesh).material), materials);
  assert.equal(her.onBeforeRender, own); assert.ok(warmer.ready); draw(); assert.equal(later.length, 1);
  const gone = new SleepWarmer([her], materials, run => later.push(run)); draw(); gone.dispose(); later[1](); assert.equal(asked.length, 1, 'her bed went meanwhile'); assert.equal(her.onBeforeRender, own);
});

test('her blush asked for again as it is stays on her (its program is not made once more as she is told to sleep); other numbers, or after a preview, it is made anew', async () => {
  const { fixture, figure } = await geneFigure(); const mesh = fixture.mesh, blush = new WindowBlush(mesh, figure.head, eyeBones(mesh)), same = { ...DEFAULT_BLUSH_CALIBRATION }, now = () => mesh.material as Material[];
  try {
    assert.ok(blush.build(same, true)); const first = now(); assert.ok(blush.build({ ...same }, true)); assert.equal(now(), first);
    blush.build(same, true, true); const seen = now(); assert.notEqual(seen, first); blush.build(same, true); assert.notEqual(now(), seen, 'the preview goes'); const back = now();
    blush.build({ ...same, mouthOffsetY: same.mouthOffsetY + 0.02 }, true); assert.notEqual(now(), back); assert.equal(blush.build(same, false), false); assert.equal(blush.painted, false, 'turned off it is off'); assert.ok(blush.build(same, true) && blush.painted);
  } finally { blush.dispose?.(); fixture.close(); }
});

test('Mumi: a material swapped in while she stands (her blush made anew) has all its layers before she is told to sleep: no program is another as she goes', async () => {
  const page = await asleepPage('Mumi', 'laptop', { bed: ['side', 'desk'] }), mesh = page.figure.mesh, keys = () => (mesh.material as Material[]).map(m => m.customProgramCacheKey());
  try {
    setGoingToBedOn('night', true); for (let i = 0; i < 20; i++) page.frame('awake', 1 / 60);
    mesh.material = (mesh.material as Material[]).map((m, i) => i === 1 ? new MeshBasicMaterial() : m); page.frame('awake', 1 / 60); page.frame('awake', 1 / 60);
    const standing = keys(); assert.match(standing[1], /settled/); for (let i = 0; i < 90; i++) page.frame('falling-asleep', 1 / 60); assert.deepEqual(keys(), standing);
  } finally { setGoingToBedOn('night', false); page.close(); }
});

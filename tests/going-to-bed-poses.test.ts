/**
 * I-308 sample 「每晚换一种睡姿」 (docs/claude/2026-12-24-sleepy-way.md): the poses themselves, in full screen on the page's own frame loop, with
 * the bundled models and a made-up VRM, and laid on other bodies made from their measurements (long arms, stout, a big head, no hands).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BED_POSES, type BedPose } from '../shared/mood';
import { BED_STYLES } from '../src/stage/sleep-styles';
import { placePose, type SleepRig } from '../src/stage/sleep-postures';
import { asleepPage, ASLEEP_SCREENS, type AsleepModel, type AsleepScreenName } from './helpers/unbound-asleep-page';
import { bodyOverlap } from './helpers/body-overlap';
import { dugIn, otherBody, OTHER_BODIES } from './helpers/sleep-bodies';
import { goesDown } from './helpers/to-bed-down';

const MODELS: readonly AsleepModel[] = ['Gene', 'Mumi', 'One', 'VRM'], seconds = { timeout: 900_000 };
const first = (pose: BedPose): BedPose[] => [pose, ...BED_POSES.filter(p => p !== pose)];
const rigOf = (page: Awaited<ReturnType<typeof asleepPage>>) => (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } }).rigCache.rig;
const settled = (page: Awaited<ReturnType<typeof asleepPage>>) => { let f = page.frame('asleep'); for (let i = 0; i < 30; i++) f = page.frame('asleep'); return f; };

/** The share of her drawn vertices past an edge of the screen: below the bottom, where her floor runs, or off to a side. */
function cutOff(page: Awaited<ReturnType<typeof asleepPage>>): number {
  const v = new Vector3(); let all = 0, cut = 0;
  page.scene.updateMatrixWorld(true); page.camera.updateMatrixWorld(true);
  for (const mesh of page.meshes) { mesh.skeleton.update(); const n = mesh.geometry.getAttribute('position').count; for (let i = 0; i < n; i += 5) { mesh.getVertexPosition(i, v); mesh.localToWorld(v); v.project(page.camera); all++; if (v.y < -1 || Math.abs(v.x) > 1) cut++; } }
  return cut / all;
}

/** What a drawn arm may be inside her body, the other arm or a leg (mm): her own standing pose has 57 (Gene) and 79 (Mumi), sleeve in coat. */
const DRAWN_MM = 35, /** Sitting on her heels, a calf folded under her hips, inside her skirt. */ FOLDED_MM = 70;
for (const model of MODELS) test(`${model}: each pose is the one she lies in, her drawn arms outside her body and her head on the screen`, seconds, async () => {
  for (const pose of BED_POSES) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first(pose) });
    try {
      const lap = bodyOverlap(page.meshes, page.drawn), f = settled(page), name = `${model} ${pose}`;
      assert.equal(f.choice.split(':').at(-1), pose, `${name}: ${f.choice}`);
      for (const row of lap.measure()) assert.ok(row.mm < (row.pair.startsWith('knee') || /^elbow.*>upperBody/.test(row.pair) /* her upper arm lies on her side, her sleeve in her jumper */ ? FOLDED_MM : DRAWN_MM), `${name}: ${row.pair} ${row.mm.toFixed(0)} mm (${row.count} of ${row.of})`);
      assert.ok(page.seen().gap > -0.01, `${name}: her head on the screen (${page.seen().gap.toFixed(3)})`);
      if (BED_STYLES[pose].kind === 'lie') { const cut = cutOff(page); assert.ok(cut < 0.01, `${name}: all of her on the screen (${(cut * 100).toFixed(1)}% is not)`); }
    } finally { page.close(); }
  }
});

test('on every screen tonight\'s pose is the one she sleeps in', seconds, async () => {
  for (const screen of Object.keys(ASLEEP_SCREENS) as AsleepScreenName[]) for (const pose of BED_POSES) {
    const page = await asleepPage('Mumi', screen, { depthM: 4.4, bed: first(pose) });
    try { assert.equal(settled(page).choice.split(':').at(-1), pose, `${screen} ${pose}`); } finally { page.close(); }
  }
});

test('other bodies: her forearms and hands stay out of her and of each other', seconds, async () => {
  for (const model of MODELS) {
    const page = await asleepPage(model, 'laptop', { depthM: 4 });
    try {
      page.frame('asleep'); page.frame('asleep'); const rig = rigOf(page);
      for (const [name, by] of Object.entries(OTHER_BODIES)) { const body = otherBody(rig, by); for (const pose of BED_POSES) for (const side of [1, -1] as const) {
        const d = dugIn(body, placePose(body, { kind: BED_STYLES[pose].kind, side, cameraYaw: 0, style: pose }));
        // A share of the thinner limb. Her as she is: what is drawn is measured above, and the round chest here is wider than she is under her jumper.
        // Arms a third shorter on a body that stout do not go round it, and lie the closer on it the lower her hand is (round 10).
        const most = name === 'as she is' ? (/ in (chest|abdomen|thigh)/.test(d.pair) ? 0.8 : 0.3) : name === 'short arms, stout' && / in (chest|thigh)/.test(d.pair) ? 1.9 : name === 'long arms, thin' ? 1.1 : / in chest/.test(d.pair) ? 1.25 : 0.95;
        assert.ok(d.deepest < most, `${model} ${name} ${pose} ${side}: ${d.pair} ${d.deepest.toFixed(2)}`);
      } }
    } finally { page.close(); }
  }
});

test('standing well to one side of the screen, she still lies down with all of her on it', seconds, async () => {
  for (const xM of [0.6, -0.8, 0.9]) for (const model of MODELS) for (const pose of ['side'] as const) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1, xM, bed: first(pose) });
    try { const f = settled(page), cut = cutOff(page); assert.ok(cut < 0.015, `${model} ${f.choice} from ${xM} m: ${(cut * 100).toFixed(1)}% of her is off the screen`); } finally { page.close(); }
  }
});

/** How far above level (deg) the way from the drawn joint `name` to the farthest joint below it points (a hand: to its longest finger). */
function rises(page: Awaited<ReturnType<typeof asleepPage>>, name: string, to?: string): number {
  const from = page.drawn(name)!.getWorldPosition(new Vector3()), far = new Vector3(), p = new Vector3();
  if (to) far.copy(page.drawn(to)!.getWorldPosition(p)).sub(from);
  else page.drawn(name)!.traverse(bone => { if (bone.getWorldPosition(p).sub(from).length() > far.length()) far.copy(p); });
  return far.lengthSq() ? Math.asin(far.normalize().y) * 180 / Math.PI : -90;
}
test('lying down nothing of her stands up in the air: no hand, no foot', seconds, async () => {
  for (const model of MODELS) for (const pose of BED_POSES.filter(p => BED_STYLES[p].kind === 'lie')) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first(pose) });
    try {
      settled(page); page.scene.updateMatrixWorld(true);
      for (const side of ['Left', 'Right'] as const) {
        const hand = rises(page, `wrist${side}`), shin = rises(page, `knee${side}`, `ankle${side}`);
        assert.ok(hand < 25, `${model} ${pose}: her ${side} hand points ${hand.toFixed(0)} deg up`);
        assert.ok(shin < 15, `${model} ${pose}: her ${side} shin points ${shin.toFixed(0)} deg up`);
      }
    } finally { page.close(); }
  }
});

test('in a skirt her thighs go as far as it goes with them, and its hem does not turn to you', seconds, async () => {
  for (const pose of BED_POSES.filter(p => BED_STYLES[p].kind === 'lie')) {
    const page = await asleepPage('Mumi', 'laptop', { depthM: 4.4, bed: first(pose) });
    try {
      settled(page); page.scene.updateMatrixWorld(true);
      const at = (name: string) => page.drawn(name)!.getWorldPosition(new Vector3()), hips = at('legLeft').add(at('legRight')).multiplyScalar(0.5), down = hips.clone().sub(at('lowerBody')).normalize(), toYou = page.camera.position.clone().sub(hips).normalize();
      for (const side of ['Left', 'Right']) { const thigh = at(`knee${side}`).sub(at(`leg${side}`)).normalize(), deg = Math.acos(thigh.dot(down)) * 180 / Math.PI, open = thigh.dot(toYou); assert.ok(deg < 72, `${pose} ${side}: ${deg.toFixed(0)} deg from the way her hips point`); assert.ok(open < 0.8 /* curled a little toward you since round 13, or she lay flat as a sheet; the hem was looked at */, `${pose} ${side}: ${open.toFixed(2)} toward you`); }
    } finally { page.close(); }
  }
});

test('lying down where she has to slide in from the side: no jump either', seconds, async () => {
  for (const pose of BED_POSES) { const r = await goesDown('Gene', first(pose), 4.1, 60, 24, 0.9); assert.equal(r.choice.split(':').at(-1), pose); assert.ok(r.moveMm < 2.5 && r.turnDeg < 1, `${pose}: ${r.moveMm.toFixed(2)} mm (${r.atMove}), ${r.turnDeg.toFixed(2)} deg`); }
});

test('lying down and leaning on the desk: no jump at 60 or 30 fps, either way to sleep', seconds, async () => {
  for (const [model, fps] of [['Gene', 60], ['Mumi', 30], ['One', 60], ['VRM', 30]] as const) for (const pose of BED_POSES) {
    const r = await goesDown(model, first(pose), 4.4, fps, 29), name = `${model} ${fps} fps ${pose}`;
    assert.equal(r.choice.split(':').at(-1), pose, name); assert.ok(r.progress > 1.95, `${name}: she is down (${r.progress.toFixed(2)})`);
    // Her own arm now puts her down (sleep-way-down.ts), a real movement: a step that is no jump is a quarter at twice the frames.
    assert.ok(r.moveMm < (fps === 60 ? 2.5 : 7), `${name}: ${r.moveMm.toFixed(2)} mm (${r.atMove})`);
    assert.ok(r.turnDeg < (fps === 60 ? 0.8 : 3), `${name}: ${r.turnDeg.toFixed(3)} deg (${r.atTurn})`);
  }
});

test('no order handed over (the switch is off): she goes down as before, in one of the two poses she had', seconds, async () => {
  const page = await asleepPage('Gene', 'laptop', { depthM: 4.4 });
  try { const parts = settled(page).choice.split(':'); assert.equal(parts.length, 2, parts.join(':')); } finally { page.close(); }
});

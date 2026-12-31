/**
 * I-308 sample 「她在全屏里怎么去睡」 (docs/claude/2026-12-24-sleepy-way.md): too sleepy to smile or to look wide-eyed; a yawn with her mouth, her lids and her
 * shoulders, no hand at her face (round 11); her fingers half curled asleep. On the page's own frame loop.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BED_POSES, setGoingToBedOn, type BedPose } from '../shared/mood';
import type { SleepyBody } from '../src/stage/sleepy-body';
import { buildHandRig } from '../src/initiative/hand-rig';
import { withSleepy } from '../src/unbound/window-mode/window-drift';
import { asleepPage, type AsleepModel } from './helpers/unbound-asleep-page';

after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
const seconds = { timeout: 600_000 }, FPS = 30;
type Page = Awaited<ReturnType<typeof asleepPage>>;
const layerOf = (page: Page) => (page.her.sleep.sleep as unknown as { sleepy: SleepyBody | null }).sleepy;
const first = (pose: BedPose): BedPose[] => [pose, ...BED_POSES.filter(p => p !== pose)];

test('too sleepy for it: her smile, smiling eyes and wide eyes go as she grows heavy, whatever else her face says stays', () => {
  const face = { softLids: 0.1, expr: { mouthSmile: 0.8, smileEyes: 0.5, surprise: 0.4, browUp: 0.6, mouthFrown: 0.3 } } as never, gates = { shows: true, speaking: false, rig: true } as never;
  const half = withSleepy(face, { lids: 0.6, yawn: 0, slack: 0.5, gates }), gone = withSleepy(face, { lids: 0.6, yawn: 0, slack: 1, gates });
  assert.ok(Math.abs(half.expr.mouthSmile! - 0.4) < 1e-9 && gone.expr.mouthSmile === 0 && gone.expr.smileEyes === 0 && gone.expr.surprise === 0 && gone.expr.browUp === 0);
  assert.ok((gone.expr as Record<string, number>).mouthFrown === 0.3 && gone.softLids === 0.6);
  assert.equal(withSleepy(face, { lids: 0, yawn: 0, slack: 0, gates }).expr.mouthSmile, 0.8, 'wide awake it is all there');
  assert.equal(withSleepy(face, { lids: 0.6, yawn: 0, slack: 1, gates: { shows: false, speaking: false, rig: true } as never }).expr.mouthSmile, 0.8, 'a face of hers that is not ours to write is left');
});

test('on her way her lids never open wide again; she yawns with her mouth, her lids and her shoulders, and no hand of hers comes near her face', seconds, async () => {
  setGoingToBedOn('way', true);
  for (const model of ['Gene', 'Mumi', 'One'] as AsleepModel[]) {
    const page = await asleepPage(model, 'laptop', { depthM: 2.1, bed: first('side') });
    try {
      for (let i = 0; i < FPS; i++) page.frame('awake', 1 / FPS);
      const at = (n: string) => page.drawn(n)!.getWorldPosition(new Vector3()), long = at('armLeft').distanceTo(at('elbowLeft')), rise = () => (at('armLeft').y + at('armRight').y) / 2 - at('upperBody2').y;
      let least = 1, seen = 0, wide = 0, shut = 1, before = 0, up = -Infinity, near = Infinity;
      for (let i = 0; i < FPS * 9; i++) {
        if (i === 60) { page.scene.updateMatrixWorld(true); before = rise(); (layerOf(page) as unknown as { yawn: number }).yawn = 0; } // whether she yawns is drawn; here she does
        const f = page.frame('falling-asleep', 1 / FPS), s = layerOf(page)?.state; if (f.progress > 0.02) break;
        page.scene.updateMatrixWorld(true); if (i > FPS * 2) least = Math.min(least, s!.lids);
        near = Math.min(near, ...['wristLeft', 'wristRight'].map(n => at(n).distanceTo(at('head')) / long)); wide = Math.max(wide, s!.mouth);
        if (s!.yawn > 0.95) { seen++; shut = Math.min(shut, s!.lids); up = Math.max(up, rise()); }
      }
      assert.ok(least > 0.55, `${model}: her lids open to ${least.toFixed(2)} at most`);
      assert.ok(seen > 15 && wide > 0.9 && shut > 0.9, `${model}: ${seen} frames, mouth ${wide.toFixed(2)}, lids ${shut.toFixed(2)}`);
      assert.ok(up - before > long * 0.02, `${model}: her shoulders come up with the breath (${((up - before) / long).toFixed(3)} of an upper arm)`);
      assert.ok(near > 1, `${model}: a hand within ${near.toFixed(2)} upper arms of her head`);
    } finally { page.close(); }
  }
});

test('asleep her fingers are half curled, neither straight nor a fist; a body without finger bones is no trouble', seconds, async () => {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  for (const model of ['Gene', 'Mumi', 'One', 'VRM'] as AsleepModel[]) for (const pose of BED_POSES) {
    const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: first(pose) });
    try {
      const mesh = (page.her.sleep.sleep as unknown as { rigCache: { rig: { mesh: never } } }), bent = () => (['left', 'right'] as const).map(side => { const joints = buildHandRig(mesh.rigCache.rig.mesh, { side })?.joints.filter(j => j.finger !== 'thumb') ?? []; return joints.map(j => 2 * Math.acos(Math.min(1, Math.abs(j.bone.quaternion.w))) * 180 / Math.PI); });
      for (let i = 0; i < 20; i++) page.frame('asleep', 1 / FPS);
      for (const joints of bent()) if (joints.length) { const mean = joints.reduce((a, b) => a + b) / joints.length; const [least, most] = pose === 'desk' ? [4, 25] : [8, 45] /* the hand on the floor lies flat on it: round 13 */; assert.ok(mean > least && mean < most && Math.max(...joints) < 75, `${model} ${pose}: her fingers ${mean.toFixed(0)} deg a joint, ${Math.max(...joints).toFixed(0)} at most`); }
    } finally { page.close(); }
  }
});

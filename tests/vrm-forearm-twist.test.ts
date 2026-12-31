// Round 8 (docs/claude/2026-12-09-akimbo-round8.md): a model without 手捩 (a VRM) shows the hand's turn about the forearm half on its
// lower arm, half at the wrist (src/unbound/model/twist-share.ts, wired in body-transfer.ts). All on the hand wrung the wrist's skin thin
// and, on the fourth model's hands-on-hips (a 100-120 degree turn), pushed the hand's skin out through her fitted cuff.
//  - twistShare: the share of a turn's own twist about a line, read the short way round, its swing ignored;
//  - near half a turn the share eases to none, so the forearm never flips from +90 to -90 degrees as the twist passes 180 (AKIMBO8 F45);
//  - on the synthetic VRM, each arm: 手捩 turned 100 degrees shows 50 on the lower arm and 50 at the wrist, the hand ends where it would
//    with the same turn on the wrist (which the lower arm does not share), and the elbow, the wrist and the fingers are where they were;
//  - both arms at once, each about its own posed forearm line with its own turn (AKIMBO8 F47: a left-arm-only test let the right arm
//    use the left arm's line).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3, type Bone } from 'three';
import { TWIST_SHARE, twistShare } from '../src/unbound/model/twist-share';
import type { StandardBody } from '../src/unbound/model/standard-body';
import { syntheticStandardBody } from './helpers/unbound-vrm';

const DEG = Math.PI / 180;
const twistAbout = (q: Quaternion, axis: Vector3) => {
  let dot = q.x * axis.x + q.y * axis.y + q.z * axis.z, w = q.w;
  if (w < 0) { dot = -dot; w = -w; }
  return 2 * Math.atan2(dot, w) / DEG;
};
const angleOf = (q: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w))) / DEG;

test('twistShare: a share of the turn about the line, its swing left out, read the short way round', () => {
  const axis = new Vector3(1, 2, -0.5).normalize(), side = new Vector3().crossVectors(axis, new Vector3(0, 0, 1)).normalize();
  const turn = (deg: number) => new Quaternion().setFromAxisAngle(axis, deg * DEG);
  const out = new Quaternion();
  assert.ok(Math.abs(twistAbout(twistShare(turn(100), axis, 0.5, out), axis) - 50) < 1e-6);
  // A swing across the line does not count: a twist of 80 under a 40 degree swing still gives 40 at half.
  const swung = new Quaternion().setFromAxisAngle(side, 40 * DEG).multiply(turn(80));
  assert.ok(Math.abs(twistAbout(twistShare(swung, axis, 0.5, out), axis) - 40) < 1e-6, `${twistAbout(out, axis)}`);
  assert.ok(Math.abs(twistAbout(twistShare(new Quaternion().setFromAxisAngle(side, 60 * DEG), axis, 0.5, out), axis)) < 1e-6);
  // 260 degrees one way is 100 the other: half of it is -50, never +130.
  assert.ok(Math.abs(twistAbout(twistShare(turn(260), axis, 0.5, out), axis) + 50) < 1e-6, `${twistAbout(out, axis)}`);
  // The result is a turn about the line only.
  const v = side.clone().applyQuaternion(twistShare(swung, axis, 0.5, out));
  assert.ok(Math.abs(v.dot(axis)) < 1e-9);
});

test('twistShare: the plain half up to `full`, then continuous through half a turn (no flip of the forearm at 180 degrees)', () => {
  const axis = new Vector3(0.3, -1, 0.2).normalize();
  const turn = (deg: number) => new Quaternion().setFromAxisAngle(axis, deg * DEG);
  const shareOf = (deg: number) => twistShare(turn(deg), axis, TWIST_SHARE.wrist, new Quaternion());
  // Every twist the bundled motions reach (128 degrees at most) and up to `full` shows the plain half, either way round.
  for (let deg = -TWIST_SHARE.full / DEG; deg <= TWIST_SHARE.full / DEG + 1e-9; deg += 5) {
    assert.ok(Math.abs(twistAbout(shareOf(deg), axis) - deg / 2) < 1e-6, `${deg}: ${twistAbout(shareOf(deg), axis)}`);
  }
  // Through 180 degrees (178 -> 182 is one frame of a quick wrist roll at 10 fps): the forearm's share moves by little, not 180.
  let worst = 0, most = 0;
  for (let deg = 120; deg <= 240; deg += 0.25) {
    worst = Math.max(worst, angleOf(shareOf(deg).clone().invert().multiply(shareOf(deg + 0.25))));
    most = Math.max(most, Math.abs(twistAbout(shareOf(deg), axis)));
  }
  assert.ok(worst < 1, `the forearm's share jumped ${worst.toFixed(2)} degrees between two twists 0.25 degrees apart`);
  assert.ok(Math.abs(twistAbout(shareOf(180), axis)) < 1e-6, 'at half a turn the wrist carries it all');
  // The forearm never takes much more than the plain half of `full`.
  assert.ok(most < TWIST_SHARE.full / DEG / 2 + 1, `the forearm took ${most.toFixed(2)} degrees`);
});

const SIDES = [
  { side: 'left', twist: '左手捩', wrist: '左手首', elbow: '左ひじ', lower: 'elbowLeft', hand: 'wristLeft' },
  { side: 'right', twist: '右手捩', wrist: '右手首', elbow: '右ひじ', lower: 'elbowRight', hand: 'wristRight' },
] as const;

for (const s of SIDES) {
  test(`a VRM shows 手捩 half on its ${s.side} lower arm, half at the wrist; the hand, the elbow and the fingers end where they would`, async () => {
    assert.equal(TWIST_SHARE.wrist, 0.5);
    const shown = async (on: string) => {
      const body = await syntheticStandardBody();
      try {
        const bones = body.mesh.skeleton.bones, by = (name: string) => bones.find(b => b.name === name)!;
        const twistPart = by(s.twist), line = by(s.wrist).position.clone().normalize();
        by(s.elbow).quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 50 * DEG);
        by(on).quaternion.setFromAxisAngle(line, 100 * DEG);
        assert.ok(twistPart.position.lengthSq() > 0);
        body.present();
        body.mesh.updateMatrixWorld(true);
        const lower = body.model.bone(s.lower)! as Bone, hand = body.model.bone(s.hand)! as Bone;
        const handLine = hand.position.clone().normalize();
        return {
          handTwist: twistAbout(hand.quaternion, handLine),
          handWorld: hand.getWorldQuaternion(new Quaternion()),
          points: [lower, hand, ...hand.children].map(b => b.getWorldPosition(new Vector3())),
          lowerWorld: lower.getWorldQuaternion(new Quaternion()),
        };
      } finally { body.dispose(); }
    };
    const onTwist = await shown(s.twist), onWrist = await shown(s.wrist);
    // At the wrist: the whole turn when it is the wrist's own, half when it is 手捩's.
    assert.ok(Math.abs(onWrist.handTwist - 100) < 1, `wrist's own turn at the wrist ${onWrist.handTwist.toFixed(2)}`);
    assert.ok(Math.abs(onTwist.handTwist - 50) < 1, `手捩's turn at the wrist ${onTwist.handTwist.toFixed(2)}`);
    // The lower arm turned the other half about its own line: 50 degrees from where it is without it.
    const lowerTurn = angleOf(onWrist.lowerWorld.clone().invert().multiply(onTwist.lowerWorld));
    assert.ok(Math.abs(lowerTurn - 50) < 1, `lower arm turned ${lowerTurn.toFixed(2)}`);
    // The hand's world turn and every joint (elbow, wrist, finger roots) unchanged.
    assert.ok(onTwist.handWorld.angleTo(onWrist.handWorld) < 1e-4, `hand ${onTwist.handWorld.angleTo(onWrist.handWorld)}`);
    onTwist.points.forEach((p, i) => assert.ok(p.distanceTo(onWrist.points[i]) < 1e-5, `point ${i} moved ${p.distanceTo(onWrist.points[i])}`));
  });
}

/** Turn both arms' 手捩 at once (`left`, `right` degrees about their own lines); each lower arm's added world turn and its posed line. */
function bothShared(body: StandardBody, left: number, right: number) {
  const bones = body.mesh.skeleton.bones, by = (name: string) => bones.find(b => b.name === name)!;
  const arms = SIDES.map(s => ({ side: s.side, twist: by(s.twist), wrist: by(s.wrist), elbow: by(s.elbow), lower: body.model.bone(s.lower) as Bone }));
  for (const a of arms) a.twist.quaternion.identity();
  body.present(); body.mesh.updateMatrixWorld(true);
  const rest = arms.map(a => a.lower.getWorldQuaternion(new Quaternion()));
  arms.forEach((a, i) => a.twist.quaternion.setFromAxisAngle(a.wrist.position.clone().normalize(), (i ? right : left) * DEG));
  body.present(); body.mesh.updateMatrixWorld(true);
  return arms.map((a, i) => {
    const added = a.lower.getWorldQuaternion(new Quaternion()).multiply(rest[i].clone().invert());
    const line = a.wrist.getWorldPosition(new Vector3()).sub(a.elbow.getWorldPosition(new Vector3())).normalize();
    const axis = new Vector3(added.x, added.y, added.z);
    // Signed about the posed line: + when the lower arm turned the way 手捩 did.
    return { side: a.side, turned: angleOf(added) * Math.sign(axis.dot(line) * (added.w < 0 ? -1 : 1)), axis: axis.normalize(), line };
  });
}

test('both arms at once take their own share about their own posed forearm line (AKIMBO8 F47)', async () => {
  const body = await syntheticStandardBody();
  try {
    const [left, right] = bothShared(body, 100, 60);
    assert.ok(Math.abs(left.turned - 50) < 1, `left lower arm turned ${left.turned.toFixed(2)} degrees (half of 100)`);
    assert.ok(Math.abs(right.turned - 30) < 1, `right lower arm turned ${right.turned.toFixed(2)} degrees (half of 60)`);
    for (const s of [left, right]) {
      const error = Math.min(s.axis.angleTo(s.line), s.axis.angleTo(s.line.clone().negate())) / DEG;
      assert.ok(error < 0.01, `${s.side}: the share turns about ${s.axis.toArray().map(x => x.toFixed(3))}, not the posed forearm line`);
    }
  } finally { body.dispose(); }
});

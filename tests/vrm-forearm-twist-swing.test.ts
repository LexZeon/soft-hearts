// AKIMBO9: the share near half a turn must stay a function of the *twist* alone. A quaternion with a residual swing (the standard skeleton's
// twist bone is not exactly a pure twist: motion retargeting leaves up to 0.84 degrees) reads the same twist, and the ease's threshold must
// not count the swing either. A test with only pure twists cannot see a threshold that uses the whole rotation (2·acos|w|), because on a
// pure twist the two are equal; with a 90 degree swing and a 150 degree twist the whole turn is 158.9 degrees and that wrong threshold
// eases the share to 40.56 degrees instead of 63.28.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { TWIST_SHARE, twistShare } from '../src/unbound/model/twist-share';

const DEG = Math.PI / 180;
const twistAbout = (q: Quaternion, axis: Vector3) => {
  let dot = q.x * axis.x + q.y * axis.y + q.z * axis.z, w = q.w;
  if (w < 0) { dot = -dot; w = -w; }
  return 2 * Math.atan2(dot, w) / DEG;
};
const angleOf = (q: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w))) / DEG;

const axis = new Vector3(0.3, -1, 0.2).normalize();
const side = new Vector3().crossVectors(axis, new Vector3(0, 0, 1)).normalize();
/** A twist of `twist` about `axis`, with a `swing` about a line square to it, in front of it (as a residual swing comes). */
const pose = (twist: number, swing: number) => new Quaternion().setFromAxisAngle(side, swing * DEG)
  .multiply(new Quaternion().setFromAxisAngle(axis, twist * DEG));
const shareOf = (local: Quaternion) => twistShare(local, axis, TWIST_SHARE.wrist, new Quaternion());

test('a swing does not move the share, in the eased band or outside it', () => {
  // The eased band first, with a big swing: there a threshold on the whole turn (not the twist) disagrees most.
  for (const twist of [150, 160, 170, 179, 180, 181, 190, 141.9, 130, 100, -100, -141.9, -150, -170, -179, -180, -181, -190]) {
    // Pure twist: the reference (the plain half up to `full`, the ease after it).
    const want = twistAbout(shareOf(pose(twist, 0)), axis);
    for (const swing of [90, 60, 30, 120, 170, 5, 0]) {
      const got = twistAbout(shareOf(pose(twist, swing)), axis);
      assert.ok(Math.abs(got - want) < 1e-6, `twist ${twist}, swing ${swing}: the share is ${got.toFixed(3)} degrees, not ${want.toFixed(3)}`);
    }
  }
});

test('the share is continuous through half a turn with a swing, both ways round', () => {
  for (const swing of [0, 5, 30, 60, 90]) {
    for (const [from, to] of [[100, 260], [-260, -100]] as const) {
      let worst = 0, at = 0;
      for (let twist = from; twist <= to; twist += 0.25) {
        const a = shareOf(pose(twist, swing)), b = shareOf(pose(twist + 0.25, swing));
        const d = angleOf(a.clone().invert().multiply(b));
        if (d > worst) { worst = d; at = twist; }
      }
      assert.ok(worst < 1, `swing ${swing}, twist ${from} to ${to}: the share jumped ${worst.toFixed(2)} degrees at ${at.toFixed(2)}`);
    }
  }
});

test('at exactly half a turn a swing changes nothing, and both quaternion signs of the same pose agree', () => {
  for (const swing of [0, 30, 90, 180]) {
    const q = pose(180, swing), minus = new Quaternion(-q.x, -q.y, -q.z, -q.w);
    assert.ok(angleOf(shareOf(q)) < 1e-6, `swing ${swing}: the forearm turns ${angleOf(shareOf(q)).toFixed(3)} degrees at half a turn`);
    assert.ok(angleOf(shareOf(minus)) < 1e-6, `swing ${swing}: -q is the same pose and the forearm turns ${angleOf(shareOf(minus)).toFixed(3)} degrees`);
  }
});

test('the eased band still leaves the share under half of `full` plus a degree, with a swing', () => {
  let most = 0;
  for (let twist = 120; twist <= 240; twist += 0.25) for (const swing of [0, 30, 60, 90]) {
    most = Math.max(most, Math.abs(twistAbout(shareOf(pose(twist, swing)), axis)));
  }
  assert.ok(most < TWIST_SHARE.full / DEG / 2 + 1, `the forearm took ${most.toFixed(2)} degrees`);
});

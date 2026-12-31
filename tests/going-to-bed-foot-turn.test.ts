/**
 * Her feet as she kneels to go to sleep and as she gets up again (docs/claude/2026-12-30-foot-turn.md): each goes from toes ahead of her to toes
 * behind her, and back. It went right round in a frame or two (62 to 108 degrees). Measured on the drawn ankles in the page's own frame loop, at 60 and
 * 30 frames a second and with uneven frames, every bundled model and a made-up VRM; how fast is counted per thirtieth of a second, between standing and kneeling.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion, Vector3, type Bone } from 'three';
import { setGoingToBedOn } from '../shared/behaviors/going-to-bed/knobs';
import { feetOnFloor } from '../src/stage/sleep-feet';
import { asleepPage } from './helpers/unbound-asleep-page';

const DEG = 180 / Math.PI, UNEVEN = [0.6, 1, 1, 1.9, 0.8, 1.1];
/** Frame times: even ones, or a busy computer's (once in 45 a long one). */
const PACES: Record<string, (n: number) => number> = { '60 a second': () => 1 / 60, '30 a second': () => 1 / 30, 'uneven frames': n => (n % 45 === 44 ? 4 : UNEVEN[n % 6]!) / 30 };
const shown = async (model: 'Gene' | 'Mumi' | 'One' | 'VRM', then: (page: Awaited<ReturnType<typeof asleepPage>>) => void) => {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true); const page = await asleepPage(model, 'laptop', { depthM: 4.4, bed: ['side', 'desk'] });
  try { then(page); } finally { page.close(); setGoingToBedOn('way', null); setGoingToBedOn('night', null); }
};
for (const model of ['Gene', 'Mumi', 'One', 'VRM'] as const) for (const [pace, frame] of Object.entries(PACES)) test(`${model}, ${pace}: no foot whips round as she kneels or gets up`, async () => shown(model, page => {
  const feet = ['ankleLeft', 'ankleRight'].map(n => page.drawn(n)!), was = feet.map(() => new Quaternion()), q = new Quaternion(); let most = 0, where = '', n = 0, deep = 0;
  const run = (phase: 'awake' | 'falling-asleep', s: number) => { for (let left = s; left > 0; n++) { const dt = frame(n), f = page.frame(phase, dt); left -= dt; deep = Math.max(deep, f.progress); page.scene.updateMatrixWorld(true);
    feet.forEach((b, k) => { b.getWorldQuaternion(q); const d = q.angleTo(was[k]!) * DEG / (dt * 30); if (n > 5 && f.progress < 1 && d > most) { most = d; where = `${b.name} ${phase} p ${f.progress.toFixed(3)}`; } was[k]!.copy(q); }); } };
  run('awake', 2); run('falling-asleep', 9); run('awake', 14);
  assert.ok(deep > 1, `she went down on her knees (${deep.toFixed(2)})`);
  assert.ok(most < 10, `${most.toFixed(1)} degrees in a thirtieth of a second (${where})`);
}));
test('the foot layer alone: tipped a degree further, over toes straight down, a foot comes out a few degrees further, on its toes, its heel up', async () => shown('Gene', page => {
  for (let i = 0; i < 60; i++) page.frame('falling-asleep', 1 / 60);
  const rig = (page.her.sleep.sleep as unknown as { rigCache: { rig: Parameters<typeof feetOnFloor>[0] } }).rigCache.rig, floor = rig.mesh.localToWorld(new Vector3(0, rig.floorY, 0)).y;
  for (const side of ['Left', 'Right'] as const) {
    const { bone, rest } = rig.bones[rig.slot[`ankle${side}`]!]!, own = bone.quaternion.clone(), was = new Quaternion(), q = new Quaternion(), size = rig.mesh.getWorldScale(new Vector3()).x, kept = new Map<Bone, Quaternion>(), hip = rig.bones[rig.slot[`leg${side}`]!]!.bone, high = bone.getWorldPosition(new Vector3()).y; let most = 0, at = 0, low = 0, out = 0, rose = 0, stood = 0;
    const layer = (progress: number) => { feetOnFloor(rig, progress, b => { if (!kept.has(b)) kept.set(b, b.quaternion.clone()); }); hip.updateWorldMatrix(true, true); }, back = () => { kept.forEach((v, b) => b.quaternion.copy(v)); kept.clear(); bone.quaternion.copy(own); hip.updateWorldMatrix(true, true); };
    for (let a = 0; a <= 130; a++) {
      back(); bone.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), a / DEG)); bone.updateWorldMatrix(true, true); layer(0.4); bone.getWorldQuaternion(q); const y = bone.getWorldPosition(new Vector3()).y; rose = Math.max(rose, (y - high) / size / rig.height); stood = Math.max(stood, ((y - floor) / size - rest.y + rig.floorY) / rig.height);
      const d = q.angleTo(was) * DEG; if (a && d > most) { most = d; at = a; } was.copy(q);
      const toes = new Vector3(0, rig.floorY - rest.y, rig.height * 0.112).applyQuaternion(q).multiplyScalar(size); low = Math.max(low, floor - bone.getWorldPosition(new Vector3()).y - toes.y);
      out = Math.max(out, toes.x * (side === 'Left' ? 1 : -1) / toes.length());
    }
    // On her heels, and from there lying down, nothing swings out any more.
    back(); bone.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 50 / DEG)); bone.updateWorldMatrix(true, true); const aside = () => { const v = new Vector3(0, rig.floorY - rest.y, rig.height * 0.112).applyQuaternion(bone.getWorldQuaternion(q)); return Math.atan2(v.x, v.z) * DEG; }, before = aside(); layer(1); const later = aside(), up = (bone.getWorldPosition(new Vector3()).y - high) / size / rig.height; back();
    assert.ok(Math.abs(later - before) < 1, `${side}: once she kneels it is only turned up (heading ${before.toFixed(1)} to ${later.toFixed(1)} degrees)`);
    assert.ok(most < 5, `${side}: ${most.toFixed(1)} degrees for one, at ${at}`);
    assert.ok(low < rig.height * size * 0.004, `${side}: toes ${(low / rig.height / size * 160).toFixed(1)} cm (of 160) in the floor`);
    assert.ok(out > 0.2, `${side}: they go round on the outside, clear of her other foot (${out.toFixed(2)})`);
    assert.ok(out < 0.75, `${side}: her foot never lies straight across, as if sprained (${out.toFixed(2)})`);
    assert.ok(rose > 0.01, `${side}: her heel comes up (${rose.toFixed(3)} of her height)`); assert.ok(stood < 0.037, `${side}: no kick: hardly higher than she stands (${stood.toFixed(3)})`); assert.ok(Math.abs(up) < 1e-4, `${side}: and no more once she kneels (${up.toFixed(4)})`);
  }
}));

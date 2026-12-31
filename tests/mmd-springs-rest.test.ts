// I-318: a guessed string at rest keeps still (src/stage/mmd-spring/, src/stage/vrm-spring/): on her shoulder, on a desk. Found in the real app, asleep.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Euler, Matrix4, Quaternion, Vector3, type SkinnedMesh } from 'three';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { slotBones } from '../src/stage/part-picks';
import { MmdSprings } from '../src/stage/mmd-spring/mmd-springs';
import { restHairOn } from '../src/stage/vrm-spring/hair-rest';
import { looseModel, strand } from './helpers/loose-model';
import { loadPublicGeneForTargets } from './public-gene-fixture';

const DEG = 180 / Math.PI, hair = (strength: number) => normalizeModelPhysicsSettings({ hair: { enabled: true, strength } });

for (const fps of [60, 30]) test(`hair lying on her keeps still while she does, though her frames come a little early or late (${fps} fps)`, async t => {
  // Frames of exactly 1/60 s never showed it: where a lock came to rest hung on how the frame was cut into steps, so it shook by two degrees every frame.
  const gene = await loadPublicGeneForTargets(), mesh = gene.mesh as SkinnedMesh; t.after(gene.close); Object.assign(mesh.geometry.userData.MMD, { rigidBodies: [], constraints: [] });
  const s = MmdSprings.of(mesh)!; t.after(() => s.dispose()); s.configure(hair(0.65));
  const slots = slotBones(mesh.skeleton.bones), turned = [slots.get('head')!, slots.get('neck')!].map(bone => ({ bone, rest: bone.quaternion.clone() })), joints = s.rig.chains.flatMap(c => c.joints), full = new Quaternion(), to = new Quaternion();
  let worst = 0, where = '';
  for (const [pitch, roll, yaw] of [[20, 60, 60], [40, 30, 30], [60, 0, 30], [60, -30, -60], [20, 60, 0], [40, 60, 30]]) { // held so that a lock leans on her
    full.setFromEuler(new Euler(pitch / DEG / 2, yaw / DEG / 2, roll / DEG / 2)); const was = joints.map(j => j.bone.quaternion.clone()), moved = joints.map(() => 0);
    for (let i = 0; i < 4 * fps; i++) {
      s.restore(); for (const { bone, rest } of turned) bone.quaternion.copy(rest).slerp(to.copy(rest).multiply(full), Math.min(1, i / fps)); mesh.updateMatrixWorld(true); s.frame((i % 3 ? 0.99 : 1.03) / fps); mesh.updateMatrixWorld(true);
      joints.forEach((j, k) => { if (i >= 3.5 * fps) moved[k] += j.bone.quaternion.angleTo(was[k]) * DEG; was[k].copy(j.bone.quaternion); });
    }
    moved.forEach((sum, k) => { if (sum > worst) { worst = sum; where = `${joints[k].bone.name} at ${pitch}/${roll}/${yaw}`; } });
  }
  assert.ok(worst < 4, `held still for three seconds, in the next half it still travels ${worst.toFixed(1)} degrees (${where})`);
});

test('asleep on a desk: her lock bends as she breathes, a little at a time, and does not buckle', async t => {
  const m = await looseModel([...strand('後髪', '頭', [0, 19, 1.4], [0, -0.9, 0], 5)]), s = MmdSprings.of(m.mesh)!; t.after(m.close); t.after(() => s.dispose()); s.configure(hair(1));
  const last = s.rig.chains[0].joints.at(-1)!, tail = last.bone.localToWorld(last.axis.clone().multiplyScalar(last.length * s.rig.unit)), matrix = new Matrix4().makeTranslation(tail.x, tail.y - 0.25, tail.z);
  restHairOn(m.mesh, [{ matrix, inverse: matrix.clone().invert(), halfX: 10, halfZ: 10, top: 0 }]);
  const joints = s.rig.chains[0].joints, was = joints.map(j => j.bone.quaternion.clone()); let most = 0, bent = 0;
  const rest = new Quaternion();
  for (let i = 1; i <= 13 * 60; i++) {
    s.restore(); m.mesh.position.y = -0.45 + 0.45 * Math.cos(i / 60 * 1.3); m.mesh.updateMatrixWorld(true); s.frame(1 / 60); m.mesh.updateMatrixWorld(true);
    joints.forEach((j, k) => { if (i > 180) { most = Math.max(most, j.bone.quaternion.angleTo(was[k]) * DEG); bent = Math.max(bent, j.bone.quaternion.angleTo(rest) * DEG); } was[k].copy(j.bone.quaternion); });
  }
  assert.ok(bent > 15, `it does lie over: ${bent.toFixed(1)}`); assert.ok(most < 1, `${most.toFixed(2)} degrees in one frame`);
});

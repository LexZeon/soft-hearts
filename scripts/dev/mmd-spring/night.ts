// I-318 meets I-308: a model that came without physics goes to bed in full screen (backing off, kneeling, on her side or at the desk, asleep, up again)
// with her hair and skirt on the guessed springs, on the page's own frame loop; the frames come a little early and late, as they do in the app.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/mmd-spring/night.ts gene|mumi side|desk stiff|spring|own|off fps|uneven [strength]
//   stiff: no physics and no springs; own: the file's own physics, switched on; off: the same as it ships, her hair physics off
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { setGoingToBedOn } from '../../../shared/behaviors/going-to-bed/knobs';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { MmdSprings } from '../../../src/stage/mmd-spring/mmd-springs';
import { LocalModelPhysics } from '../../../src/stage/model-physics';
import { hairSurfaces } from '../../../src/stage/vrm-spring/hair-rest';
import { nearestOnSegment } from '../../../src/stage/vrm-spring/body-colliders';
import { loadAmmoForTests } from '../../../tests/helpers/ammo-node';
import { asleepPage } from '../../../tests/helpers/unbound-asleep-page';
import { takePhysicsOut } from './scene';
import { clothTopOf, settle } from '../../../src/stage/sleep-cloth-top';
import type { SleepRig } from '../../../src/stage/sleep-postures';

const DEG = 180 / Math.PI;
/** Largest turn of a bone in one frame, the largest step no steady motion explains, and in still sleep the most any one travels in a second. */
export interface Stage { turn: number; at: string; paced: number; jolt: number; joltAt: string }
/** Frames of a busy computer, in 30ths of a second, and once in 45 a hitch of 133 ms. `paced`: a turn on a frame longer than a 30th counted by the 30th. */
const UNEVEN = [0.6, 1, 1, 1.9, 0.8, 1.1], frameOf = (fps: number, i: number) => fps ? (i % 3 ? 0.99 : 1.02) / fps : (i % 45 === 44 ? 4 : UNEVEN[i % 6]) / 30;
export async function night(kind: 'Gene' | 'Mumi', pose: 'side' | 'desk', way: 'stiff' | 'spring' | 'own' | 'off', pace: number | 'uneven', strength = 0.65, downS = 20) {
  const fps = pace === 'uneven' ? 30 : pace;
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  let measured!: MmdSprings; const S = normalizeModelPhysicsSettings({ hair: { enabled: true, strength }, chest: { enabled: false, strength: 1 }, quality: 'standard' });
  const page = await asleepPage(kind, 'laptop', { depthM: 4.4, bed: [pose, 'side'], dress: mesh => { if (way !== 'own' && way !== 'off') takePhysicsOut(mesh); } }), mesh = page.figure.mesh as SkinnedMesh;
  const mmd = mesh.geometry.userData.MMD as { rigidBodies: unknown[]; constraints: unknown[] }, kept = { ...mmd }; takePhysicsOut(mesh); measured = MmdSprings.of(mesh)!; Object.assign(mmd, { rigidBodies: kept.rigidBodies, constraints: kept.constraints });
  if (way === 'spring') { measured.configure(S); page.figure.attachPhysics(measured as never); } else if (way === 'own') page.figure.attachPhysics(new LocalModelPhysics(mesh, await loadAmmoForTests(), S));
  const rig = measured.rig; if (way !== 'spring') measured.dispose();
  const joints = rig.chains.flatMap((chain, c) => chain.joints.map((joint, k) => ({ joint, k, hair: chain.fromHead, c }))), was = joints.map(j => j.joint.bone.quaternion.clone()), before = was.map(q => q.clone());
  // Drawn points that hang on these bones.
  const own = new Map<Bone, number>(joints.map(({ joint }, i) => [joint.bone, i])), si = mesh.geometry.getAttribute('skinIndex'), sw = mesh.geometry.getAttribute('skinWeight'), points: { v: number; j: number }[] = [];
  for (let v = 0; v < si.count; v++) { let best = 0; for (let k = 1; k < 4; k++) if (sw.getComponent(v, k) > sw.getComponent(v, best)) best = k; const j = own.get(mesh.skeleton.bones[si.getComponent(v, best)]); if (j !== undefined) points.push({ v, j }); }
  const some = points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 2500)) === 0), p = new Vector3(), a = new Vector3(), b = new Vector3(), n = new Vector3(), q = new Quaternion(), l = new Quaternion();
  const stages: Record<string, Stage & { inHead: number; inHeadAt: string; under: number; underAt: string; inArm: number }> = {}, still = joints.map(() => 0); let stillMost = 0, stillAt = '', t = 0, frame = 0, choice = '', ms = 0;
  const cm = 100 / rig.unit;
  const run = (name: string, phase: 'awake' | 'falling-asleep' | 'asleep', seconds: number) => {
    const s = stages[name] ??= { turn: 0, at: '', paced: 0, jolt: 0, joltAt: '', inHead: 0, inHeadAt: '', under: 0, underAt: '', inArm: 0 };
    for (let i = 0; i < seconds * fps; i++) {
      const dt = frameOf(pace === 'uneven' ? 0 : fps, frame++); t += dt; const at0 = performance.now(), f = page.frame(phase, dt); ms += performance.now() - at0; if (phase === 'asleep') choice = f.choice; page.scene.updateMatrixWorld(true);
      joints.forEach(({ joint }, k) => { const now = joint.bone.quaternion, turn = now.angleTo(was[k]) * DEG; s.paced = Math.max(s.paced, turn / Math.max(1, dt * 30)); if (turn > s.turn) { s.turn = turn; s.at = `${joint.bone.name} ${t.toFixed(1)}s`; }
        q.copy(now).multiply(l.copy(was[k]).invert()); const jolt = q.angleTo(l.copy(was[k]).multiply(before[k].invert())) * DEG; if (frame > 3 && jolt > s.jolt) { s.jolt = jolt; s.joltAt = `${joint.bone.name} ${t.toFixed(1)}s`; }
        before[k].copy(was[k]); was[k].copy(now); if (name === 'asleep') { still[k] += turn; } });
      if (name === 'asleep' && (i + 1) % fps === 0) { still.forEach((sum, k) => { if (i > 3 * fps && sum > stillMost) { stillMost = sum; stillAt = `${joints[k].joint.bone.name} ${t.toFixed(0)}s`; } }); still.fill(0); }
      if (i % Math.max(1, Math.round(fps / 6)) === 0) {
        const lying = hairSurfaces(mesh), body = (page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig } | null }).rigCache?.rig, top = body && clothTopOf(body), hem = top?.hem(mesh), legs = top?.settling; mesh.skeleton.update();
        for (const { v, j } of some) { p.copy(mesh.getVertexPosition(v, n)).applyMatrix4(mesh.matrixWorld); if (hem && legs && !joints[j].hair) settle(p, hem.getX(v), hem.getY(v), hem.getW(v), legs);
          let deep = -p.y; if (joints[j].hair) for (const o of lying) { a.copy(p).applyMatrix4(o.inverse); b.setFromMatrixPosition(joints[j].joint.bone.matrixWorld).applyMatrix4(o.inverse); if (Math.abs(a.x) < o.halfX && Math.abs(a.z) < o.halfZ && b.y > o.top) deep = Math.max(deep, (o.top - a.y) * o.matrix.getMaxScaleOnAxis()); }
          if (deep * cm > s.under) { s.under = deep * cm; s.underAt = `${joints[j].joint.bone.name} ${t.toFixed(1)}s`; } }
        for (const { joint, hair } of joints) { if (!hair) continue; p.copy(joint.axis).multiplyScalar(joint.length * rig.unit).applyMatrix4(joint.bone.matrixWorld);
          for (const { index, reach } of joint.colliders) { const c = rig.colliders[index]; a.copy(c.offset).applyMatrix4(c.bone.matrixWorld); if (c.tail) b.copy(c.tail).applyMatrix4(c.bone.matrixWorld); nearestOnSegment(p, a, c.tail ? b : null, n);
            const d = (Math.min(c.radiusM, reach ?? c.radiusM) * rig.unit - p.distanceTo(n)) * cm, arm = /腕|ひじ|手/.test(c.bone.name); if (arm) s.inArm = Math.max(s.inArm, d); else if (d > s.inHead) { s.inHead = d; s.inHeadAt = `${joint.bone.name} in ${c.bone.name} ${t.toFixed(1)}s`; } } }
      }
    }
  };
  run('awake', 'awake', 1); run('to bed', 'falling-asleep', downS); run('asleep', 'asleep', 10); run('up', 'awake', 9); page.close();
  return { choice, stages, stillMost, stillAt, msPerFrame: ms / frame };
}
if (process.argv[2]) {
  const [who, pose, way, fps, strength] = process.argv.slice(2), r = await night(who === 'mumi' ? 'Mumi' : 'Gene', pose as 'side', way as 'spring', fps === 'uneven' ? fps : Number(fps ?? 30), Number(strength ?? 0.65));
  console.log(`${who} ${pose} ${way} ${fps} fps: ${r.choice}, asleep the most any bone travels in a second ${r.stillMost.toFixed(1)}° (${r.stillAt}); ${r.msPerFrame.toFixed(1)} ms a frame`);
  for (const [name, s] of Object.entries(r.stages)) console.log(`  ${name.padEnd(7)} turn ${s.turn.toFixed(1)}° (${s.at})${fps === 'uneven' ? `, by the 30th ${s.paced.toFixed(1)}°` : ''} | jolt ${s.jolt.toFixed(1)}° (${s.joltAt}) | in her ${s.inHead.toFixed(1)} cm (${s.inHeadAt}) arm ${s.inArm.toFixed(1)} | drawn under floor/pillow/desk ${s.under.toFixed(1)} cm (${s.underAt})`);
  process.exit(0);
}

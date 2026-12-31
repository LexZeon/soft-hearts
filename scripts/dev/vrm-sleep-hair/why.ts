// What makes a VRM's long hair flap as she sleeps: the same night with one thing taken away (docs/claude/2026-12-30-vrm-sleep-hair.md).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/vrm-sleep-hair/why.ts <file.vrm | one> side|lie own|off fps none added things [flat bodies filed]
//   added: our own body colliders; filed: the file's; bodies: both; things: the pillow and the floor; flat: the sheet laid level.
import { readFileSync } from 'node:fs';
import { setGoingToBedOn } from '../../../shared/behaviors/going-to-bed/knobs';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { isOld, onlyTheOld } from './old-ways';
import { asleepPage } from '../../../tests/helpers/unbound-asleep-page';
const [file, pose, way, fps, ...without] = process.argv.slice(2);
const old = isOld(pose); if (isOld(pose)) onlyTheOld(pose);
for (const drop of without) { setGoingToBedOn('way', !old); setGoingToBedOn('night', !old);
  const page = await asleepPage(file === 'one' ? 'One' : new Uint8Array(readFileSync(file)), 'laptop', { depthM: 4.4, ...(old ? {} : { bed: ['side', 'side'] }), springs: normalizeModelPhysicsSettings({ hair: { enabled: way === 'own', strength: 0.65 }, chest: { enabled: false, strength: 1 }, quality: 'standard' }) });
  const physics = page.standard!.springs! as any, chains = physics.chains.filter((c: any) => c.rig.fromHead);
  if (drop === 'flat') for (const c of chains) c.sheet = null;
  if (drop === 'bodies') for (const c of chains) for (const j of c.joints) j.rig.colliders = [];
  if (drop === 'added') for (const c of chains) for (const j of c.joints) j.rig.colliders = j.rig.colliders.filter((x: any) => !physics.rig.colliders[x.index].added);
  if (drop === 'filed') for (const c of chains) for (const j of c.joints) j.rig.colliders = j.rig.colliders.filter((x: any) => physics.rig.colliders[x.index].added);
  if (drop === 'things') { physics.simulate = ((s: any) => function (this: any, ...a: any[]) { const kept = this.surfaces; this.surfaces = []; const r = s.apply(this, a); this.surfaces = kept; return r; })(physics.simulate); }
  const list = chains.flatMap((c: any) => c.joints.map((j: any) => j.rig)), was = list.map((j: any) => j.bone.quaternion.clone()), dirs = list.map((j: any) => j.axis.clone()); let t = 0, turn = 0, dir = 0, at = '';
  for (let i = 0; t < 30; i++) { const dt = (i % 3 ? 0.99 : 1.02) / Number(fps); t += dt; page.frame(t < 1 ? 'awake' : t < 21 ? 'falling-asleep' : 'asleep', dt);
    list.forEach((j: any, k: number) => { const d = j.axis.clone().transformDirection(j.bone.matrixWorld), a = j.bone.quaternion.angleTo(was[k]) * 57.3, b = d.angleTo(dirs[k]) * 57.3; was[k].copy(j.bone.quaternion); dirs[k] = d; if (t > 23) { if (a > turn) { turn = a; at = j.bone.name; } dir = Math.max(dir, b); } }); }
  console.log(`${file} ${pose} ${way} ${fps} without ${drop}: whole ${turn.toFixed(1)} direction ${dir.toFixed(1)} (${at})`); page.close(); }
process.exit(0);

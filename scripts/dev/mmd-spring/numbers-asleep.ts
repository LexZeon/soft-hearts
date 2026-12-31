// How her hair and skirt do while she falls asleep and wakes (./asleep.ts): the worst step between frames, how far a string is bent, whether it is still.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/mmd-spring/numbers-asleep.ts name=file.pmx [...]
import { Quaternion } from 'three';
import { asleep } from './asleep';
import { loadModel } from './load';

const DEG = 180 / Math.PI;
for (const arg of process.argv.slice(2)) {
  const [name, file] = arg.split('='), { mesh } = await loadModel(file), her = await asleep(mesh, 'spring', null), joints = her.springs!.rig.chains.flatMap(c => c.joints);
  for (const fps of [60]) {
    const was = joints.map(j => j.bone.quaternion.clone()), step = joints.map(() => new Quaternion()); let jump = 0, at = '', most = 0, late = 0, finite = true; const base = joints.map(j => j.bone.position.clone());
    for (let i = 0; i < 40 * fps; i++) {
      her.step(i ? 1 / fps : 0);
      joints.forEach((j, k) => { const now = j.bone.quaternion.clone().multiply(was[k].clone().invert()), d = now.angleTo(step[k]) * DEG; if (i > 2 && d > jump) { jump = d; at = `${j.bone.name} ${her.t.toFixed(1)}s`; } if (her.t > 28 && her.t < 32) late = Math.max(late, now.angleTo(new Quaternion()) * DEG); step[k].copy(now); was[k].copy(j.bone.quaternion); most = Math.max(most, j.bone.quaternion.angleTo(j.restLocal) * DEG); finite &&= Number.isFinite(d) && j.bone.position.distanceTo(base[k]) < 1e-5; });
    }
    console.log(`${name} asleep: most ${most.toFixed(1)}°, jump ${jump.toFixed(1)}° (${at}), asleep moves ${late.toFixed(2)}° a frame, ${finite ? 'sound' : 'BROKEN'}`);
  }
}
process.exit(0);

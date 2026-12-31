// The numbers of ./scene.ts: how far each string swings (against what it hangs from), how soon it is still, how deep it goes into her, and what it costs.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/mmd-spring/numbers.ts name=file.pmx [name=file.pmx ...] [--fps 60] [--scenes turn,walk]
import { Quaternion, Vector3, type Bone } from 'three';
import { loadAmmoForTests } from '../../../tests/helpers/ammo-node';
import { standClip } from '../../../tests/helpers/unbound-gene';
import { nearestOnSegment } from '../../../src/stage/vrm-spring/body-colliders';
import type { MmdSprings } from '../../../src/stage/mmd-spring/mmd-springs';
import { loadModel } from './load';
import { SCENES, actor, type SceneName, type Way } from './scene';

const args = process.argv.slice(2), flag = (name: string) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args[i + 1]; };
const fps = Number(flag('fps') ?? 60), scenes = (flag('scenes')?.split(',') ?? ['turn', 'walk', 'sit', 'drag', 'jump']) as SceneName[], ways = (flag('ways')?.split(',') ?? ['stiff', 'own', 'spring']) as Way[];
const DEG = 180 / Math.PI;
type Probe = { kind: string; bones: Bone[]; tips: Vector3[]; root: Bone };

/** The strings the springs would move, by bone name, so that every way is measured on the same ones. */
function probes(springs: MmdSprings): { kind: string; names: string[]; local: Vector3[] }[] {
  return springs.found.map(chain => { const rig = springs.rig.chains.find(c => c.joints[0].bone === springs.mesh.skeleton.bones[chain.joints[0]])!; return { kind: chain.kind, names: rig.joints.map(j => j.bone.name), local: rig.joints.map(j => j.axis.clone().multiplyScalar(j.length * springs.rig.unit)) }; });
}

for (const [name, file] of args.filter(a => a.includes('=')).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)])) {
  const spec = await loadModel(file), measuring = actor(spec.mesh, 'spring', null, null).springs;
  if (!measuring) { console.log(name, 'no strings found'); continue; }
  const list = probes(measuring), colliders = measuring.rig.colliders, unit = measuring.rig.unit;
  console.log(`\n${name}: ${list.length} strings, ${colliders.length} capsules, ${fps} fps`);
  for (const scene of scenes) for (const way of ways) {
    const { mesh } = await loadModel(file), a = actor(mesh, way, await standClip(mesh), way === 'own' ? await loadAmmoForTests() : null);
    const by = (n: string) => mesh.skeleton.bones.find(b => b.name === n)!;
    const strings: Probe[] = list.map(s => ({ kind: s.kind, bones: s.names.map(by), tips: s.local, root: by(s.names[0]).parent as Bone }));
    const shapes = colliders.map(c => ({ bone: by((c.bone as Bone).name), a: c.offset, b: c.tail, r: c.radiusM * unit }));
    a.begin('stand'); for (let i = 0; i < fps * 2; i++) a.step(i ? 1 / fps : 0);
    const p = new Vector3(), n = new Vector3(), tipIn = (s: Probe) => { const k = s.bones.length - 1; return s.root.worldToLocal(p.copy(s.tips[k]).applyMatrix4(s.bones[k].matrixWorld)).sub(s.bones[0].position).clone(); };
    const rest = strings.map(tipIn), peak = strings.map(() => 0), last = strings.map(() => 0), restDepth = strings.map(() => 0), depth = strings.map(() => 0);
    const depthOf = (s: Probe) => { let d = 0; s.bones.forEach((bone, k) => { p.copy(s.tips[k]).applyMatrix4(bone.matrixWorld); for (const c of shapes) { const A = c.a.clone().applyMatrix4(c.bone.matrixWorld), B = c.b ? c.b.clone().applyMatrix4(c.bone.matrixWorld) : null; d = Math.max(d, c.r - p.distanceTo(nearestOnSegment(p, A, B, n))); } }); return d / unit * 100; };
    strings.forEach((s, i) => { restDepth[i] = depthOf(s); });
    const before: Quaternion[][] = []; let surprise = 0, joltAt = '', ms = 0, frames = 0, bad = false; const swings: number[][] = [];
    const names = strings.flatMap(s => s.bones.map(b => b.name));
    a.begin(scene);
    for (let i = 0; i < Math.round(SCENES[scene].seconds * fps); i++) {
      const at = performance.now(); a.step(1 / fps); ms += performance.now() - at; frames++;
      swings.push(strings.map((s, k) => { const swing = tipIn(s).angleTo(rest[k]) * DEG; peak[k] = Math.max(peak[k], swing); if (swing > 0.7 + 0 * last[k]) last[k] = a.t; depth[k] = Math.max(depth[k], depthOf(s) - restDepth[k]); bad ||= !Number.isFinite(swing); return swing; }));
      before.push(strings.flatMap(s => s.bones.map(b => b.quaternion.clone())));
      if (before.length > 2) { const [x, y, z] = before.slice(-3); z.forEach((q, k) => { const s = q.clone().multiply(y[k].clone().invert()), l = y[k].clone().multiply(x[k].clone().invert()); const jolt = s.angleTo(l) * DEG; if (jolt > surprise) { surprise = jolt; joltAt = `${names[k]} ${a.t.toFixed(2)}s`; } }); before.shift(); }
    }
    const kinds = [...new Set(strings.map(s => s.kind))], end = swings.slice(-Math.round(fps / 2)), shake = Math.max(...strings.map((_, k) => Math.max(...end.map(r => r[k])) - Math.min(...end.map(r => r[k]))));
    const say = kinds.map(kind => { const of = strings.map((s, i) => i).filter(i => strings[i].kind === kind), mean = (v: number[]) => of.reduce((sum, i) => sum + v[i], 0) / of.length; return `${kind} 摆 ${mean(peak).toFixed(1)}/${Math.max(...of.map(i => peak[i])).toFixed(1)}° 进 ${Math.max(...of.map(i => depth[i])).toFixed(1)}cm`; }).join(' | ');
    console.log(`${scene.padEnd(5)} ${way.padEnd(6)} ${say} | 跳步 ${surprise.toFixed(1)}° (${joltAt}) 末段 ${shake.toFixed(2)}° | 帧 ${(ms / frames).toFixed(2)} ms 弹簧 ${(a.springs?.lastMs ?? 0).toFixed(2)}${bad ? ' NaN!' : ''}`);
    a.figure.dispose();
  }
}
process.exit(0);

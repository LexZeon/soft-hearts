// Numbers for docs/claude/2026-12-24-hair-through.md:
//   node --import tsx scripts/dev/hair-through/numbers.ts [--model file.vrm] [--fps 60] [--only sleep] [--save pose.json] [--against pose.json]
// Per scene: the share of her hair's vertices inside her body and clothes (> 1 cm) and under the desk, the springs' time per frame, and
// the hair bones' steps (shaking). --save / --against: the standing hair bones' turns, to say how far the usual look moved.
import fs from 'node:fs';
import * as T from 'three';
import { parseVrmModel } from '../../../src/stage/model-adapter/vrm';
import { inertTextures } from '../../../tests/helpers/unbound-vrm';
import { shippedIdle } from '../../../tests/helpers/unbound-idle-stream';
import { hairReader } from './measure';
import { SCENES, runScene, type SceneName } from './scenes';

const args = process.argv.slice(2), opt = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const file = opt('--model', 'assets/bundled/one/one.vrm'), fps = Number(opt('--fps', '60')), only = opt('--only', ''), save = opt('--save', ''), against = opt('--against', '');
const bytes = new Uint8Array(fs.readFileSync(file)), idle = await shippedIdle();
const poses: Record<string, number[][]> = {};
for (const name of Object.keys(SCENES) as SceneName[]) {
  if (only && !only.split(',').includes(name)) continue;
  const model = await parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false });
  let reader: ReturnType<typeof hairReader> | null = null;
  const { seconds } = SCENES[name], ms: number[] = [], steps: number[] = [], last: T.Quaternion[] = [], seen: Record<string, number> = { inside: 0, deepestCm: 0, underDesk: 0 };
  let end: unknown = null, frame = 0;
  await runScene(name, model, idle, { fps, seconds, onFrame: ({ t, standard, scene }) => {
    reader ??= hairReader(standard);
    const springs = standard.springs!, hair = springs.rig.chains.filter(chain => chain.part === 'hair').flatMap(chain => chain.joints.map(j => j.bone));
    if (t > 0.5) ms.push(springs.lastMs);
    let step = 0;
    hair.forEach((bone, i) => { const q = bone.quaternion; if (last[i] && t > 0.5) step = Math.max(step, q.angleTo(last[i])); (last[i] ??= new T.Quaternion()).copy(q); });
    steps.push(step * 180 / Math.PI);
    if (frame++ % Math.round(fps / 5) === 0 || t >= seconds - 1e-6) {
      const desk = scene.getObjectByName('sleep-desk'), now = reader.read(desk?.visible ? desk : null);
      for (const k of ['inside', 'deepestCm', 'underDesk'] as const) seen[k] = Math.max(seen[k], now[k]);
      end = { ...now, desk: !!desk?.visible };
      if (args.includes('--series')) console.log(t.toFixed(1), (now.inside * 100).toFixed(1) + '%', now.deepestCm.toFixed(1) + 'cm');
    }
    if (t >= seconds - 1e-6) poses[name] = hair.map(bone => bone.getWorldQuaternion(new T.Quaternion()).toArray() as number[]);
  } });
  ms.sort((a, b) => a - b);
  const tail = steps.slice(-fps);
  const round = (o: unknown) => JSON.stringify(o, (_, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
  console.log(name, round({ worst: seen, end, msMedian: ms[ms.length >> 1], ms95: ms[Math.floor(ms.length * 0.95)], stepMaxDeg: Math.max(...steps), lastSecondStepDeg: Math.max(...tail) }));
}
if (save) fs.writeFileSync(save, JSON.stringify(poses));
if (against) {
  const old = JSON.parse(fs.readFileSync(against, 'utf8')) as typeof poses;
  for (const [name, now] of Object.entries(poses)) {
    const angles = now.map((q, i) => new T.Quaternion().fromArray(q).angleTo(new T.Quaternion().fromArray(old[name]?.[i] ?? q)) * 180 / Math.PI).sort((a, b) => a - b);
    console.log('against', name, 'hair bones turned (deg): max', angles[angles.length - 1].toFixed(2), 'median', angles[angles.length >> 1].toFixed(2), 'over 3°:', angles.filter(a => a > 3).length, 'of', angles.length);
  }
}
process.exit(0);

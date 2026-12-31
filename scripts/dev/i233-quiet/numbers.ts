// I-233: before and after in numbers on the real frame loop. node node_modules/tsx/dist/cli.mjs scripts/dev/i233-quiet/numbers.ts [models] [activities] [seconds]
import { dispositionsOf } from '../i263-hurt/scenes';
import { standRun } from '../i292-standing/run';
import type { StandFrame } from '../i292-standing/loop';
import { quietScript, type QuietModel } from './scenes';

const [models = 'gene,one,mumi', activities = 'daydream', seconds = '40'] = process.argv.slice(2);
export const fastest = (f: readonly StandFrame[], fps: number) => { let v = 0, a = 0, last = 0;
  for (let i = 1; i < f.length; i++) if (f[i].t > 1.9) { const now = Math.hypot(f[i].headYaw - f[i - 1].headYaw, f[i].headPitch - f[i - 1].headPitch) * fps; v = Math.max(v, now); if (i > 2 && f[i - 1].t > 1.9) a = Math.max(a, Math.abs(now - last)); last = now; }
  return { v: +v.toFixed(1), jump: +a.toFixed(1) }; };
const mean = (f: readonly StandFrame[], k: 'headYaw' | 'headPitch' | 'chestYaw' | 'eyeYaw' | 'eyePitch') => +(f.reduce((s, x) => s + x[k], 0) / f.length).toFixed(1);
if (process.argv[1]?.replaceAll('\\', '/').endsWith('i233-quiet/numbers.ts')) for (const model of models.split(',') as QuietModel[]) for (const activity of activities.split(',')) for (const on of [false, true]) for (const fps of on ? [30, 60] : [30]) {
  const f = await standRun(model, fps, quietScript(model, on, { activity: activity as never }, 2, { seconds: Number(seconds) }), { dispositions: dispositionsOf(model), characterId: `i233-${model}` });
  const settled = f.filter(x => x.t > 6 && x.t < 11);
  console.log(JSON.stringify({ model, activity, on, fps, ...fastest(f, fps), headYaw: mean(settled, 'headYaw'), headPitch: mean(settled, 'headPitch'), chestYaw: mean(settled, 'chestYaw'), eyeYaw: mean(settled, 'eyeYaw') }));
  if (on && fps === 30) console.log('  head/eye by 2 s:', f.filter((_, i) => i % 60 === 0).map(x => `${x.headYaw.toFixed(0)}/${x.eyeYaw.toFixed(0)}`).join(' '));
}

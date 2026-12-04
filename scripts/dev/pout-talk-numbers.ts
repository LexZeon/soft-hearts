// Her mouth and cheeks pouting, talking and both (docs/claude/2026-12-01-pout-talk.md): the four cases on Gene, Mumi and One in the real window
// frame loop, 60 and 30 fps. Prints pixels on the user's window (a face 200 px wide) and the lips' numbers; nothing is drawn, no app.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/pout-talk-numbers.ts [--models Gene,Mumi,One] [--fps 60,30] [--no-soft]
import { max, mean, min, poutRig, poutRun, type PoutFrame, type PoutModel } from '../../tests/helpers/pout-talk-run';

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const models = arg('--models', 'Gene,Mumi,One').split(',') as PoutModel[], rates = arg('--fps', '60,30').split(',').map(Number), soft = !process.argv.includes('--no-soft');
const f = (v: number, d = 1) => v.toFixed(d);
const cases = { still: { talk: false, expression: null }, pout: { talk: false, expression: 'pout' }, talk: { talk: true, expression: null }, both: { talk: true, expression: 'pout' } } as const;
for (const model of models) for (const fps of rates) {
  const runs: Record<string, PoutFrame[]> = {};
  for (const [name, scene] of Object.entries(cases)) runs[name] = await poutRun(() => poutRig(model, soft), fps, scene);
  for (const [name, frames] of Object.entries(runs)) {
    const mid = frames.filter(r => r.t >= 2 && r.t < 4.6), get = (key: 'mouthWidth' | 'lipForward' | 'lipGap' | 'cheekOutline') => mid.flatMap(r => r.shape?.[key] ?? []);
    const w = get('mouthWidth'), steps = frames.slice(1).map((r, i) => Math.abs(r.gap - frames[i].gap)), in2 = steps.filter((_, i) => frames[i + 1].t >= 2 && frames[i + 1].t < 4.6);
    console.log(`${model} ${fps} ${name.padEnd(5)} width ${f(mean(w))} (${f(min(w))}..${f(max(w))}) forward ${f(mean(get('lipForward')), 2)} gap px ${f(mean(get('lipGap')), 2)} (${f(min(get('lipGap')))}..${f(max(get('lipGap')))}) cheek outline +${f(mean(get('cheekOutline')), 2)} | gap mean ${f(mean(mid.map(r => r.gap)), 3)} min ${f(min(mid.map(r => r.gap)), 3)} max ${f(max(mid.map(r => r.gap)), 3)} step all ${f(max(steps), 4)} held ${f(max(in2), 4)} puff ${f(mean(mid.map(r => r.puff?.left ?? 0)), 2)}`);
    if (fps === 60 && name !== 'talk') { const r = frames.find(x => x.t >= 3.1)!; console.log('   ', JSON.stringify(Object.fromEntries(Object.entries(r.influences).filter(([n]) => !/まばたき|blink/iu.test(n)).map(([n, v]) => [n, +v.toFixed(2)])))); }
  }
}

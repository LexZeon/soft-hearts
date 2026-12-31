/**
 * Sitting down beside you, looking at you, getting up again: how fast and how hard her head and chest move, on the real frame loop.
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/i233-quiet/moves.ts [models] [fps] [on|off|both]
 * `off` is the same time without sitting beside you (her own idle), so a number can be read against what she does anyway. Prints; writes nothing.
 */
import { dispositionsOf } from '../i263-hurt/scenes';
import { standRun } from '../i292-standing/run';
import type { StandFrame } from '../i292-standing/loop';
import { quietViewOf, type QuietModel } from './scenes';

/** She sits down at 2 s, looks at you once on her own (the first look, about 14 s later), and gets up at 40 s. */
export const MOVES = { sit: [2, 8], look: [10, 34], up: [40, 43] } as const; // after 43 s the idle take itself turns her: not getting up
const SECONDS = 48;
type Part = 'head' | 'chest' | 'eyes';
const PARTS: Record<Part, readonly (keyof StandFrame)[]> = { head: ['headYaw', 'headPitch', 'headTilt'], chest: ['chestYaw', 'lean'], eyes: ['eyeYaw', 'eyePitch'] };

/** Peak speed (deg/s), peak change of speed (deg/s²) and the largest change of speed from one frame to the next (deg/s) in [from, to). */
export function moveOf(frames: readonly StandFrame[], fps: number, part: Part, [from, to]: readonly [number, number]) {
  let speed = 0, change = 0, last: number[] | null = null;
  for (let i = 1; i < frames.length; i++) {
    if (frames[i].t < from || frames[i].t >= to) { last = null; continue; }
    const v = PARTS[part].map(k => ((frames[i][k] as number) - (frames[i - 1][k] as number)) * fps);
    speed = Math.max(speed, Math.hypot(...v));
    if (last) change = Math.max(change, Math.hypot(...v.map((x, n) => x - last![n])));
    last = v;
  }
  return { speed: +speed.toFixed(1), accel: +(change * fps).toFixed(0), jump: +change.toFixed(2) };
}
/** The same dice every run, so two versions of the code can be held against each other number by number. */
const seeded = () => { let x = 19; return () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296); };
export async function movesRun(model: QuietModel, fps: number, on: boolean): Promise<StandFrame[]> {
  const real = Math.random; Math.random = seeded();
  const calm = quietViewOf(model, false), beside = quietViewOf(model, on);
  try { return await standRun(model, fps, { seconds: SECONDS, pointer: () => ({ x: 0.1, y: 0.2 }), view: t => t < MOVES.sit[0] || t >= MOVES.up[0] ? calm : beside },
    { dispositions: dispositionsOf(model), characterId: `i233-${model}` }); } finally { Math.random = real; }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('i233-quiet/moves.ts')) {
  const [models = 'gene,one,mumi', rates = '30,60', which = 'both'] = process.argv.slice(2);
  for (const model of models.split(',') as QuietModel[]) for (const fps of rates.split(',').map(Number)) for (const on of which === 'both' ? [false, true] : [which === 'on']) {
    const frames = await movesRun(model, fps, on);
    for (const [name, span] of Object.entries(MOVES)) console.log(model, fps, on ? 'beside' : 'alone ', name.padEnd(4),
      (Object.keys(PARTS) as Part[]).map(part => { const m = moveOf(frames, fps, part, span); return `${part} ${m.speed}°/s ${m.accel}°/s² (${m.jump})`; }).join('  '));
  }
}

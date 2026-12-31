/**
 * 表演层 step 1 with her default stand's motion blocks loaded (C-578 follow-up, Codex X-1132): the step-1 scenes measured as the real
 * window plays them (the bundled stand carries a head track; tests/helpers/perf-scenes.ts `stand`). Prints, per fps and stand, the
 * layer's weight (how much of it is on), the R29 unexpected step on and off, and the step-1 numbers that show the layer at work: the
 * laugh's chest goal, the chest following a look, the hips' weight shift, the laugh's open mouth before the sound.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/perf-step1/stand-measure.ts [default|picked|none]
 */
import { perfRun, PERF_SCENES, type PerfFrame, type PerfScript } from '../../../tests/helpers/window-perf-run';
import { PERF_EXTRA_SCENES } from '../../../tests/helpers/perf-scenes';
import { surprises, type ShownFrame } from '../../../tests/helpers/frame-stats';
import { setPerformanceOn } from '../../../shared/behaviors/performance';
import { WindowExpressions } from '../../../src/unbound/window-mode/window-expression';

const DEG = 180 / Math.PI;
const arg = process.argv[2];
const stand = arg === 'none' ? undefined : arg === 'picked' ? 'picked' as const : 'default' as const;

// The layer's weight as the expressions are handed it each frame (window-liveliness.ts setYield).
let weights: number[] = [];
const setYield = WindowExpressions.prototype.setYield;
WindowExpressions.prototype.setYield = function (this: WindowExpressions, w: number) { weights.push(w); return setYield.call(this, w); };

async function run(fps: number, seconds: number, script: PerfScript, on: boolean): Promise<{ frames: PerfFrame[]; weight: number }> {
  weights = [];
  setPerformanceOn(on);
  try {
    const frames = await perfRun(fps, seconds, { ...script, ...(stand ? { stand } : {}) });
    return { frames, weight: weights.length ? weights.reduce((a, b) => a + b, 0) / weights.length : 1 };
  } finally { setPerformanceOn(null); }
}
const shown = (frames: readonly PerfFrame[]) => frames.map(f => ({ t: f.t, world: f.turns }) as unknown as ShownFrame);
function surprise(frames: readonly PerfFrame[]): number { let top = 0; surprises(shown(frames)).forEach(bone => bone.forEach(v => { top = Math.max(top, v); })); return top; }
const at = (frames: readonly PerfFrame[], t: number) => frames.find(f => f.t >= t - 1e-9)!;

for (const fps of [60, 30]) {
  console.log(`--- ${fps} fps, stand: ${stand ?? 'none'}`);
  const scenes: [string, number, PerfScript][] = [
    ['idle', PERF_SCENES.idle.seconds, PERF_SCENES.idle.script],
    ['smile-laugh', PERF_SCENES['smile-laugh'].seconds, PERF_SCENES['smile-laugh'].script],
    ['look', PERF_EXTRA_SCENES.look.seconds, PERF_EXTRA_SCENES.look.script],
    ['speech', PERF_SCENES.speech.seconds, PERF_SCENES.speech.script],
  ];
  for (const [name, seconds, script] of scenes) {
    const on = await run(fps, seconds, script, true), off = await run(fps, seconds, script, false);
    let extra = '';
    if (name === 'idle') extra = `hips goal up to ${(Math.max(...on.frames.map(f => Math.abs(f.lateral))) * 1000).toFixed(1)} mm`;
    if (name === 'smile-laugh') extra = `chest goal up to ${(Math.max(...on.frames.map(f => Math.abs(f.torso.pitch))) * DEG).toFixed(2)}° (off ${(Math.max(...off.frames.map(f => Math.abs(f.torso.pitch))) * DEG).toFixed(2)}°)`;
    if (name === 'look') {
      const chest = (frames: PerfFrame[]) => { const ref = frames.find(g => g.t >= 2.5)!, last = frames[frames.length - 1]; const q = last.turns[2].clone().multiply(ref.turns[2].clone().invert()); return 2 * Math.asin(q.y) * DEG; };
      extra = `chest follows ${chest(on.frames).toFixed(2)}° at the end (off ${chest(off.frames).toFixed(2)}°)`;
    }
    if (name === 'speech') extra = `laugh mouth at 0.85 s ${(at(on.frames, 0.85).expr.a ?? 0).toFixed(3)} (off ${(at(off.frames, 0.85).expr.a ?? 0).toFixed(3)}), at 1.2 s ${(at(on.frames, 1.2).expr.a ?? 0).toFixed(3)}`;
    console.log(`${name}: layer weight ${on.weight.toFixed(3)}; unexpected step ${surprise(on.frames).toFixed(3)}° (off ${surprise(off.frames).toFixed(3)}°); ${extra}`);
  }
}

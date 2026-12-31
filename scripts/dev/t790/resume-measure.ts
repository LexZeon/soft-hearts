// T-790 分级倾听, how soon she picks her action back up after answering (docs/claude/2026-12-13-t790-graded-listening.md, 2026-12-14
// section): Codex's shared scenario's cue times (./scenario.ts: a short sound at 0.5 s, the addressed turn at 1.5 s, her answer 2.9–4.1 s)
// played in the real window frame loop (tests/helpers/window-listen-run.ts) on the three bundled bodies at 60 and 30 fps, in three scenes:
// idle (her stand and idle, not absorbed), wave (one of her actions: 0.5) and dance (和她一起听, the dance: 1.0). Each scene starts LEAD s
// early so the dance is under way when you speak; frames are reported in the scenario's own 60 Hz frame numbers.
// Per run: the first frame after her answer at which the action clock is back to ≥ 0.95, and the R29 unexpected step (the largest of any
// tracked bone, tests/helpers/frame-stats.ts surprises) with listening against the same run without it (the limit: 1.25×, floors 0.15° at
// 60 fps and 0.6° at 30 fps). Codex's own resume (its bridge curves: a 0.44 s minimum-jerk ramp from the answer's end) is ~frame 268.
//   node scripts/dev/heavy.mjs --label t790-on -- node node_modules/tsx/dist/cli.mjs scripts/dev/t790/resume-measure.ts [--out file.json]
import { writeFileSync } from 'node:fs';
import { listenRun, type ListenModel, type ListenRunFrame, type ListenScript } from '../../../tests/helpers/window-listen-run';
import { surprises, type ShownFrame } from '../../../tests/helpers/frame-stats';
import { hz } from './scenario';
import { GRADED_LISTENING_KNOBS, type GradedListeningKnobs } from '../../../shared/behaviors/graded-listening/knobs';

export const LEAD = 2;
const FLOOR: Record<number, number> = { 60: 0.15, 30: 0.6 };
const at = (frame: number) => LEAD + frame / hz;
export const SCENES = {
  idle: {},
  wave: { action: { at: LEAD - 0.7, id: 'goodbye-wave' as const } },
  dance: { music: 0 },
} satisfies Record<string, Partial<ListenScript>>;
export type ListenScene = keyof typeof SCENES;
/** The scenario's cues (./scenario.ts cueAt: onset 30, addressed 90, answer 174–246), as the app's wiring sends them (./curves.ts edge). */
export const scenarioScript = (scene: ListenScene): Partial<ListenScript> => ({ ...SCENES[scene],
  cues: [{ at: at(30), cue: 'voice-possible' }, { at: at(90), cue: 'voice-turn' }, { at: at(174), cue: 'reply-start' }, { at: at(246), cue: 'reply-done' }],
  answering: [[at(174), at(246)]] });

const shown = (frames: readonly ListenRunFrame[]) => frames.map(f => ({ t: f.t, world: f.turns }) as unknown as ShownFrame);
export function surprise(frames: readonly ListenRunFrame[], from = 0): number {
  let top = 0;
  surprises(shown(frames)).forEach(bone => bone.forEach((v, i) => { if (frames[i + 2].t >= from) top = Math.max(top, v); }));
  return top;
}
/** The scenario frame (60 Hz) at which the clock is back to ≥ 0.95 after her answer; null: not within the run. */
export const backAt = (frames: readonly ListenRunFrame[]) => {
  const f = frames.find(x => x.t > at(246) && x.listen.rate >= 0.95 && frames.some(y => y.t < x.t && y.t > at(90) && y.listen.rate < 0.95));
  return f ? Math.round((f.t - LEAD) * hz) : null;
};

export interface ResumeRow {
  model: ListenModel; fps: number; scene: ListenScene; back: number | null; held: number | null;
  /** Whole run (the frame tests' measure, startup included), with and without listening, and the limit. */
  surprise: number; base: number; limit: number; ok: boolean;
  /** From the scenario's frame 0 (startup left out), and from her answer's end (the resume), with and without listening. */
  scenario: number; scenarioBase: number; resume: number; resumeBase: number;
}
export async function measure(model: ListenModel, fps: number, scene: ListenScene, knobs?: GradedListeningKnobs, seconds = LEAD + 8): Promise<ResumeRow> {
  const script = { ...scenarioScript(scene), knobs };
  const without = await listenRun(fps, seconds, { listening: null, model, ...script }), on = await listenRun(fps, seconds, { listening: true, model, ...script });
  const s = surprise(on), base = surprise(without), limit = Math.max(1.25 * base, FLOOR[fps]);
  const first = on.find(f => f.listen.rate < 0.05);
  return { model, fps, scene, back: backAt(on), held: first ? Math.round((first.t - LEAD) * hz) : null, surprise: s, base, limit, ok: s <= limit,
    scenario: surprise(on, LEAD), scenarioBase: surprise(without, LEAD), resume: surprise(on, at(246)), resumeBase: surprise(without, at(246)) };
}

if (process.argv[1]?.endsWith('resume-measure.ts')) {
  const arg = (name: string) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null;
  const out = arg('--out'), override = arg('--knobs'); // --knobs '{"resume":{"calmS":0.4,"absorbedS":0.6}}': a sweep
  const knobs = override ? { ...GRADED_LISTENING_KNOBS, ...JSON.parse(override) } as GradedListeningKnobs : undefined;
  const models = (arg('--models') ?? 'gene,one,mumi').split(',') as ListenModel[];
  const rows: ResumeRow[] = [];
  for (const model of models) for (const fps of [60, 30]) for (const scene of Object.keys(SCENES) as ListenScene[]) {
    const row = await measure(model, fps, scene, knobs);
    rows.push(row);
    console.log(`${model} ${fps} fps ${scene}: held from ${row.held}, clock ≥ 0.95 at frame ${row.back}; unexpected step ${row.surprise.toFixed(3)}° (without ${row.base.toFixed(3)}°, limit ${row.limit.toFixed(3)}°) ${row.ok ? 'ok' : 'OVER'}; from frame 0 ${row.scenario.toFixed(3)}° (${row.scenarioBase.toFixed(3)}°), from her answer's end ${row.resume.toFixed(3)}° (${row.resumeBase.toFixed(3)}°)`);
  }
  if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
}

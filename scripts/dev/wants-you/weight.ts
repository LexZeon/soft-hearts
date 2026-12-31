// I-312: is she standing, or about to fall? Her weight over her feet and the leg that carries her, frame by frame, in the window's own loop (node, bundled models).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/wants-you/weight.ts [models] [states] [fps] [seconds] [there, rad]
import { setStanceOn } from '../../../shared/behaviors/stance';
import { WindowWants } from '../../../src/unbound/window-mode/window-wants';
import type { GeneEdit } from '../../../tests/helpers/unbound-gene';
import { standRun } from '../i292-standing/run';
import { r1, unexpected } from '../i292-standing/stats';
import type { HurtModel } from '../i263-hurt/scenes';
import type { StandFrame } from '../i292-standing/loop';
import { wantsScene, type WantsSceneName } from './scenes';

export interface WeightRun { frames: StandFrame[]; /** Which leg her look goes by (the wish's own side), and how far it turns her face (rad, + = her left), per frame it is live. */ legs: { leg: number; side: number; turn: number }[] }
/** `there`: somebody stands beside her, that way (rad from facing you; her left +), as the full-screen stage page has it. `stance` false: she stands on both feet, near together, as in full screen (no leg of hers to lean over). */
export async function weightRun(model: HurtModel, state: WantsSceneName, fps: number, seconds: number, edit?: GeneEdit, way?: 'direct' | 'stubborn' | 'quiet', there?: number | ((t: number) => number | null), stance = true): Promise<WeightRun> {
  const s = wantsScene(model, state, way), was = WindowWants.prototype.apply, legs: WeightRun['legs'] = []; let t = 0;
  WindowWants.prototype.apply = function (this: WindowWants, dt, view, gates, ...rest) { t += dt; was.call(this, dt, view, there === undefined ? gates : { ...gates, there: typeof there === 'function' ? there(t) : there }, ...rest); const w = this as unknown as { sideNow: number; live: boolean; now: Record<'yaw' | 'neckYaw' | 'torsoYaw', number> }; if (w.live) legs.push({ leg: Math.sign(gates.leg ?? 0), side: w.sideNow, turn: w.now.yaw + w.now.neckYaw + w.now.torsoYaw }); };
  setStanceOn(stance);
  try { return { frames: await standRun(model, fps, { seconds, pointer: () => ({ x: 0.1, y: 0.2 }), view: s.view, extra: t => ({ pat: s.pat(t) }) }, { dispositions: s.dispositions, characterId: s.id, ...(edit ? { edit } : {}) }), legs }; }
  finally { WindowWants.prototype.apply = was; setStanceOn(null); }
}
/** How far the leg that carries her leans out (deg, + = her hip outside its ankle), the most over the frames that one leg has her. */
export const carrying = (f: StandFrame): number => f.weight.leg > 0 ? f.weight.left : f.weight.leg < 0 ? -f.weight.right : 0;
/** Peaks over the frames from `from` s: what a test holds, and what the picture has to keep (how far she tips). */
export function weightOf(frames: readonly StandFrame[], from = 0) {
  const f = frames.filter(x => x.t >= from), most = (g: (x: StandFrame) => number) => Math.max(...f.map(g)), hull = f.map(x => x.weight.hull).filter((x): x is number => x !== null);
  return { inside: r1(-most(x => -x.weight.inside)), headIn: r1(-most(x => -x.weight.head)), hull: r1(Math.min(...hull)), leg: r1(most(carrying)), freeLeg: r1(most(x => x.weight.leg > 0 ? x.weight.right : -x.weight.left)), hipX: r1(most(x => Math.abs(x.hipX))), pelvis: r1(most(x => Math.abs(x.pelvisTilt))), shoulders: r1(most(x => Math.abs(x.shoulderTilt))), head: r1(most(x => Math.abs(x.headTilt))),
    knee: r1(most(x => x.weight.leg > 0 ? x.kneeR : x.kneeL)), step: Math.round(unexpected(f).worst * 1000) / 1000 };
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('wants-you/weight.ts')) {
  const [models = 'gene,mumi,one', states = 'calm,jealous,curious,eased', fps = '60', seconds = '40', there] = process.argv.slice(2);
  for (const model of models.split(',') as HurtModel[]) for (const state of states.split(',') as WantsSceneName[]) { const { frames, legs } = await weightRun(model, state, Number(fps), Number(seconds), undefined, undefined, there === undefined ? undefined : Number(there)); console.log(model.padEnd(5), state.padEnd(8), JSON.stringify({ ...weightOf(frames, 0.5), changes: legs.filter((l, i) => i && l.leg && l.leg !== legs[i - 1].leg).length })); }
}

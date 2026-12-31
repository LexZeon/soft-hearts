/**
 * Where a spot of the screen lies for her: the look that is SEEN going to it. The spot is taken as lying on a pane `glass` of her heights in
 * front of her, so on the screen her look points exactly along the line from her eyes to it, however far away it is; past what a head can
 * turn, the look stops growing and keeps its direction (limiting across and up / down each on its own is what used to send her eyes to a
 * corner for anything far aside). No model, window size or screen in it: only the offset in her heights. Pure.
 */
import { REAL_LOOKING, type RealLookingKnobs } from './knobs';

/** Offset from her eyes in her heights: x right as you see her (= her left), y up. */
export interface Offset { readonly x: number; readonly y: number }
/** rad; yaw + = her left (your right), pitch + = down: the body's own signs. */
export interface Aim { readonly yaw: number; readonly pitch: number }

const RAD = Math.PI / 180;
const fin = (v: number) => Number.isFinite(v) ? v : 0;

export function aimAt(offset: Offset, k: RealLookingKnobs['aim'] = REAL_LOOKING.aim): Aim {
  const x = fin(offset.x), y = fin(offset.y), r = Math.hypot(x, y);
  if (r < 1e-6) return { yaw: 0, pitch: 0 };
  const ux = x / r, uy = y / r, depth = Math.max(0.05, k.glass);
  // The furthest this direction may go off the middle: an ellipse through the per-axis limits.
  const most = RAD / Math.hypot(ux / k.yaw, uy / (uy >= 0 ? k.up : k.down));
  const want = Math.atan2(r, depth), knee = most * 0.7;
  const angle = want <= knee ? want : knee + (most - knee) * Math.tanh((want - knee) / (most - knee)); // eased into its limit, never a stop
  const s = Math.sin(angle), c = Math.cos(angle);
  return { yaw: Math.atan2(ux * s, c), pitch: -Math.asin(uy * s) };
}
/** The way a look is seen pointing on the screen (rad, 0 = right, + = up); tests and the developer view. */
export function seenDirection(aim: Aim): number { return Math.atan2(-Math.sin(aim.pitch), Math.sin(aim.yaw) * Math.cos(aim.pitch)); }

/** The gait's small maths and one foot's swing (split out of gait.ts to keep it under the 40 KB file limit; unchanged). gait.ts imports them. */
import type { FootholdAim } from './gait-foothold';

export const S5 = (u: number) => u * u * u * (10 + u * (-15 + 6 * u));
export const smooth = (a: number, b: number, u: number) => { const t = Math.min(1, Math.max(0, (u - a) / (b - a))); return t * t * (3 - 2 * t); };
export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface Swing {
  kind: 'step' | 'raise' | 'lower';
  /** A step onto a foothold while she stands (I-292): her weight is already on the other foot, so her hips neither sway nor bob. */
  soft?: boolean;
  /** The spot of its own this step is going to (gait-foothold.ts). */
  own: FootholdAim;
  from: { x: number; z: number; yaw: number; lift: number; pitch: number };
  to: { x: number; z: number; yaw: number; lift: number };
  u: number; duration: number; clearance: number;
}

/**
 * The look at one moment (hurtPose), the clock of her looks back (HurtPeeks) and what of it the loaded model can show (fitHurt). Pure.
 */
import { DOWN_SHAPES, fitTaste, SIDE_SHAPES, TASTE_CHANNELS, type TasteModel, type TasteSample } from '../taste-face/curves';
import type { MorphSlot } from '../../actions';
import type { HurtDrive } from './drive';
import { HURT_CHANNELS, HURT_LOOK as K, HURT_TEMPERS, type HurtChannel, type HurtPose } from './knobs';
import type { HurtTemper } from './temper';

export interface HurtMoment {
  temper: HurtTemper; kind: 'cross' | 'sad'; side: 1 | -1; drive: HurtDrive;
  /** A look back at you is on. */
  peek: boolean;
  /** What is left of the body's part, the face's and the looking away (a hand on her, her words). */
  body: number; face: number; away: number;
  /** false: the model has no eye bones: the head says where she looks. */
  eyes: boolean;
}
const BODY: readonly HurtChannel[] = ['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw'];
const SIDED: ReadonlySet<HurtChannel> = new Set(['yaw', 'roll', 'neckYaw', 'torsoYaw', 'eyeYaw']);
/** The furthest a pose's size may push the body and a face shape. */
const MOST = 1.45;

export const restingPose = (): HurtPose => ({ ...Object.fromEntries(HURT_CHANNELS.map(c => [c, 0])) as HurtPose, atUser: 1, recenter: K.usualRecenter });

export function hurtPose(m: HurtMoment): HurtPose {
  const look = HURT_TEMPERS[m.temper], out = restingPose(), size = Math.min(MOST, Math.max(0, m.drive.size));
  const face = size * m.face * (1 - 0.35 * m.drive.coaxed), turn = (1 - (1 - look.coaxedBody) * m.drive.coaxed) * (m.peek ? look.peekBody : 1);
  for (const [c, v] of Object.entries(look[m.kind]) as [HurtChannel, number][]) out[c] = Math.min(1, v * face);
  for (const c of BODY) out[c] = (look.body[c] ?? 0) * size * m.body * turn;
  out.lids = Math.min(0.62, out.lids + m.drive.heavy * m.face);
  // Where she looks: aside (or down) between the looks back. The recenter share goes with it, so her eyes stay aside while her face does not follow.
  const away = m.away * (1 - 0.35 * m.drive.coaxed), seen = m.peek ? 1 : 1 - away * 0.92;
  out.atUser = seen;
  out.eyeYaw = (look.body.eyeYaw ?? 0) * Math.min(1, size) * (m.peek ? 0 : away);
  out.eyePitch = (look.body.eyePitch ?? 0) * Math.min(1, size) * (m.peek ? 0 : away);
  out.recenter = K.usualRecenter + ((look.body.recenter ?? K.usualRecenter) - K.usualRecenter) * m.away;
  out.hush = m.face;
  if (m.peek) {
    for (const [c, v] of Object.entries(look.peek) as [HurtChannel, number][]) out[c] = Math.max(c === 'lids' ? 0 : -9, out[c] + v * m.body);
    out.eyeYaw -= out.yaw + out.neckYaw + out.torsoYaw; // back over her shoulder, to where you are
    out.eyePitch -= 0.5 * (out.pitch + out.neckPitch + out.torsoPitch);
  }
  if (!m.eyes) { // fallback: no eye bones: the head turns the way her eyes would, and comes back for the look at you
    out.yaw += 0.75 * out.eyeYaw; out.pitch += 0.6 * out.eyePitch; out.eyeYaw = 0; out.eyePitch = 0; out.recenter = K.usualRecenter;
  }
  if (m.side < 0) for (const c of SIDED) out[c] = -out[c];
  return out;
}

/**
 * Her turn on top of how she stands already (`around`: where her face points without it, rad): a pose that has her half turned leaves less to turn,
 * so her face stays to be seen. Changes `p`; `size`: the drive's.
 */
export function keepFaceSeen(p: HurtPose, around: number, size: number, peek: boolean): void {
  const own = p.yaw + p.neckYaw + p.torsoYaw; if (Math.abs(own) < 1e-6) return;
  const furthest = K.furthest.yaw * Math.min(1.15, 0.4 + 0.6 * size), share = Math.min(1, Math.max(K.furthest.least, (furthest - Math.sign(own) * around) / Math.abs(own)));
  p.yaw *= share; p.neckYaw *= share; p.torsoYaw *= share;
  if (peek) p.eyeYaw += own * (1 - share); // less to look back over
}

/** When she looks back. Its clock runs on frames only; the waits differ a little each time (a fixed sequence: the same hurt plays the same). */
export class HurtPeeks {
  private left = 0;
  private count = 0;
  private started = false;
  on = false;
  reset(): void { this.left = 0; this.count = 0; this.started = false; this.on = false; }
  /** Coaxed just now: she looks back soon. */
  soon(seconds: number): void { if (!this.on) this.left = Math.min(this.left, seconds); }
  frame(dt: number, d: Pick<HurtDrive, 'peekEvery' | 'peekHold'>, may: boolean): boolean {
    if (!this.started) { this.started = true; this.left = d.peekEvery * K.peek.firstShare; }
    this.left = this.on ? this.left - dt : Math.min(this.left, d.peekEvery * (1 + K.peek.jitter)) - dt;
    if (this.left <= 0) {
      if (this.on) { this.on = false; this.count++; this.left = d.peekEvery * (1 + K.peek.jitter * (2 * ((this.count * 0.618034) % 1) - 1)); }
      else if (may) { this.on = true; this.left = d.peekHold; } else this.left = 0;
    }
    return this.on;
  }
}

export interface FittedHurt {
  slots: Partial<Record<MorphSlot, number>>; named: Record<string, number>; lids: number;
  /** What the head does more because the face has no shape for it. */
  head: { pitch: number; yaw: number; roll: number };
}
/** The rounded lips by name, as the mouth rules know them (part-mix/mouth.ts POUT_NAMED, its share; tests/hurt-look.test.ts holds the two together). */
export const HURT_POUT = Object.freeze({ named: 'mouthFunnel|mouth_funnel|う', share: 0.65 });
const CHEEKS = 'cheekPuff|cheek_puff|ぷくー|ぷく|頬膨らみ', NARROW = '口横狭め';
/** How a pout is put on the lips: with shapes for the corners, and without. */
const SULK = { corners: 0.9, pucker: 0.25, u: 0, funnel: 0.1 } as const, ROUND = { pucker: 1, u: 0.85, funnel: 1 } as const;
const NONE = Object.fromEntries(TASTE_CHANNELS.map(c => [c, 0])) as TasteSample;

/** The face on this model: a missing shape is said by another one, then by the lids and the head. */
export function fitHurt(p: HurtPose, model: TasteModel, side: 1 | -1): FittedHurt {
  const hasPout = model.slot('mouthPucker') || model.slot('u') || model.named(HURT_POUT.named);
  const hasBrow = model.slot('angry') || SIDE_SHAPES.knit.every(n => model.named(n));
  // A sulking mouth is shut: the corners go down with a little pucker. A pucker alone reads as an 'oh' on many models.
  const corners = model.named(DOWN_SHAPES) || SIDE_SHAPES.down.every(n => model.named(n));
  const fit = fitTaste({ ...NONE, sad: p.sad, angry: p.angry, narrow: p.narrow, lids: p.lids, down: corners ? Math.max(p.down, SULK.corners * p.pout) : p.down }, model, side);
  const out: FittedHurt = { slots: { ...fit.slots }, named: { ...fit.named }, lids: fit.lids, head: { ...fit.head } };
  const raise = (slot: MorphSlot, v: number) => { if (v > 0 && model.slot(slot)) out.slots[slot] = Math.min(1, Math.max(out.slots[slot] ?? 0, v)); };
  if (p.pout > 0) {
    const lips = corners ? SULK : ROUND;
    raise('mouthPucker', lips.pucker * p.pout); raise('u', lips.u * p.pout);
    out.named[HURT_POUT.named] = HURT_POUT.share * lips.funnel * p.pout; out.named[CHEEKS] = 0.7 * p.pout; out.named[NARROW] = 0.5 * p.pout;
    if (!hasPout && !corners) { out.lids = Math.max(out.lids, 0.4 * p.pout); out.head.yaw += 0.1 * p.pout * side; } // fallback: no mouth to pout with: half lids, the face a little further away
  }
  if (p.angry > 0 && !hasBrow) { out.lids = Math.max(out.lids, 0.45 * p.angry); out.head.pitch += 0.05 * p.angry; } // fallback: a look from under low lids
  return out;
}

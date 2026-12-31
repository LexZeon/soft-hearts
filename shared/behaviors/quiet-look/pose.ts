/** How she sits with you at one moment (quietPose) and the clock of her looks at you (QuietLooks). Goals only: window-quiet.ts eases them. Pure. */
import type { HerLifeActivity } from '../../stage';
import { QUIET_AT, QUIET_CHANNELS, QUIET_LOOK_KNOBS as K, type QuietChannel, type QuietPose } from './knobs';
import type { QuietDrive } from './drive';

export const restingQuiet = (): QuietPose => ({ ...Object.fromEntries(QUIET_CHANNELS.map(c => [c, 0])) as QuietPose, atUser: 1, recenter: K.usualRecenter });
const SIDED: ReadonlySet<QuietChannel> = new Set(['yaw', 'roll', 'neckYaw', 'torsoYaw', 'eyeYaw']);

export interface QuietMoment {
  activity: HerLifeActivity; side: 1 | -1; drive: QuietDrive; looking: boolean;
  /** What is left of it (a hand on her, her words, a picked motion): the turn, and the face. */
  body: number; face: number;
  /** false: no eye bones: her head says where she looks. */
  eyes: boolean;
}

export function quietPose(m: QuietMoment): QuietPose {
  const at = QUIET_AT[m.activity] ?? QUIET_AT.company, out = restingQuiet(), size = m.drive.aside * m.body;
  const turn = m.looking ? K.lookTurn : 1, torso = m.looking ? K.lookTorso : 1;
  for (const c of ['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw'] as const) out[c] = (at[c] ?? 0) * size * turn;
  for (const c of ['torsoPitch', 'torsoYaw'] as const) out[c] = (at[c] ?? 0) * size * torso;
  const away = m.looking ? 0 : Math.min(1, m.body);
  out.atUser = 1 - (1 - (at.atUser ?? 1)) * away;
  out.recenter = K.usualRecenter + ((at.recenter ?? K.usualRecenter) - K.usualRecenter) * away;
  out.eyeYaw = (at.eyeYaw ?? 0) * size * (m.looking ? 0 : 1);
  out.eyePitch = (at.eyePitch ?? 0) * size * (m.looking ? 0 : 1);
  if (m.looking) {
    out.eyeYaw = -(out.yaw + out.neckYaw + out.torsoYaw); // her eyes come all the way to you; her head only most of it
    out.eyePitch = -0.5 * (out.pitch + out.neckPitch);
    out.roll -= K.lookTilt * m.drive.tilt * m.body;
  }
  if (!m.eyes) { out.yaw += 0.75 * out.eyeYaw; out.pitch += 0.6 * out.eyePitch; out.eyeYaw = 0; out.eyePitch = 0; out.recenter = K.usualRecenter; }
  const smile = m.looking ? Math.max(at.smile ?? 0, K.lookSmile) : at.smile ?? 0;
  out.smile = Math.min(0.85, smile * m.drive.smile) * m.face;
  out.lids = Math.min(0.5, (at.lids ?? 0) * (m.looking ? 0.4 : 1) + m.drive.lids) * m.face;
  if (m.side < 0) for (const c of SIDED) out[c] = -out[c];
  return out;
}

/** When she looks at you. The first one comes early (she has just settled); after a look she may settle on her other side. */
export class QuietLooks {
  private wait: number | null = null; private left = 0;
  side: 1 | -1 = 1;
  constructor(private readonly random: () => number = Math.random) {}
  get on(): boolean { return this.left > 0; }
  reset(side: 1 | -1 = 1): void { this.wait = null; this.left = 0; this.side = side; }
  /** A look before long (you just spoke, or let go of her). */
  soon(seconds: number): void { if (!this.on) this.wait = Math.min(this.wait ?? Infinity, seconds); }
  /** `free` false (a touch, her words, a picked motion): the look under way ends, and the next one waits. */
  frame(dt: number, drive: Pick<QuietDrive, 'every' | 'hold'>, free: boolean): boolean {
    this.wait ??= K.look.first * this.vary();
    if (!free) { this.left = 0; this.wait = Math.max(this.wait, 3); return false; }
    if (this.left > 0) {
      this.left -= dt;
      if (this.left <= 0) { this.left = 0; this.wait = drive.every * this.vary(); if (this.random() < K.look.switchSide) this.side = this.side === 1 ? -1 : 1; }
      return this.on;
    }
    // Her mood may have moved meanwhile: a long wait drawn before it shortens with it.
    this.wait = Math.min(this.wait, drive.every * (1 + K.look.jitter)) - dt;
    if (this.wait <= 0) this.left = drive.hold * this.vary();
    return this.on;
  }
  private vary(): number { return 1 + K.look.jitter * (2 * Math.min(1, Math.max(0, this.random())) - 1); }
}

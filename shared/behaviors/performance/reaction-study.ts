/**
 * Optional attention phrase for one requested smile. Seconds, radians and normalized lids.
 * No schedules, clocks, model data or random draws outside the current request.
 * The existing gaze owner tracks a changing target. Only the end of the lean waits behind it.
 */
import { PERFORMANCE_KNOBS } from './knobs';
import { earlyOn } from '../../foundation/early-features';
export type ReactionInput = {
  id: number; owner: object; actor: string; smile: boolean; blocked: boolean; x: number | null; voice: boolean; tilt?: number;
};
export type Accent = Readonly<{ roll: number; pitch: number; chest: number; lids: number }>;
export const QUIET: Accent = Object.freeze({ roll: 0, pitch: 0, chest: 0, lids: 0 });
const DEG = Math.PI / 180;
const ease = (s: number, start: number, width: number) => {
  const u = Math.min(1, Math.max(0, (s - start) / width));
  return u * u * (3 - 2 * u);
};

// The switch is PERFORMANCE_KNOBS.reaction.enabled (default off). Tests and a developer readout may override it (null: back to the knob).
// Never persisted. A change of the effective value also cancels paused scenes (generation).
const KNOB = PERFORMANCE_KNOBS.reaction;
let override: boolean | null = null, generation = 0;
export const reactionStudyOn = (): boolean => override ?? KNOB.enabled;
export function setReactionStudyEnabled(value: boolean | null): void {
  const before = reactionStudyOn();
  override = value;
  if (reactionStudyOn() !== before) generation++;
}

// A solo content beat may tilt less (PERFORMANCE_KNOBS.reaction.quietContentRoll, default off; same override/null rules as above). A phrase keeps the choice made when its beat was accepted.
let quietOverride: boolean | null = null;
export const quietContentRollOn = (): boolean => quietOverride ?? (KNOB.quietContentRoll || earlyOn('quiet-content-roll'));
export function setQuietContentRollEnabled(value: boolean | null): void { quietOverride = value; }

export class ReactionStudy {
  constructor(private readonly quietRoll = false) {}

  private version = generation;
  private lastId = 0;
  private owner: object | undefined;
  private actor = '';
  private age = 0;
  private live = false;
  private side = 0;
  private sideAt = 0;
  private releasedAt: number | null = null;
  private returned = false;
  private held: Accent = QUIET;
  private value: Accent = QUIET;
  private voice = 0;
  get moving(): boolean { return reactionStudyOn() && this.version === generation && this.live; }

  /** Only removes some of this beat's own smile-eyes weight, never a real blink. */
  get openForReturn(): number {
    if (!reactionStudyOn() || this.version !== generation || this.releasedAt === null || !this.returned) return 0;
    return KNOB.openMost * ease(this.age - this.releasedAt, 0, .12);
  }
  step(dt: number, cue: ReactionInput): Accent {
    const enabled = reactionStudyOn();
    const next = cue.id > this.lastId;
    const changed = this.owner !== undefined && (cue.owner !== this.owner || cue.actor !== this.actor);
    const switched = this.version !== generation;
    this.version = generation;
    this.owner = enabled && !cue.blocked ? cue.owner : undefined;
    this.actor = cue.actor;
    if (next) this.lastId = cue.id;
    if (!enabled || cue.blocked || (changed && !next) || cue.id !== this.lastId || (cue.x !== null && !Number.isFinite(cue.x))
        || !Number.isFinite(dt) || dt < 0 || dt > .25 || (switched && !next)) return this.stop();
    if (next) {
      if (!cue.smile) return this.stop();
      this.live = true;
      this.age = this.side = this.sideAt = this.voice = 0;
      this.releasedAt = null;
      this.returned = false;
      this.value = QUIET;
    }
    if (!this.live) return QUIET;
    const t = this.age += dt;
    // Hysteresis: one glance and one return per event. A new target across centre also recalls her.
    if (this.releasedAt === null) {
      // A missing sample neither arms nor recalls a glance. Time and release still advance.
      if (cue.x !== null && !this.side && Math.abs(cue.x) >= KNOB.glanceAt) { this.side = Math.sign(cue.x); this.sideAt = t; }
      this.returned = cue.x !== null && !!this.side && cue.x * this.side <= KNOB.backAt && cue.smile;
      if (!cue.smile || t >= KNOB.giveUpS || this.returned) {
        this.releasedAt = t;
        this.held = this.value;
      }
    }
    if (this.releasedAt !== null) {
      const s = t - this.releasedAt;
      if (s >= .55) { this.live = false; return QUIET; } // Keep the relaxed eyes through this smile's tail.
      return this.value = {
        lids: this.held.lids * (1 - ease(s, 0, .095)),
        roll: this.held.roll * (1 - ease(s, .095, .32)),
        pitch: this.held.pitch * (1 - ease(s, .06, .26)),
        chest: this.held.chest * (1 - ease(s, .16, .39)),
      };
    }
    // Keep speaking articulate. No blink, lip, yaw or hand channel is ever addressed.
    this.voice += ((cue.voice ? 1 : 0) - this.voice) * (1 - Math.exp(-dt / .10));
    const glance = this.side * ease(t - this.sideAt, .07, .25);
    const settle = ease(t, .42, .37);
    return this.value = {
      // Below WINDOW_BLINK.quietAbove. Do not reschedule a natural blink on release.
      lids: (.19 - .102 * settle) * ease(t, .085, .205) * (1 - .32 * this.voice),
      roll: (this.quietRoll ? KNOB.quietContentRollScale : 1) * DEG * ((cue.tilt === -1 ? -1 : 1) * (3.45 - 1.95 * settle) * ease(t, .13, .31) - 3.1 * glance),
      pitch: DEG * (3.2 - 2.6 * settle) * ease(t, .12, .29) * (1 - .4 * this.voice),
      chest: DEG * (1.85 - .88 * settle) * ease(t, .225, .32),
    };
  }

  stop(): Accent {
    this.owner = undefined;
    this.live = this.returned = false;
    this.held = this.value = QUIET;
    return QUIET;
  }
}

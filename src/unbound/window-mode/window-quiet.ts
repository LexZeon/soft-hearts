/**
 * Sitting beside you, on the stage (I-233, I-309; shared/behaviors/quiet-look/): while her mood view says she sits there (her own mark), she settles a little aside at her own
 * thing, and every so often looks at you: her eyes first, then her head, a small smile, held a while, and back. Without one nothing here touches the
 * frame. Goals only, each eased here first (critically damped), on top of her springs, her stance and the head's own rhythm, so coming, going, being
 * spoken to and a hand on her are one continuous move. A touch, her words, a picked face or motion and being hurt go first; asleep it is gone.
 * Pure: no DOM, no three.js.
 */
import { QUIET_CHANNELS, QUIET_LOOK_KNOBS as K, quietDrive, QuietLooks, quietPose, restingQuiet, type QuietChannel, type QuietPose, hurtShowing, type MoodView } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import { add, ease, type HurtGates } from './window-hurt';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowFaceFrame } from './window-face';

const EYES: ReadonlySet<QuietChannel> = new Set(['eyeYaw', 'eyePitch', 'atUser', 'recenter']);
const FACE: ReadonlySet<QuietChannel> = new Set(['smile', 'lids']);
const TORSO: ReadonlySet<QuietChannel> = new Set(['torsoPitch', 'torsoYaw']);
const still = (): QuietPose => ({ ...restingQuiet(), atUser: 0, recenter: 0 });

export class WindowQuiet {
  private now: QuietPose = restingQuiet();
  private speed: QuietPose = still();
  private weight = 0; private weightSpeed = 0; private pace = 1;
  private live = false; private around: number | null = null; private lookUp: string | null = null;
  private readonly looks: QuietLooks;
  constructor(random: () => number = Math.random) { this.looks = new QuietLooks(random); }

  /** What it plays now (diagnostics and tests). */
  get state(): { looking: boolean; weight: number; side: 1 | -1; pose: Readonly<QuietPose> } | null {
    return this.live ? { looking: this.looks.on, weight: this.weight, side: this.looks.side, pose: this.now } : null;
  }
  reset(): void { this.now = restingQuiet(); this.speed = still(); this.weight = this.weightSpeed = 0; this.live = false; this.around = null; this.lookUp = null; this.looks.reset(); }

  /** One frame laid on `frame` (changed in place). `yieldMouth`: speech takes the openings (window-expression.ts). */
  apply(dt: number, view: MoodView | null, gates: HurtGates, frame: WindowFaceFrame, rig: WindowFaceRig | null,
    yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const quiet = view?.expressions === true && view.fatigue?.sleeping !== true ? view.beside ?? null : null;
    if (!quiet && !this.live) return;
    if (!rig) { this.reset(); return; }
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    let goal = restingQuiet(), yielding = false;
    if (quiet && view) {
      if (!this.live) { this.live = true; this.looks.reset(quiet.since % 2 ? 1 : -1); }
      const drive = quietDrive(view, view.parameters.weights), hurt = hurtShowing(view) !== null;
      yielding = gates.touched || gates.speaking || gates.adjusting || hurt;
      const left = hurt || gates.adjusting ? 0 : gates.touched ? K.yields.touched : gates.speaking ? K.yields.speaking : gates.showing ? K.yields.shown : K.yields.none;
      const lookUp = view.herLife?.lookUp?.id ?? null; // you just spoke or typed: she is with you, and a look comes before long after it
      if (lookUp !== this.lookUp) { if (lookUp && this.lookUp !== null) this.looks.soon(6); this.lookUp = lookUp ?? ''; }
      const looking = this.looks.frame(step, drive, !yielding && !gates.headPicked);
      if (typeof gates.facing === 'number' && Math.abs(gates.facing) < 2) { // how she stands already turns her: less is left to turn
        const own = gates.facing - this.now.yaw - this.now.neckYaw - this.now.torsoYaw;
        this.around = this.around === null ? own : looking ? this.around : this.around + (own - this.around) * (1 - Math.exp(-1.2 * step));
      }
      this.pace = drive.pace;
      goal = quietPose({ activity: view.herLife?.activity ?? 'company', side: this.looks.side, drive, looking, body: gates.headPicked ? 0 : left, face: gates.facePicked || gates.showing ? 0 : left, eyes: gates.eyes });
      keepSeen(goal, this.around ?? 0);
    }
    for (const c of QUIET_CHANNELS) {
      // Her head takes its share of a look slowly, and lets go of it at once: it never swings after her eyes.
      const slowly = c === 'recenter' && goal.recenter > this.now.recenter;
      const omega = slowly ? K.omega.head * this.pace : (yielding ? Math.max(K.omega.yield * (TORSO.has(c) ? 0.6 : 1), EYES.has(c) ? K.omega.eyes : 0) : (EYES.has(c) ? K.omega.eyes : FACE.has(c) ? K.omega.face : TORSO.has(c) ? K.omega.body : K.omega.head) * this.pace);
      [this.now[c], this.speed[c]] = ease(this.now[c], this.speed[c], goal[c], omega, step);
    }
    [this.weight, this.weightSpeed] = ease(this.weight, this.weightSpeed, quiet ? 1 : 0, K.omega.head * this.pace, step);
    if (!quiet && this.weight < 1e-3 && QUIET_CHANNELS.every(c => Math.abs(this.now[c] - goal[c]) < 1e-3)) { this.reset(); return; }
    this.lay(frame, rig, yieldMouth);
  }

  private lay(frame: WindowFaceFrame, rig: WindowFaceRig, yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const p = this.now, at = Math.min(1, Math.max(0, p.atUser));
    if (p.smile > 1e-3 && rig.slots.mouthSmile !== undefined) {
      const slots: Partial<Record<MorphSlot, number>> = { mouthSmile: p.smile };
      yieldMouth(slots, {});
      frame.expr.mouthSmile = Math.min(1, Math.max(frame.expr.mouthSmile ?? 0, (slots.mouthSmile ?? 0) * (rig.scales.get(rig.slots.mouthSmile) ?? 1)));
    }
    if (frame.softFace && p.smile > 0) frame.softFace = { ...frame.softFace, joy: Math.max(frame.softFace.joy, Math.min(1, 0.6 * p.smile)) }; // the soft layer lifts her cheeks with it
    frame.softLids = Math.max(frame.softLids, Math.max(0, p.lids));
    frame.head = add(frame.head, p.pitch, p.yaw, p.roll);
    frame.neck = add(frame.neck, p.neckPitch, p.neckYaw, 0);
    frame.torso = add(frame.torso, p.torsoPitch, p.torsoYaw, 0);
    frame.gaze = { ...frame.gaze, pull: frame.gaze.pull * at, x: frame.gaze.x * at, y: frame.gaze.y * at, eyeYaw: frame.gaze.eyeYaw + p.eyeYaw, eyePitch: frame.gaze.eyePitch + p.eyePitch };
    frame.gazeRecenter = p.recenter;
    frame.idleRate = 1 - Math.min(1, Math.max(0, this.weight)) * (1 - K.idle);
  }
}

/** Her face stays to be seen, however her stance has turned her (`around`, rad). */
function keepSeen(p: QuietPose, around: number): void {
  const own = p.yaw + p.neckYaw + p.torsoYaw;
  if (Math.abs(own) < 1e-6) return;
  const share = Math.min(1, Math.max(0.3, (K.furthest - Math.sign(own) * around) / Math.abs(own)));
  p.yaw *= share; p.neckYaw *= share; p.torsoYaw *= share;
}

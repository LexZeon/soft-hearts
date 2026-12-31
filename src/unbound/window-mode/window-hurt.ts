/**
 * 闹别扭的样子 on the stage (I-263; shared/behaviors/hurt-look/): while her mood view carries a hurt, her face, head, upper body and look say
 * it in her own way; without one nothing here touches the frame. Goals only, and every goal is eased here first (critically damped), so
 * coming, going, being coaxed, a hand on her, her words and a look back at you are all one continuous move, on top of the figure's springs.
 * It never takes her away from you: a poke, a pat or a snack is answered first (her face and her look are that answer's at once, her body
 * most of the way round, and the hurt comes back after), she turns to you more as she speaks, a picked expression, a reply's beat or a taste
 * shows over it, and it is gone while she sleeps. Pure: no DOM, no three.js.
 */
import { fitHurt, HURT_CHANNELS, HURT_LOOK as K, hurtDrive, HurtPeeks, hurtPose, hurtShowing, hurtTemper, keepFaceSeen, restingPose, type HurtChannel, type HurtDrive, type HurtPose, type HurtTemper, deriveDispositions, type MoodView } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import type { Rot } from '../motion/generator';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowFaceFrame } from './window-face';

export interface HurtGates {
  /** A pull or a camera adjust has her body; a picked expression her face; a picked motion her head. */
  adjusting: boolean; facePicked: boolean; headPicked: boolean;
  /** A hand on her, a snack, a tap and the face it brought: her answer goes first. */
  touched: boolean;
  speaking: boolean;
  /** An expression of hers, a beat of her reply or a taste shows. */
  showing: boolean;
  /** false: no eye bones on this model. */
  eyes: boolean;
  /** Where her face points as last drawn (rad; ../her/head-facing.ts); absent: unknown. */
  facing?: number | null;
  /** How much of that is another look's own turn on its way back (rad; window-worried.ts, over her being jealous); absent: none. */
  aside?: number;
  /** And how much is her look turning her head (rad). */
  looked?: number;
  /** Another look has this hurt (window-negative.ts); absent: this one. */
  other?: boolean;
}
const QUICK: ReadonlySet<HurtChannel> = new Set(['eyeYaw', 'eyePitch', 'atUser', 'recenter']);
const BODY: ReadonlySet<HurtChannel> = new Set(['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw']);
const still = (): HurtPose => ({ ...restingPose(), atUser: 0, recenter: 0 });
export const add = (a: Rot | undefined, pitch: number, yaw: number, roll: number): Rot => ({ pitch: (a?.pitch ?? 0) + pitch, yaw: (a?.yaw ?? 0) + yaw, roll: (a?.roll ?? 0) + roll });

export class WindowHurt {
  private now: HurtPose = restingPose();
  private speed: HurtPose = still();
  private weight = 0; private weightSpeed = 0;
  private live = false;
  private side: 1 | -1 = 1;
  private coaxed = 0;
  /** Where her face points without this layer's own turn (settled slowly; held during a look back). */
  private around: number | null = null;
  private drive: HurtDrive | null = null;
  private temper: HurtTemper | null = null;
  private readonly peeks = new HurtPeeks();

  /** What it plays now (diagnostics and tests). */
  get state(): { temper: HurtTemper; weight: number; peek: boolean; drive: HurtDrive } | null {
    return this.live && this.temper && this.drive ? { temper: this.temper, weight: this.weight, peek: this.peeks.on, drive: this.drive } : null;
  }
  reset(): void { this.now = restingPose(); this.speed = still(); this.weight = this.weightSpeed = 0; this.live = false; this.drive = null; this.temper = null; this.around = null; this.peeks.reset(); }

  /** One frame laid on `frame` (changed in place). `yieldMouth`: speech takes the openings (window-expression.ts). */
  apply(dt: number, view: MoodView | null, gates: HurtGates, frame: WindowFaceFrame, rig: WindowFaceRig | null,
    yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const hurt = gates.other ? null : hurtShowing(view);
    if (!hurt && !this.live) return;
    if (!rig) { this.reset(); return; }
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    let goal = restingPose();
    if (hurt && view) {
      if (!this.live) { this.live = true; this.peeks.reset(); this.coaxed = hurt.coaxed; this.side = sideOf(hurt.cause); }
      const temper = this.temper = hurtTemper(deriveDispositions(view.parameters)), tired = view.fatigue;
      const drive = this.drive = hurtDrive({ temper, depth: hurt.depth, coaxed: hurt.coaxed, felt: hurt.felt, baseline: view.parameters.baseline, evidence: view.parameters.evidence.level, expression: view.snapshot.intensity.expression,
        tired: tired ? { A: tired.A, drowsy: tired.phase === 'drowsy' } : null });
      if (hurt.coaxed > this.coaxed) this.peeks.soon(0.6);
      this.coaxed = hurt.coaxed;
      const y = gates.touched ? K.yields.touched : gates.showing ? K.yields.shown : gates.speaking ? K.yields.speaking : K.yields.none;
      const peek = this.peeks.frame(step, drive, !gates.adjusting && !gates.touched);
      if (typeof gates.facing === 'number' && Math.abs(gates.facing) < 2) { // past that: her back, or a head bone that is not drawn face on
        const now = gates.facing - this.now.yaw - this.now.neckYaw - this.now.torsoYaw;
        this.around = this.around === null ? now : peek ? this.around : this.around + (now - this.around) * (1 - Math.exp(-K.furthest.settle * step));
      }
      goal = hurtPose({ temper, kind: hurt.kind, side: this.side, drive, peek, eyes: gates.eyes,
        body: gates.adjusting || gates.headPicked ? 0 : y.body, face: gates.facePicked ? 0 : y.face, away: gates.adjusting ? 0 : y.away });
      if (this.around !== null) keepFaceSeen(goal, this.around, drive.size, peek);
    }
    const pace = this.drive?.speed ?? 1;
    const omega = (c: HurtChannel) => gates.touched ? BODY.has(c) ? K.omega.touchedBody : K.omega.touchedFace : (QUICK.has(c) ? K.omega.eyes : this.peeks.on && BODY.has(c) ? K.omega.peek : K.omega.body) * pace;
    for (const c of HURT_CHANNELS) [this.now[c], this.speed[c]] = ease(this.now[c], this.speed[c], goal[c], omega(c), step);
    [this.weight, this.weightSpeed] = ease(this.weight, this.weightSpeed, hurt ? 1 : 0, K.omega.body * pace, step);
    if (!hurt && this.weight < 1e-3 && HURT_CHANNELS.every(c => Math.abs(this.now[c] - goal[c]) < 1e-3)) { this.reset(); return; }
    this.lay(frame, rig, yieldMouth);
  }

  private lay(frame: WindowFaceFrame, rig: WindowFaceRig, yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const p = this.now, w = Math.min(1, Math.max(0, this.weight)), names = (rig.morphNames ?? []).map(name => name.toLowerCase());
    const fit = fitHurt(p, { slot: slot => rig.slots[slot] !== undefined, named: list => list.split('|').some(name => names.includes(name.toLowerCase())) }, this.side);
    // No smile of an idle or an accent shows through it; one she means (a beat, a pat she takes) does.
    const smileLeft = 1 - 0.85 * Math.min(1, Math.max(0, p.hush));
    for (const slot of ['smileEyes', 'mouthSmile'] as const) if (frame.expr[slot] !== undefined) frame.expr[slot] = frame.expr[slot]! * smileLeft;
    yieldMouth(fit.slots, fit.named);
    for (const [slot, value] of Object.entries(fit.slots) as [MorphSlot, number][]) if (rig.slots[slot] !== undefined)
      frame.expr[slot] = Math.min(1, Math.max(frame.expr[slot] ?? 0, value * (rig.scales.get(rig.slots[slot]!) ?? 1)));
    for (const [name, value] of Object.entries(fit.named)) if (value > 0) frame.exprNamed[name] = Math.max(frame.exprNamed[name] ?? 0, value);
    frame.softLids = Math.max(frame.softLids, fit.lids);
    frame.head = add(frame.head, p.pitch + fit.head.pitch, p.yaw + fit.head.yaw, p.roll + fit.head.roll);
    frame.neck = add(frame.neck, p.neckPitch, p.neckYaw, 0);
    frame.torso = add(frame.torso, p.torsoPitch, p.torsoYaw, 0);
    // Her look: the cursor keeps the share the pose leaves it; the glances of thinking and of her mood go with it.
    const left = 1 - w * (1 - Math.min(1, Math.max(0, p.atUser)));
    frame.gaze = { ...frame.gaze, pull: frame.gaze.pull * left, x: frame.gaze.x * left, y: frame.gaze.y * left, eyeYaw: frame.gaze.eyeYaw + p.eyeYaw, eyePitch: frame.gaze.eyePitch + p.eyePitch };
    frame.gazeRecenter = p.recenter;
    frame.idleRate = 1 - w * (1 - (this.drive?.idle ?? 1));
    // The soft layer reads the same face: the pout's cheeks, the slump of a sad one.
    if (frame.puff && p.pout > 0) frame.puff = { ...frame.puff, pout: Math.max(frame.puff.pout, Math.min(1, p.pout)) };
    if (frame.softFace && p.sad > 0) frame.softFace = { ...frame.softFace, sad: Math.max(frame.softFace.sad, Math.min(1, p.sad)) };
  }
}

/** Which way she turns: the same all through one hurt. */
function sideOf(cause: string): 1 | -1 { let h = 7; for (let i = 0; i < cause.length; i++) h = (h * 31 + cause.charCodeAt(i)) | 0; return h & 1 ? 1 : -1; }

/** Critically damped toward `goal`, exact for any step: 30 and 60 frames a second agree. */
export function ease(x: number, v: number, goal: number, omega: number, dt: number): [number, number] {
  if (dt <= 0) return [x, v];
  const d = x - goal, j = v + omega * d, e = Math.exp(-omega * dt);
  return [goal + (d + j * dt) * e, (v - omega * j * dt) * e];
}

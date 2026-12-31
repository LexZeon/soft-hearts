/**
 * She is not calm herself while you are in danger, on the stage (I-313; shared/behaviors/worried-look/): her brows and her eyes, her breath, her
 * shoulders, a step of her whole body toward you, a hand at her chest and one out to you. It begins with the frame the help card is told in, never
 * with her reply, and lies over how she stands, over a hurt and over her sitting beside you, all of which wait (window-held-looks.ts).
 * Goals only, each eased here first (critically damped, exact for any step) on top of the figure's springs: worse, over, a hand on her, her words
 * are one continuous move from where she is. Her eyes stay on you through all of it. Without it nothing here touches the frame.
 * Any model: a face without a shape says it with another (fitTaste), a body whose arms cannot be carried keeps them. Pure: no DOM, no three.js.
 */
import { deriveDispositions, fitTaste, FRESH_MS, herMoodNow, restingWorry, TASTE_CHANNELS, unblaming, WORRY_CHANNELS, WORRY_LOOK_KNOBS as K, WORRIED_LOOK, WIDE_SHAPES, worryDrive, WorryPlay, worryShowing,
  type MoodView, type TasteSample, type WorryChannel, type WorryDrive, type WorryPose, type WorryStage } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import { EYES_SPREAD } from '../../../shared/stage';
import type { HandTarget } from '../arm-reach-types';
import { add, ease, type HurtGates } from './window-hurt';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowFaceFrame } from './window-face-types';
import { seedOf } from './window-performance';

const DEG = Math.PI / 180, BODY_M = 1.58; // her hips are asked in meters of a usual body (the figure scales it)
const FACE: ReadonlySet<WorryChannel> = new Set(['sad', 'knit', 'browUp', 'wide', 'down', 'open', 'o', 'smile', 'lids', 'hush', 'worse']);
const EYES: ReadonlySet<WorryChannel> = new Set(['eyeYaw', 'eyePitch']);
const HANDS: ReadonlySet<WorryChannel> = new Set(['chest', 'reach', 'hold', 'lets']);
const NO_FACE = Object.fromEntries(TASTE_CHANNELS.map(c => [c, 0])) as TasteSample;
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));

export class WindowWorried {
  private readonly play = new WorryPlay();
  private now: WorryPose = restingWorry();
  private speed: WorryPose = restingWorry();
  private w = 0; private wSpeed = 0;
  /** Her second hand: over the first at her chest (left where it was it hung in the air), alone there while the first is out to you. */
  private second = 0; private secondSpeed = 0; private out = 0; private outSpeed = 0;
  /** How high the one held out goes: the readier she is to reach out. */
  private high = 0;
  private turn = 0; private turnSpeed = 0;
  private around: number | null = null;
  private stage: WorryStage | null = null;
  private drive: WorryDrive | null = null;
  private arriving = false;
  /** The most the cursor may pull at her look: no more than when you said it, whatever lets go of it under this (she was looking elsewhere, jealous); given back as she calms down, not hours later when it is off her mind. */
  private pulled = 1; private pull = 1;
  /** Her eyes go by the turn her bones have, no longer by the turn asked of them (0..1; eased back after), and by how much they were ahead of her bones when you said it (eased away). */
  private held = 0; private heldSpeed = 0; private ahead = { yaw: 0, pitch: 0 }; private aheadSpeed = { yaw: 0, pitch: 0 };
  private quick = 1; private pace: readonly [number, number] = WORRIED_LOOK.kept.omega;

  /** How far a look of her own goes at most where she is (rad; full screen cuts it, out-face.ts `glance`): what was asked of her eyes past that never reached them. */
  reach = { yaw: Infinity, pitch: Infinity };
  /** 0..1: how much of her it has now (what else would move her face or her eyes keeps the rest). */
  get weight(): number { return this.w; }
  /** What it plays now (diagnostics and tests). */
  get state(): { stage: WorryStage; weight: number; now: Readonly<WorryPose>; drive: WorryDrive } | null { return this.stage && this.drive ? { stage: this.stage, weight: this.w, now: this.now, drive: this.drive } : null; }
  reset(): void { this.play.reset(); this.now = restingWorry(); this.speed = restingWorry(); this.w = this.wSpeed = this.held = this.heldSpeed = this.second = this.secondSpeed = this.out = this.outSpeed = this.turn = this.turnSpeed = 0; this.around = null; this.stage = null; this.drive = null; }

  /** Nothing of her is seen now (a face just made, a window put away): the next frame has her face as she is by then, not on its way there: she was not calm in between. Her body and her hands come from where they are, as always. */
  arrive(): void { this.arriving = true; }

  /** One frame laid on `frame` (changed in place). `yieldMouth`: speech takes the openings (window-expression.ts). */
  apply(dt: number, view: MoodView | null, gates: HurtGates, frame: WindowFaceFrame, rig: WindowFaceRig | null,
    yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const worry = view?.fatigue?.sleeping === true ? null : worryShowing(view), there = this.arriving && (!worry || worry.ageMs >= FRESH_MS); this.arriving = false;
    if (!worry && !this.stage) { this.pull = frame.gaze.pull; return; }
    if (!rig) { this.reset(); return; }
    const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    let goal = restingWorry(), breath = 0, secondGoal = 0, outGoal = 0, turnGoal = 0;
    if (worry && view) {
      if (!this.stage) { this.play.reseed(seedOf(view.characterId)); this.pulled = clamp(this.pull, 0, 1); const b = this.back(frame); this.ahead = b ? { yaw: b.asked.yaw - b.shown.yaw, pitch: b.asked.pitch - b.shown.pitch } : { yaw: 0, pitch: 0 }; this.aheadSpeed = { yaw: 0, pitch: 0 }; }
      this.drive = worryDrive(deriveDispositions(view.parameters), herMoodNow(view), view.snapshot.intensity?.expression);
      const moment = this.play.frame(step, worry, this.drive);
      goal = moment.goal; breath = moment.breath; this.quick = moment.quick; this.stage = moment.stage; this.pace = WORRIED_LOOK[moment.stage].omega;
      const y = gates.touched ? K.yields.touched : gates.showing ? K.yields.shown : gates.speaking ? K.yields.speaking : K.yields.none, to = worry.visitor ? K.visitor : null;
      const body = gates.adjusting || gates.headPicked ? 0 : y.body * (to?.body ?? 1), face = gates.facePicked ? 0 : y.face * (to?.face ?? 1), hands = gates.adjusting ? 0 : to?.hands ?? 1;
      for (const c of WORRY_CHANNELS) if (c !== 'rate') goal[c] *= FACE.has(c) ? face : EYES.has(c) ? (gates.eyes ? 1 : 0) : HANDS.has(c) ? hands : body;
      secondGoal = goal.chest * (1 - clamp(goal.lets, 0, 1)); // over, the second lets go first
      // Who she is decides what the first hand does: out to you at once; held back, and then it does come; or only half of the way, and there it stays.
      const shy = this.drive.shy >= K.halfFrom, ready = this.play.sinceS >= this.drive.reachAfterS + K.lateS;
      if (this.out < 0.02) this.high = this.drive.reach >= K.reachesFrom ? 1 : K.lateHigh;
      outGoal = this.drive.reach >= K.reachesFrom ? goal.reach : !ready ? 0 : Math.min(shy ? K.half : 1, goal.reach); if (shy || this.drive.reach >= K.reachesFrom) goal.hold = 0;
      // However her stance has turned her, her face is to you.
      if (typeof gates.facing === 'number' && Math.abs(gates.facing) < 2) {
        const own = gates.facing - (gates.aside ?? 0) - (gates.looked ?? 0) - this.turn - this.now.yaw * DEG - this.now.torsoYaw * DEG;
        this.around = this.around === null ? own : this.around + (own - this.around) * (1 - Math.exp(-1.5 * step));
        turnGoal = -(this.around - clamp(this.around, -K.furthestYaw * DEG, K.furthestYaw * DEG)) * body;
      }
    }
    const [bodyOmega, faceOmega] = this.pace;
    for (const c of WORRY_CHANNELS) {
      if (there && (FACE.has(c) || EYES.has(c))) { this.now[c] = goal[c]; this.speed[c] = 0; continue; }
      const omega = EYES.has(c) ? 16 : HANDS.has(c) ? bodyOmega * 1.4 : FACE.has(c) ? faceOmega * (gates.touched ? 1.4 : this.quick) : bodyOmega * this.quick;
      [this.now[c], this.speed[c]] = ease(this.now[c], this.speed[c], goal[c], omega, step);
    }
    const whole = worry ? Math.min(1, goal.hush + 0.3) : 0; [this.w, this.wSpeed] = there ? [whole, 0] : ease(this.w, this.wSpeed, whole, faceOmega, step);
    [this.second, this.secondSpeed] = ease(this.second, this.secondSpeed, secondGoal, bodyOmega, step);
    [this.out, this.outSpeed] = ease(this.out, this.outSpeed, outGoal, bodyOmega * 1.15, step);
    [this.turn, this.turnSpeed] = ease(this.turn, this.turnSpeed, turnGoal, bodyOmega, step);
    if (!worry && this.w < 1e-3 && this.held < 1e-3 && this.pulled > 0.99 && Math.abs(this.turn) < 1e-3 && WORRY_CHANNELS.every(c => Math.abs(this.now[c]) < 1e-3)) { this.reset(); return; }
    if (!worry || this.stage === 'eased' || this.stage === 'kept') this.pulled = 1 - (1 - this.pulled) * Math.exp(-K.pullBack * step);
    [this.held, this.heldSpeed] = worry ? [1, 0] : ease(this.held, this.heldSpeed, 0, K.holdsBy, step);
    for (const axis of ['yaw', 'pitch'] as const) [this.ahead[axis], this.aheadSpeed[axis]] = ease(this.ahead[axis], this.aheadSpeed[axis], 0, K.holdsBy, step);
    this.lay(frame, rig, breath, yieldMouth);
  }

  private back(frame: WindowFaceFrame): WindowFaceFrame['gaze']['back'] {
    const b = frame.gaze.back, r = this.reach;
    return b && { asked: { yaw: clamp(b.asked.yaw, -r.yaw, r.yaw), pitch: clamp(b.asked.pitch, -r.pitch, r.pitch) }, shown: b.shown };
  }

  private lay(frame: WindowFaceFrame, rig: WindowFaceRig, breath: number, yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const left = 1 - clamp(this.w, 0, 1), names = (rig.morphNames ?? []).map(name => name.toLowerCase()), up = (v: number) => clamp(v, 0, 1);
    const wideOwn = [...WIDE_SHAPES.split('|'), 'eyeWideLeft'].some(name => names.includes(name.toLowerCase())), spread = !wideOwn && names.includes(EYES_SPREAD.toLowerCase()), p = spread || names.includes('fcl_brw_sorrow') ? unblaming(this.now) : this.now; // a VRoid's face, by either way it comes
    const fit = fitTaste({ ...NO_FACE, sad: up(p.sad), angry: up(p.knit), browUp: up(p.browUp), wide: up(p.wide) * (wideOwn ? 1 : spread ? 0 : K.wideBySurprise), down: up(p.down), open: up(p.open), o: up(p.o + K.breath.mouth * (breath - 0.5) * Math.max(0, p.breath - 1)), smile: up(p.smile), lids: up(p.lids) },
      { slot: slot => rig.slots[slot] !== undefined, named: list => list.split('|').some(name => names.includes(name.toLowerCase())) }, this.play.side);
    if (spread && p.wide > 0) fit.named[EYES_SPREAD] = up(p.wide); // the lids alone
    const smileLeft = 1 - 0.95 * up(p.hush); // no smile of an idle, an accent or a line shows through it
    for (const slot of ['smileEyes', 'mouthSmile'] as const) if (frame.expr[slot] !== undefined) frame.expr[slot] = frame.expr[slot]! * smileLeft;
    if (frame.fullSmileEyes !== undefined) frame.fullSmileEyes *= smileLeft;
    frame.notCalm = 0.95 * up(p.hush); // her small things are laid over this (window-proc-life.ts)
    yieldMouth(fit.slots, fit.named);
    for (const [slot, value] of Object.entries(fit.slots) as [MorphSlot, number][]) if (rig.slots[slot] !== undefined)
      frame.expr[slot] = Math.min(1, Math.max(frame.expr[slot] ?? 0, value * (rig.scales.get(rig.slots[slot]!) ?? 1)));
    for (const [name, value] of Object.entries(fit.named)) if (value > 0) frame.exprNamed[name] = Math.max(frame.exprNamed[name] ?? 0, value);
    frame.softLids = Math.max(frame.softLids * (1 - 0.7 * up(p.wide)), fit.lids);
    // Her breath: her shoulders and her chest carry it, quick and shallow when she is frightened for you.
    const air = (breath - 0.5) * up(p.breath);
    frame.head = add(frame.head, p.pitch * DEG + fit.head.pitch - 0.35 * DEG * air, p.yaw * DEG + fit.head.yaw + 0.55 * this.turn, p.roll * DEG + fit.head.roll);
    frame.neck = add(frame.neck, p.neckPitch * DEG, 0, 0);
    frame.torso = add(frame.torso, p.torsoPitch * DEG - 1.1 * DEG * air, p.torsoYaw * DEG + 0.45 * this.turn, p.torsoRoll * DEG);
    frame.shoulders = { up: (frame.shoulders?.up ?? 0) + (p.shoulderUp + K.breath.up * air) / 1000, forward: (frame.shoulders?.forward ?? 0) + p.shoulderIn / 1000 };
    if (p.forward || p.dip) { const at = frame.pelvis ?? { lateral: 0, forward: 0, vertical: 0 }; frame.pelvis = { ...at, forward: at.forward + p.forward / 1000 * BODY_M, vertical: at.vertical - p.dip / 1000 * BODY_M }; }
    // Her eyes are on you: neither the cursor nor a thought takes them away.
    // What only takes a turn of hers back off them stays for as long as her bones have that turn (her eyes alone: her head comes round by itself). Let go of with the rest, they swung out with her face, 23 degrees off you to 45, for two seconds (jealous when you say it).
    const b = this.back(frame); if (b) frame.eyesHold = { yaw: this.held * (b.shown.yaw + this.ahead.yaw - b.asked.yaw * left), pitch: this.held * (b.shown.pitch + this.ahead.pitch - b.asked.pitch * left) };
    const g = frame.gaze, cursor = K.cursor + (1 - K.cursor) * left;
    frame.gaze = { ...g, pull: Math.min(g.pull, this.pulled) * cursor, x: g.x * left, y: g.y * left, eyeYaw: g.eyeYaw * left + p.eyeYaw * DEG, eyePitch: g.eyePitch * left + p.eyePitch * DEG };
    frame.idleRate = (frame.idleRate ?? 1) * (1 - this.w * (1 - clamp(p.rate || 1, 0, 1)));
    this.hands(frame);
    if (frame.softFace && p.sad > 0) frame.softFace = { ...frame.softFace, sad: Math.max(frame.softFace.sad, up(p.sad) * 0.8) };
  }

  /** Both hands at her chest, one over the other; when it is urgent one who reaches out holds the first out to you. A hand her words move, or that is held, is not hers to give. */
  private hands(frame: WindowFaceFrame): void {
    const p = this.now; if (p.chest < 0.02 && this.second < 0.02) return;
    const first = this.play.side > 0 ? 'right' : 'left', other = first === 'right' ? 'left' : 'right';
    const over = 1 - clamp(this.out, 0, 1), at = (weight: number, slide: number, off = 0): HandTarget | null => weight < 0.02 ? null
      : { pose: 'chest', weight: clamp(weight, 0, 1), wave: clamp(p.hold, 0, 1), slide: clamp(slide, 0, 1), ...(slide > 0 ? { high: this.high } : {}), ...(off ? { offset: { x: 0, y: -K.over.down * off, z: K.over.out * off } } : {}) };
    const had = frame.hands ?? { left: null, right: null };
    frame.hands = { ...had, [first]: had[first] ?? at(p.chest, this.out), [other]: had[other] ?? at(this.second, 0, over) };
  }
}

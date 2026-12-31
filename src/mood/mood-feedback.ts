import { clamp, damp, dampCritical } from '../stage';
import { getBlushAmount, type MoodBlushSnapshot, type MoodChannel, type MoodContext, type MoodEventSnapshot } from '../../shared/foundation/mood';
import type { CheekPinchFeedback } from './CheekPinch';
import { IdleGesturePerformer } from '../../shared/behaviors/idle-gesture/perform'; // direct, not via ../../shared/stage: window only; through the page the host bundle would take it (docs/claude/2026-11-16-overhaul-parts-4.md)
import type { IdleGestureStage, IdleGestureView } from '../../shared/stage';
import { FeedEatPerformer } from '../../shared/initiative';
import { LabelBlend } from './mood-face/label-blend';
import { MOOD_FACE_KNOBS } from './mood-face/knobs';
import { FaceMoodReading } from './mood-face/reading';
import { anchorWeights } from './mood-face/anchors';
import type { LabelWeight } from './mood-face/label-blend';
import type { FeedCueView, FeedEatStage } from '../../shared/initiative';

export interface MoodContact {
  contact: boolean;
  /** Local pre-contact progress only; never an accepted host interaction. */
  hover?: number;
  feeding: boolean;
  prepared: boolean;
  /** Feeding only: how close the snack is to the mouth (0 far .. 1 at the mouth). */
  near?: number;
  /** Feeding only: the snack was accepted (the bite); she chews with a nearly closed "mm" mouth. */
  accepted?: boolean;
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  speed: number;
  pinch?: CheekPinchFeedback;
}
export interface StageMoodState {
  mood: string;
  phase: string;
  expressive: boolean;
  face: number;
  posture: number;
  playful: number;
  gaze?: number;
  attention?: boolean;
  /** #11: how she does this look or small motion (MoodView.idleGesture); absent: the old light sway. */
  gesture?: IdleGestureView | null;
  /** A brief host-owned acknowledgement, independent of channel saturation. */
  responding: boolean;
  /** Main mood stays in `mood`; a companion only modifies its rendering. */
  companion?: string | null;
  /** How strong that companion is (MoodSnapshot.tendencies: 0 at her own baseline, about 1 ten points above it). */
  lift?: number;
  context?: MoodContext;
  trend?: Partial<Record<MoodChannel, number>>;
  fast?: Partial<Record<MoodChannel, 'up' | 'down' | 'steady'>>;
  fastThreshold?: number;
  trendResponse?: number;
  event?: MoodEventSnapshot | null;
  blush?: MoodBlushSnapshot | null;
  /** #32: how she eats the snack being fed now (MoodView.feedCue); absent: exactly the old mouth, chew and head. */
  feed?: FeedCueView | null;
  /**
   * I-073: the mood's numbers and longing. With them the idle smile follows the numbers (mood-face/anchors.ts), as the
   * other face sliders do; without them (older callers, unit tests) it follows the label as before.
   */
  values?: Partial<Record<MoodChannel, number>>;
  longing?: number;
}
export const EMPTY_CONTACT: MoodContact = { contact: false, feeding: false, prepared: false, x: 0, y: 0, velocityX: 0, velocityY: 0, speed: 0 };

/**
 * B05: how long a pat survives the pointer briefly leaving the scalp (s). A
 * stroke regularly overshoots the hit ellipse or crosses its edge while the
 * head itself moves; each such exit used to drop the enjoyed eye closure to
 * zero and back, which read as trembling eyelids.
 */
export const PAT_HOLD = 0.35;
/**
 * 2026-11-19: once a pat has lasted PAT_DEEP_AFTER seconds without a real
 * break (exits within PAT_HOLD do not count) and she is comfortable, the enjoyed closure grows over PAT_DEEP_RAMP seconds
 * to PAT_DEEP_CLOSE of her own full amount (a squint almost shut); a fresh or uncomfortable pat stays at the old ~0.38.
 * Local rhythm only; it reads the companion label and writes nothing about the mood. docs/claude/2026-11-19-pat-eyes-close.md
 */
export const PAT_DEEP_AFTER = 1.5;
export const PAT_DEEP_RAMP = 1;
export const PAT_DEEP_CLOSE = 0.92;
/** B06: fully prepared mouth opening, and the share shown while the snack approaches. */
export const FEED_OPEN = 0.85;
export const FEED_ANTICIPATION = 0.55;
/** B06 eating: a nearly closed "mm" mouth that chews a little (peak opening, chews per second). */
export const CHEW_OPEN = 0.14;
export const CHEW_RATE = 2.6;
/**
 * R29 (docs/claude/2026-11-06-reunion-brow-jump.md): the mood face's troubled brow (困る) follows its target critically
 * damped at this ω (1/s) instead of stepping to it. 16 is the fastest whose first frame at 30 fps is at most ~10% of the
 * way (1 - (1 + ω/30)·e^(-ω/30) ≈ 0.10; 60 fps ≈ 3%); 90% of the way after ≈ 3.89 / ω ≈ 0.24 s at any frame rate, no overshoot.
 */
export const MOOD_BROW_OMEGA = 16;
/** Below this distance (and speed) the brow lands exactly on its target, so a released brow is exactly 0 (the drowsy brow waits for it). */
const BROW_LAND = 1e-4;
const smoothstep = (value: number) => { const t = Math.min(1, Math.max(0, value)); return t * t * (3 - 2 * t); };
/** Adds a layer that is exactly 0 when idle without touching the other value at all (bit-identical frames, -0 included). */
const plus = (value: number, layer: number) => layer === 0 ? value : value + layer;
const PLEASANT = /^(亲近|满足|愉快|兴奋|释然|close|comfortable|comfort|happy|excited|reunion|affection|content|relieved)$/;
const SERIOUS = /^(关切|担心|紧张|失落|不满|伤感|想念|害怕|concerned|disappointed|upset|sad|longing|tense-expectation|afraid)$/;
/** The labels whose share of the mood's reading reads as sad in her body (the soft layer's slump): their own weight. */
const SLUMPS: Readonly<Record<string, number>> = Object.freeze({ sad: 1, 伤感: 1, disappointed: 0.8, 失落: 0.8, longing: 0.4, 想念: 0.4 }); // ui-zh-ok: mood labels as data
const SAD = /^(sad|disappointed|伤感|失落)$/;
/** The companions that say she is above her own baseline and pleased (shared/foundation/mood.ts tendencies). */
const PLEASED: ReadonlySet<string> = new Set(['close', 'comfortable', 'playful']);
/** How strong the companion is (1: about ten points above her own baseline) from which a stroke narrows her eyes by all of the feeling (I-306). */
const FELT_LIFT = 1;

/** Local, bounded offsets. Never changes a VMD, camera, window or internal mood. */
export class MoodFeedback {
  private angle = { x: 0, y: 0, z: 0 };
  private velocity = { x: 0, y: 0, z: 0 };
  private smile = 0;
  private eyelids = 0;
  private mouth = 0;
  private mouthOwner = 0;
  /** R29: the troubled brow as shown, and its speed (MOOD_BROW_OMEGA). */
  private sadness = 0;
  private readonly sadnessVelocity = { brow: 0 };
  /** Twitch round 3: the primary and companion labels the face drifts between (mood-face/label-blend.ts). */
  private readonly primaryDrift = new LabelBlend();
  private readonly companionDrift = new LabelBlend();
  /** I-073: what the face reads of the mood and its weights over the typical states (same rules as the face sliders). */
  private readonly reading = new FaceMoodReading();
  private readonly anchors: LabelWeight[] = [];
  /** Seconds of the current bite (B06 chewing); 0 when not eating. */
  private chew = 0;
  private chewWeight = 0;
  private contactAttention = 0;
  private feedingAttention = 0;
  /** R29f: the attention weights follow critically damped (speed carried), see frame(). */
  private readonly attentionVelocity = { contact: 0, feeding: 0 };
  /** Time since the last real (non-feeding) contact; the pat's last pointer position eases out. */
  private patGap = Infinity;
  private patTime = 0;
  private patX = 0;
  private patY = 0;
  private elapsed = 0;
  private eventId = '';
  private eventAgeMs = 0;
  private blushId = '';
  private blushAgeMs = 0;
  private mutedBlushId = '';
  /**
   * #11: the stage side of the idle gesture (shared/behaviors/idle-gesture/perform.ts); #32: the stage side of how she eats
   * (shared/behaviors/feed-cue/perform.ts). Both injectable for their contract tests.
   */
  constructor(private readonly idle: IdleGestureStage = new IdleGesturePerformer(), private readonly eat: FeedEatStage = new FeedEatPerformer()) {}

  get attentionWeight(): number { return clamp(Math.max(this.contactAttention, this.feedingAttention), 0, 1); }
  /** A pat is on, or within its PAT_HOLD grace: owners that yield to contact keep yielding through a brief exit. */
  get patHolding(): boolean { return this.patGap <= PAT_HOLD; }
  get eyelidWeight(): number { return this.eyelids; }

  reset(): void {
    this.angle = { x: 0, y: 0, z: 0 };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.smile = this.eyelids = this.mouth = this.mouthOwner = this.elapsed = this.chew = this.chewWeight = this.sadness = 0;
    this.sadnessVelocity.brow = 0;
    this.contactAttention = this.feedingAttention = 0;
    this.attentionVelocity.contact = this.attentionVelocity.feeding = 0;
    this.patGap = Infinity; this.patTime = 0; this.patX = this.patY = 0;
    this.eventId = this.blushId = this.mutedBlushId = '';
    this.eventAgeMs = this.blushAgeMs = 0;
    this.idle.reset();
    this.eat.reset();
    this.primaryDrift.reset(); this.companionDrift.reset(); this.reading.reset();
  }

  frame(delta: number, input: MoodContact, state: StageMoodState, faceBlocked = false, automaticHeadAllowed = true, mouthBlocked = faceBlocked) {
    const dt = Number.isFinite(delta) ? clamp(delta, 0, 0.1) : 0;
    this.elapsed += dt;
    const number = (v: number, lo: number, hi: number) => Number.isFinite(v) ? clamp(v, lo, hi) : 0;
    const active = input.contact && !input.feeding;
    const hover = !input.feeding ? number(input.hover ?? 0, 0, 1) : 0;
    // One stable pat envelope (B05): a brief exit keeps it; a real exit eases it
    // out from the last touched position instead of cutting the eyes, lids and
    // head target to their untouched values in one frame.
    if (active) this.patGap = 0; else this.patGap += dt;
    const holding = !input.feeding && !active && this.patGap <= PAT_HOLD;
    // How long this pat has lasted without a real break (a gap of at most PAT_HOLD keeps counting).
    this.patTime = active || holding ? this.patTime + dt : 0;
    const deepPat = smoothstep((this.patTime - PAT_DEEP_AFTER) / PAT_DEEP_RAMP);
    const attentionTarget = active || holding ? 1 : smoothstep(hover);
    // R29f: critically damped instead of first order (contact: ω 7 keeps the old peak speed of the eased pat weight,
    // 3.5/s; feeding: ω 10, the old lag 2 / ω = 1 / 5). The first
    // frame after a change moves gently and the speed builds up, so the head the attention hands back (the pointer
    // gaze after a snack or a pat) never starts at full speed.
    this.contactAttention = dampCritical(this.contactAttention, attentionTarget, 7, dt, this.attentionVelocity, 'contact');
    this.feedingAttention = dampCritical(this.feedingAttention, input.feeding ? 1 : 0, 10, dt, this.attentionVelocity, 'feeding');
    // Eased pat weight: an S-curve over the attention ramp, both on entry and on release.
    const touching = smoothstep(this.contactAttention);
    let x = number(input.x, -1, 1), y = number(input.y, -1, 1);
    if (active || hover > 0) { this.patX = x; this.patY = y; } else { x = this.patX; y = this.patY; }
    const vx = active ? number(input.velocityX, -3, 3) : 0, vy = active ? number(input.velocityY, -3, 3) : 0;
    const posture = number(state.posture, 0, 100) / 50;
    const playful = number(state.playful, 0, 100) / 50;
    // Twitch round 3 (mood-face/label-blend.ts): what the labels decide drifts from the old label to the new one;
    // A serious current label still clears an inherited smile, enjoyed eyes and playful movement at once, as before.
    const serious = SERIOUS.test(state.mood);
    const primaries = this.primaryDrift.frame(dt, state.mood, MOOD_FACE_KNOBS.driftSeconds);
    const companions = this.companionDrift.frame(dt, state.companion ?? '', MOOD_FACE_KNOBS.driftSeconds);
    const temporal = this.eventResponse(dt, state);
    const negative = temporal.negative;
    const positive = temporal.positive;
    const support = (state.context === 'support' || state.context === 'positive') && positive > 0;
    const acknowledges = (label: string) => state.responding && (PLEASANT.test(label) || (!SERIOUS.test(label) && support));
    const seriousness = this.primaryDrift.sum(label => SERIOUS.test(label) ? 1 : 0), acknowledging = this.primaryDrift.sum(label => acknowledges(label) ? 1 : 0);
    const wistfulness = this.companionDrift.sum(label => label === 'wistful' ? 1 : 0);
    const style = state.expressive ? playful * (1 - seriousness) : 0;
    const automatic = automaticHeadAllowed && state.expressive;
    const attention = state.attention ? 1 : 0;
    // #11: the look or small motion she picked plays out (its own smooth curves, through the same spring below); while it
    // owns this cue, the old fixed light sway and eye lift step aside. Without a picked gesture everything is as before.
    const idle = this.idle.frame(dt, state.attention ? state.gesture ?? undefined : undefined, automatic);
    const sway = !idle.owns;
    const eventDown = temporal.negative > 0 ? 0.012 * temporal.negative * seriousness : 0;
    // B06 phases of a feed (used below for the mouth): after the bite (accepted locally, or the host's eating phase) she chews.
    const eating = input.feeding && (input.accepted === true || state.phase === 'food-eating') && !mouthBlocked;
    const feedingMouth = input.feeding && !eating && state.phase !== 'food-eating' && !mouthBlocked;
    // #32: how she eats this snack (her pick on the host; exactly 1 / 0 without one): a slower, smaller mouth and chew once she
    // has had a few, and now and then a small head shake as it reaches her mouth (into the same head spring below).
    const eat = this.eat.frame(dt, { feeding: input.feeding, eating,
      holding: input.feeding && input.accepted !== true && state.phase !== 'food-eating' && (input.prepared || number(input.near ?? 0, 0, 1) >= 1) },
    state.feed, automaticHeadAllowed);
    // Position layer 6 degrees; velocity and rebound share a 12 degree total cap.
    // The automatic sway hands over to the pat by the same eased weight (no switch).
    const untouched = 1 - touching;
    const target = {
      x: plus((y * 0.075 + vy * (0.014 + 0.003 * style)) * touching + (automatic ? eventDown + 0.004 * wistfulness : 0) * untouched, idle.x * posture * untouched),
      y: plus(plus((x * 0.085 + vx * 0.014) * touching, idle.y * posture * untouched), eat.yaw * untouched),
      z: plus((-x * 0.04 - vx * (0.018 + 0.004 * style)) * touching + (automatic && sway ? acknowledging * Math.sin(this.elapsed * 2) * 0.018 * posture * (1 + positive * 0.3) * (1 - 0.4 * wistfulness)
        + (1 - acknowledging) * (attention ? Math.sin(this.elapsed * 1.3) * 0.006 * posture : 0) : 0) * untouched, idle.z * posture * untouched),
    };
    const steps = Math.max(1, Math.ceil(dt * 120));
    for (let step = 0; step < steps; step++) {
      const h = dt / steps;
      for (const key of ['x', 'y', 'z'] as const) {
        this.velocity[key] += ((target[key] - this.angle[key]) * 100 - this.velocity[key] * 17) * h;
        this.angle[key] += this.velocity[key] * h;
      }
    }
    const length = Math.hypot(this.angle.x, this.angle.y, this.angle.z);
    const limit = Math.PI / 15;
    if (length > limit) {
      const scale = limit / length;
      for (const key of ['x', 'y', 'z'] as const) { this.angle[key] *= scale; this.velocity[key] *= scale; }
    }
    const face = state.expressive ? number(state.face, 0, 100) / 50 : 0;
    // #11: the face she picked for a look or motion sets how much of the acknowledging smile shows (1 = as before).
    const ack = idle.owns ? idle.smile : 1;
    // I-073: the idle smile (no acknowledgement) is the share of pleasant typical states in the face's reading of the mood;
    // the acknowledgement (a reaction) still follows the label, as quick as before.
    const share = state.values ? this.shares(dt, state, primaries) : null, idleShare = share?.pleasant ?? null;
    let smileTarget = 0, eyeTarget = 0, deepWeight = 0;
    if (!faceBlocked) for (const p of primaries) for (const c of companions) {
      const weight = p.weight * c.weight, pleasant = PLEASANT.test(p.label), grave = SERIOUS.test(p.label), acknowledge = acknowledges(p.label);
      const wistful = c.label === 'wistful', comfortable = c.label === 'comfortable';
      smileTarget += weight * (grave ? 0
        : (acknowledge ? (pleasant ? (ack === 1 ? 0.27 : 0.16 + 0.11 * ack) : 0.09 * ack) : 0.16 * (idleShare ?? (pleasant ? 1 : 0))) * face * (1 + positive * 0.5) * (1 - negative * 0.75) * (wistful ? 0.65 : 1));
      if (pleasant && comfortable) deepWeight += weight;
      // I-306: under a stroke her eyes narrow by the feeling her smile reads too (share), not only by a pleasant name: with a pleasant
      // companion (above her own baseline) a calm label narrows them as far as that feeling goes, from nothing at her baseline to all of it
      // FELT_LIFT (a companion is there from the first hundredth of a point on: its name alone would switch the lids).
      const named = pleasant ? 0.38 * (comfortable ? 1.15 : 1) : grave && comfortable ? 0.05 : 0;
      const felt = !grave && PLEASED.has(c.label) ? 0.38 * (share?.pleasant ?? 0) * smoothstep(number(state.lift ?? 0, 0, 100) / FELT_LIFT) : 0;
      eyeTarget += weight * Math.max(named, felt) * face * touching;
    }
    // A long, comfortable pat: toward PAT_DEEP_CLOSE of her own full amount (face 1 = her usual expressiveness), never below the base.
    const deep = deepPat * Math.min(1, deepWeight);
    if (deep > 0 && !faceBlocked) eyeTarget += deep * Math.max(0, PAT_DEEP_CLOSE * Math.min(1, face) * touching - eyeTarget);
    // Enjoyment is stable throughout contact; instantaneous speed must not keep
    // reopening the lids every time it crosses the old 1.5 W/s boundary.
    // It also follows the one pat envelope above, so a stroke that leaves the scalp for a moment cannot flutter the lids.
    // A serious new topic cannot inherit the previous event's broad smile or enjoyed closed eyes (at once, not drifting).
    if (serious) {
      smileTarget = 0; eyeTarget = faceBlocked ? 0 : (state.companion === 'comfortable' ? 0.05 : 0) * face * touching;
      this.smile = 0; this.eyelids = Math.min(this.eyelids, eyeTarget);
    }
    this.smile = damp(this.smile, Math.min(0.7, smileTarget), 6, dt);
    this.eyelids = damp(this.eyelids, Math.min(0.75 + 0.25 * deep, eyeTarget), 6, dt);
    // B06: the mouth already opens while the snack approaches (by proximity),
    // opens fully once prepared, and closes on acceptance like a bite. Its
    // ownership weight lets the stage's mouth compositor fade lip-sync under it.
    // After the bite (accepted locally, or the host's eating phase) she chews with a nearly
    // closed mouth for as long as the bite lasts. It never depends on the read-aloud switch.
    // #32: the opening (only the opening: the bite closes as before) and the chew follow how she eats this snack; the chew's
    // clock advances by its pace, so a change of pace never jumps the chewing phase.
    const near = feedingMouth ? smoothstep(number(input.near ?? 0, 0, 1)) : 0;
    // The chew's clock keeps running while its weight fades after the bite (#32, R29): the old reset to 0 the moment the bite
    // ended dropped a mid-chew mouth by up to 0.11 in one frame.
    this.chew = eating || this.chewWeight > 1e-3 ? this.chew + dt * eat.chewRate : 0;
    this.chewWeight = damp(this.chewWeight, eating ? 1 : 0, 6, dt);
    // The bite closes like before; the small chew rides on top, so neither ever snaps.
    this.mouth = damp(this.mouth, feedingMouth ? (input.prepared ? FEED_OPEN : FEED_OPEN * FEED_ANTICIPATION * near) * eat.openSize : 0, feedingMouth ? 7 * eat.openRate : 7, dt);
    this.mouthOwner = damp(this.mouthOwner, eating ? 1 : feedingMouth ? Math.max(input.prepared ? 1 : 0, near) : 0, 8, dt);
    const chewing = this.chewWeight * CHEW_OPEN * eat.chewSize * (0.5 - 0.5 * Math.cos(2 * Math.PI * CHEW_RATE * this.chew));
    const blush = this.blushResponse(dt, state, faceBlocked);
    // The brow already follows critically damped (R29: zero speed at the start, ~0.25 s to 90%): it takes the labels as they are.
    const sadnessTarget = !faceBlocked && state.expressive ? face * (state.companion === 'wistful' ? 0.1 : SAD.test(state.mood) ? 0.18 : 0) : 0;
    const sadness = this.browFrame(sadnessTarget, dt);
    return {
      headX: this.angle.x, headY: this.angle.y, headZ: this.angle.z,
      smile: this.smile, eyelids: this.eyelids, mouth: Math.min(1, this.mouth + chewing), mouthOwner: this.mouthOwner, blush, sadness,
      // The cheeks chew with the mouth (the soft layer's puff reads this, read only): how big this chew is and where in it she is, on the mouth's own clock; null when not chewing.
      chew: this.chewWeight > 1e-3 ? { amount: this.chewWeight * eat.chewSize, phase: CHEW_RATE * this.chew } : null,
      // The soft layer's box reads these two (read only): the mood's reading as typical states, and a hand on her head (its brief exits included).
      share, patting: active || holding,
      gazeScale: 1 - this.attentionWeight,
      contact: clamp(this.contactAttention, 0, 1),
      eyeYaw: !faceBlocked && state.expressive ? plus(x * 0.025 * number(state.gaze ?? 50, 0, 100) / 50 * (1 - 0.4 * seriousness) * touching, idle.eyeYaw * number(state.gaze ?? 50, 0, 100) / 50 * untouched) : 0,
      eyePitch: !faceBlocked && state.expressive ? plus((state.attention && sway ? -0.015 : 0) + 0.008 * negative * seriousness + 0.004 * wistfulness, idle.eyePitch * untouched) * number(state.gaze ?? 50, 0, 100) / 50 : 0,
      playful: active && state.expressive && !serious ? Math.min(1, number(input.speed, 0, 3) / 3) * playful * (1 - negative * 0.75) * (1 - seriousness) : 0,
      eventPositive: positive, eventNegative: negative,
    };
  }
  /** I-073: how much of the face's reading of the mood is a pleasant typical state, and a sad one (0..1, continuous). */
  private shares(dt: number, state: StageMoodState, labels: readonly LabelWeight[]): { pleasant: number; sad: number } {
    const point = this.reading.frame(dt, { values: state.values, longing: state.longing, event: state.event ?? null });
    let pleasant = 0, sad = 0;
    for (const entry of anchorWeights(point, labels, this.anchors)) { if (PLEASANT.test(entry.label)) pleasant += entry.weight; sad += entry.weight * (SLUMPS[entry.label] ?? 0); }
    return { pleasant: Math.min(1, pleasant), sad: Math.min(1, sad) };
  }
  /**
   * R29: the troubled brow eases toward its target (a mood, a companion, the expressions switch or a face block changing it)
   * from what it shows, with its speed carried; it used to be the raw target, a one-frame step the display guard had to catch.
   */
  private browFrame(target: number, dt: number): number {
    const velocity = this.sadnessVelocity;
    const next = Math.max(0, dampCritical(this.sadness, target, MOOD_BROW_OMEGA, dt, velocity, 'brow'));
    if (Math.abs(next - target) < BROW_LAND && Math.abs(velocity.brow) * Math.max(dt, 1 / 60) < BROW_LAND) { velocity.brow = 0; return this.sadness = target; }
    return this.sadness = next;
  }
  private eventResponse(dt: number, state: StageMoodState): { positive: number; negative: number } {
    const event = state.event;
    if (!event) { this.eventId = ''; this.eventAgeMs = 0; return { positive: 0, negative: 0 }; }
    const receivedAge = Number.isFinite(event.ageMs) ? Math.max(0, event.ageMs) : 0;
    if (this.eventId !== event.id) { this.eventId = event.id; this.eventAgeMs = receivedAge; }
    else this.eventAgeMs = Math.max(this.eventAgeMs + dt * 1000, receivedAge);
    const envelope = this.eventAgeMs > 5_000 ? 0 : Math.exp(-Math.max(0, this.eventAgeMs - 300) / 1_400);
    const threshold = Number.isFinite(state.fastThreshold) ? clamp(state.fastThreshold!, 1, 30) : 6;
    const response = Number.isFinite(state.trendResponse) ? clamp(state.trendResponse!, 0, 4) : 1;
    const value = (channel: MoodChannel) => Number.isFinite(event.delta[channel]) ? event.delta[channel] : 0;
    const evidence = (channel: MoodChannel, direction: 1 | -1) => {
      const latest = value(channel) * direction;
      if (latest <= 0) return 0;
      const window = state.trend?.[channel];
      return Math.max(latest, Number.isFinite(window) ? Math.max(0, window! * direction) * 0.5 : 0);
    };
    const fast = (channel: MoodChannel, direction: 'up' | 'down') => state.fast?.[channel] === direction ? 1.15 : 1;
    // Separate evidence keeps simultaneous expectation and pressure from cancelling.
    const positive = Math.max(0, evidence('D', 1) * fast('D', 'up'), evidence('O', 1) * fast('O', 'up'), evidence('E', 1) * fast('E', 'up'), event.context === 'support' ? evidence('C', -1) : 0);
    const pressure = event.context === 'concern' || event.context === 'offense' || /^(concerned|upset|tense-expectation|担心|不满|紧张期待)$/.test(state.mood);
    const negative = Math.max(0, evidence('D', -1) * fast('D', 'down'), evidence('O', -1) * fast('O', 'down'), evidence('E', -1) * fast('E', 'down'), pressure ? Math.max(evidence('C', 1), evidence('N', 1)) : 0);
    return { positive: clamp(positive / threshold * response, 0, 1) * envelope, negative: clamp(negative / threshold * response, 0, 1) * envelope };
  }
  private blushResponse(dt: number, state: StageMoodState, faceBlocked: boolean): number {
    const cue = state.blush;
    if (!cue) { this.blushId = ''; this.blushAgeMs = 0; return 0; }
    if (!Number.isFinite(cue.ageMs) || !Number.isFinite(cue.strength)) return 0;
    if (!state.expressive || faceBlocked || !cue.profile.enabled || cue.profile.intensity === 0) { this.mutedBlushId = cue.id; return 0; }
    if (cue.id === this.mutedBlushId) return 0;
    if (cue.id !== this.blushId) { this.blushId = cue.id; this.blushAgeMs = Math.max(0, cue.ageMs); }
    else this.blushAgeMs = Math.max(this.blushAgeMs + dt * 1000, cue.ageMs);
    return getBlushAmount(this.blushAgeMs, cue.strength, cue.profile, cue.floor);
  }
}

/**
 * I-292: how she stands (shared/behaviors/stance/) in the companion window: what goes in (what you two are doing, her mood, her character,
 * her own proportions, who else has her body) and where it goes (her body's goals: hips, waist, chest, upper body, head). It writes goals
 * only, into the one set of PoseTargets the intent layer's springs carry, never a bone; no arm, hand, eye or face goal is touched.
 * While it is on, the moves of her weight that had no reason step aside by the same share, so one owner has her weight: the gait's slow
 * drift, the performance layer's timed shift, the small-things shift, most of the learned idle's sideways slide.
 */
import { Vector3, type SkinnedMesh } from 'three';
import { Glide, NO_STANCE, Stance, stanceOn, type StanceBody, type StanceFrame, type StanceMood, type StancePhase, type StanceRot } from '../../../shared/stage';
export type { StanceFrame } from '../../../shared/stage';
import { MOTION_GROUPS, Spring } from '../dynamics';
import { figureBone } from '../model/figure-bones';
import { spineBends } from '../limb-residual';
import { asksForGaze, type PoseTargets, type Rot } from '../motion/generator';
import { seedOf } from './window-performance';
import { tunedTempo } from '../intent-layer';
import type { MotionStyle } from '../../../shared/stage';

export interface WindowStanceInput {
  mesh: SkinnedMesh; heightUnits: number; heightM: number;
  characterId: string; values: StanceMood | null; style: MotionStyle;
  phase: StancePhase; voiced: boolean;
  /** A pull, a held hand, sleep, a dance, a walk…: her weight is theirs. */
  owned: boolean;
  /** A hand or a snack at her (window-face.ts owners().contact, the stage's pat): takes nothing, starts nothing new (stance.ts). */
  hand: boolean;
  /** Her own gesture or a beat's hand plays, or she dozes on her feet: nothing new starts. */
  busy: boolean;
  /** Her legs are solved onto the floor (the figure found both of them); false: her hips stay where they are. */
  planted: boolean;
  /** Her springs' mood tuning (the head gives a turn back through her upper body's own spring). */
  tune?: { hz: number; zeta: number };
}

/** What is going on between you two, for how she stands. */
export function stancePhase(now: { speaking: boolean; thinking: boolean; preparing: boolean; listening: boolean }): StancePhase {
  return now.speaking ? 'speaking' : now.thinking || now.preparing ? 'thinking' : now.listening ? 'listening' : 'quiet';
}

/** You are talking to her now: the graded listening leans her in. Its lean's way back after her answer is not you talking, nor is her own idle's pause. */
export function talkedTo(life: { lean?: number; answering?: boolean; lettingGo?: boolean } | null | undefined): boolean {
  return (life?.lean ?? 0) > 0 && life!.answering !== true && life!.lettingGo !== true;
}

/** Her legs, feet and hips (m) from her bones; a bone she lacks: a person's share of her height. */
export function stanceBody(mesh: SkinnedMesh, heightUnits: number, heightM: number): StanceBody {
  const k = heightM / Math.max(1e-6, heightUnits), at = (name: string) => figureBone(mesh, [name])?.getWorldPosition(new Vector3()) ?? null;
  const hl = at('左足'), hr = at('右足'), al = at('左足首'), ar = at('右足首'); // ui-zh-ok: MMD bone names inside the model file, not interface text
  const across = (a: Vector3 | null, b: Vector3 | null, share: number) => a && b ? Math.hypot(a.x - b.x, a.z - b.z) / 2 * k : share * heightM;
  const legM = hl && al ? hl.distanceTo(at('左ひざ') ?? al) * k + (at('左ひざ')?.distanceTo(al) ?? 0) * k : 0.47 * heightM, pivot = at('下半身'); // ui-zh-ok: MMD bone names inside the model file, not interface text
  return { legM, ankleHalfM: across(al, ar, 0.032), hipHalfM: across(hl, hr, 0.046), dropM: pivot && hl ? Math.max(0, pivot.y - hl.y) * k : 0.035 * heightM,
    standM: hl && al ? (hl.y - al.y) * k : 0.985 * legM, forwardM: hl && al ? (hl.z - al.z) * k : 0, bends: spineBends(mesh) };
}

/** The switch went off: nothing of her stance is left but her feet, on their way to their places under her: one soft step each at most (gait.ts footholds). */
const HOME: NonNullable<StanceFrame['feet']> = [{ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, yaw: 0 }];
/**
 * Going home (s, from when the last of her stance has eased out): her feet leave once her hips have followed, both have stepped by `stepsS` (turned on
 * again meanwhile, her weight waits for that: it never comes onto a foot in the air), all of it is over by `overS`. Meanwhile her knees give a little
 * (`dip`, a share of her leg): with level hips a foot that stood well behind her has its leg nearly straight, and a straight leg snaps when its foot lifts.
 */
const GOING = Object.freeze({ leaveS: 0.25, stepsS: 1.75, overS: 2.7, dip: 0.013, dipS: 0.55, riseS: 0.8 });

export class WindowStance {
  private stance: Stance | null = null;
  private body: StanceBody | null = null;
  private owner: SkinnedMesh | null = null;
  private readonly back = new Spring({ ...MOTION_GROUPS.chest, eased: true });
  private readonly backTilt = new Spring({ ...MOTION_GROUPS.chest, eased: true });
  private tuneKey = '';
  private last: StanceFrame = NO_STANCE;
  /** How long she has been on her way home since the switch went off (null: she is not), and how much her knees give for it (m). */
  private homeS: number | null = null;
  private readonly dip = new Glide();
  /** The frame her body was given (NO_STANCE: the switch is off, or nothing yet). */
  get now(): StanceFrame { return this.last; }
  get rules(): Stance | null { return this.stance; }
  /** What it is doing now (a capture's readout): how much is on, her weight, seconds until the leg she is on is tired, why she last moved and how long ago. */
  readout(): { on: number; weight: number; tiredInS: number | null; why: string | null } {
    const s = this.stance; return { on: this.last.on, weight: s?.weight ?? 0, tiredInS: s ? s.tiredInS : null, why: s?.reasons.at(-1)?.why ?? null };
  }
  /** Her feet's own spots for the gait (null: under her): kept where they are while somebody else has her body, so letting go or taking over never makes her step. */
  get footholds(): StanceFrame['feet'] { return this.last.feet; }
  get moving(): boolean { return this.stance?.moving === true; }

  frame(dt: number, input: WindowStanceInput): StanceFrame {
    // Switched off while she stands her way: it eases out as it does for any owner, her feet where they are; then they step softly home, and it is gone.
    const off = !stanceOn(), step = Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0, same = this.owner === input.mesh;
    if (!same) { this.homeS = null; this.dip.reset(0); }
    if (this.homeS !== null) this.homeS += step;
    else if (off && same && this.last.feet && this.stance && this.stance.strength <= 0) this.homeS = 0;
    if (this.homeS !== null && this.homeS >= (off ? GOING.overS : GOING.stepsS)) this.homeS = null;
    const give = same && this.last.feet && this.body && (this.homeS === null ? off && this.stance : this.homeS < GOING.stepsS) ? -GOING.dip * this.body.legM : 0;
    if (give !== this.dip.goal) this.dip.aim(give, give ? GOING.dipS : GOING.riseS);
    this.dip.step(step);
    if (this.homeS !== null) {
      this.stance = null;
      return this.last = { ...NO_STANCE, pelvis: { ...NO_STANCE.pelvis, vertical: this.dip.value }, feet: this.homeS < GOING.leaveS ? this.last.feet : HOME };
    }
    if (off && (!this.stance || this.stance.strength <= 0)) { this.stance = null; this.owner = null; return this.last = NO_STANCE; }
    const seed = seedOf(input.characterId);
    // A new body: measured from the frame after its first, when she stands on her own feet (her bind pose has them wider apart).
    if (this.owner !== input.mesh) { this.owner = input.mesh; this.stance = null; return this.last = NO_STANCE; }
    if (!this.stance) {
      this.stance = new Stance(seed); this.body = stanceBody(input.mesh, input.heightUnits, input.heightM); this.back.reset(0); this.backTilt.reset(0);
    }
    this.stance.reseed(seed);
    const { values: v, own } = input.style, f = this.stance.frame(dt, { phase: input.phase, voiced: input.voiced, mood: input.values, body: { ...this.body!, planted: input.planted }, owned: input.owned || off, hand: input.hand, busy: input.busy,
      character: { shy: v.shy, clingy: v.clingy, lively: v.lively, restrained: v.restrained, size: own.size, speed: own.speed, often: own.often } });
    // Her upper body turns through a slower spring than her head: the head gives the turn back at her upper body's pace, so her look stays put.
    const key = input.tune ? `${input.tune.hz.toFixed(3)}|${input.tune.zeta.toFixed(3)}` : '';
    if (key !== this.tuneKey) { this.tuneKey = key; const spec = { ...(input.tune ? tunedTempo(input.tune).torso : MOTION_GROUPS.chest), eased: true }; this.back.retune(spec); this.backTilt.retune(spec); }
    this.back.target = f.torso.yaw; this.backTilt.target = f.torso.pitch;
    this.back.advance(step); this.backTilt.advance(step);
    return this.last = { ...f, ...(this.dip.value ? { pelvis: { ...f.pelvis, vertical: f.pelvis.vertical + this.dip.value } } : {}), head: { ...f.head, yaw: f.head.yaw + f.torso.yaw - this.back.value, pitch: f.head.pitch + 0.75 * (f.torso.pitch - this.backTilt.value) } };
  }
}

const add = (a: Rot, b: StanceRot): Rot => ({ pitch: a.pitch + b.pitch, yaw: a.yaw + b.yaw, roll: a.roll + b.roll });
const ZERO: Rot = { pitch: 0, yaw: 0, roll: 0 };
/** Her stance laid over this frame's goals (the same object when there is none). */
export function withStance(targets: PoseTargets, s: StanceFrame | null | undefined): PoseTargets {
  if (!s || (s.on <= 0 && !s.pelvis.vertical)) return targets;
  const p = targets.pelvis;
  // Her look was chosen before this posture came under it: what the posture turns her head by (a lowered head, a lean) comes back out of the
  // look, so she still looks at you, chin down or not; `eyesAgainst` tells the eyes how much of it her bones carry already.
  const spine = { pitch: s.torso.pitch + s.waist.pitch + s.chest.pitch, yaw: s.torso.yaw + s.waist.yaw + s.chest.yaw, roll: 0 }, was = targets.eyesAgainst;
  const look = asksForGaze(targets) ? { eyes: { yaw: targets.eyes.yaw - spine.yaw - s.head.yaw, pitch: targets.eyes.pitch - spine.pitch - s.head.pitch },
    eyesAgainst: { torso: add(was?.torso ?? ZERO, spine), neck: was?.neck ?? ZERO, head: add(was?.head ?? ZERO, { ...s.head, roll: 0 }) } } : {};
  return { ...targets, ...look, pelvis: { lateral: p.lateral + s.pelvis.lateral, forward: p.forward + s.pelvis.forward, vertical: p.vertical + s.pelvis.vertical },
    torso: add(targets.torso, s.torso), head: add(targets.head, s.head), hips: add(targets.hips ?? ZERO, s.hips), spine: targets.spine ? { waist: add(targets.spine.waist, s.waist), chest: add(targets.spine.chest, s.chest) } : { waist: s.waist, chest: s.chest },
    idleSway: s.idleSway, ...(s.idleActivity !== null ? { idleActivity: s.idleActivity } : {}) };
}

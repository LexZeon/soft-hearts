/**
 * I-269 (docs/claude/2026-11-30-i269-head-rhythm-plan.md): the head's rhythm (src/stage/head-rhythm.ts) on Unbound's engine, the same code
 * in the companion window (window-liveliness.ts) and out in full-screen (../her/out-face.ts).
 *
 *  - `headRhythmBusy` is the one table of who she gives way to;
 *  - the rhythm's head goal is split over neck and head, and goes into her face's goals as the lowest layer (../her/face-goals.ts adds it
 *    after "who holds her head" was read; the intent layer's springs carry it);
 *  - the eyes turn back by what the head really turned: the same springs (the intent layer's own, a linear filter, so the rhythm's part of
 *    what they show can be followed by itself) say how far the neck and head have turned because of the rhythm by the end of this frame, and
 *    the look is asked that much less (`eyeYaw`, `eyePitch`), so the point she looks at stays. The eye-head coordinator's own head share
 *    is untouched;
 *  - her own look (`own`) takes the cursor's pull away by its weight and puts her own place there, on top of the small drifts she has anyway.
 *  - a look far aside takes the upper body along by a tenth (knobs.bodyShare, its own knob; 0 = not at all): a torso goal, turned back the
 *    same way, so head and eyes are asked that much less and the point she looks at stays. Only where the rhythm is (never in conversation).
 * Goals only. Pure apart from three.js vectors inside the springs (no DOM).
 */
import { CALM_TEMPER, EYE_HEAD_DEFAULTS, HeadRhythm, eyeLimitsAlong, headTemper, turnBack, type HeadPlace, type HeadRhythmBusy, type HeadRhythmInput, type HeadRhythmOut, type HeadRhythmState,
  type LifeActivity, type LifeParameters } from '../../stage';
import { HEAD_RHYTHM_KNOBS, type HeadRhythmKnobs } from '../../../shared/stage';
import { headRhythmLevel, type HeadRhythmLevel } from '../../../shared/foundation/settings';
import { headHeld } from '../../../shared/behaviors/part-mix/lids-head';
import { heldHead } from '../her/face-goals';
import type { MoodView } from '../../../shared/mood';
import { MOTION_GROUPS, RotationSpring, substeps } from '../dynamics';
import type { Rot } from '../motion/generator';
import type { WindowFaceFrame } from './window-face';
import type { WindowLifeOverlay } from './window-arbiter';

/** Everything that can hold her head this frame, as both modes know it. Absent: not there. */
export interface HeadRhythmOwners {
  /** The setting is off, procedural life is off, automatic presentation is off, or there is no model or mood yet. */
  off: boolean;
  /** A pat, a hover, a snack, a pinch (with its easing back), or a mood phase that is not idle. */
  contact: boolean;
  adjusting: boolean; pulled: boolean;
  /** A game, an offer, her hand for yours. */
  games: boolean;
  /** She dances, or nods to the music she listens to. */
  music: boolean;
  /** A 惊喜 / 害羞 show. */
  show: boolean;
  /** A chat gesture, one of her actions, an automatic body motion, a face shape, a reaction to your pose, a behaviour's expression. */
  performing: boolean;
  /** One of her own small moves has her head or her look (the arbiter's overlay: a tilt, a glance at you). */
  ownMove: boolean;
  /** She looks up at you (抬起头). */
  lookUp: boolean;
  /** Asleep, falling asleep, too tired to look around, or a tired face (its own nod). */
  sleep: boolean;
  /** A picked motion owns her head. */
  headOwned: boolean;
  /** A nod or a tilt of her face (a beat, the mood's answer) holds her head (headHeld past half). */
  headHeld: boolean;
  /**
   * Full-screen: she walks or turns; somebody asks for her look or her head there (a peek, her own life, an act). The window: 「测试：待机定格」
   * holds her whole stance (developer mode; window-liveliness.ts, window-stand-still.ts).
   */
  walking: boolean; owner: boolean;
}
const ORDER: readonly (readonly [keyof HeadRhythmOwners, HeadRhythmBusy])[] = [['off', 'off'], ['contact', 'contact'], ['adjusting', 'adjusting'], ['pulled', 'pulled'], ['games', 'games'],
  ['music', 'music'], ['show', 'show'], ['performing', 'performing'], ['ownMove', 'own-move'], ['lookUp', 'look-up'], ['sleep', 'sleep'], ['headOwned', 'head-owned'],
  ['headHeld', 'head-held'], ['walking', 'walking'], ['owner', 'owner']];
/** The first of them that holds her head, or null: the rhythm may run. */
export function headRhythmBusy(owners: HeadRhythmOwners): HeadRhythmBusy | null {
  for (const [key, busy] of ORDER) if (owners[key]) return busy;
  return null;
}

/** What both modes hand in each frame; the owners' parts are worked out here so they cannot differ between the modes. */
export interface WindowHeadRhythmInput {
  view: MoodView | null;
  /** Procedural life's switch and parameters (window-proc-life.ts). */
  lifeOn: boolean; temper: Readonly<LifeParameters> | null;
  /** I-302: her way of moving's join (what the owner dragged her sliders from her card): the rhythm's often and quick; absent: 1. */
  join?: { often: number; speed: number } | null;
  owners: { contact: boolean; head: boolean; gazeAllowed: boolean; fatigueFace: boolean };
  adjusting: boolean; pulled: boolean; games: boolean; music: boolean; show: boolean; performing: boolean; asleep: boolean;
  walking?: boolean; owner?: boolean;
  activity: LifeActivity | null;
  ownLife: WindowLifeOverlay | null;
  /** Her face's goals this frame (a nod or a tilt of hers holds the head). */
  face: WindowFaceFrame;
  talking: boolean;
  /** The cursor on the window and her eyes there; null: none, or 「看鼠标」 off. */
  pointer: { x: number; y: number } | null; eyes: { x: number; y: number } | null;
  user: { x: number; y: number } | null; atUser: number;
  /** Her eyes in her head as shown last frame, and the head turn the look asked (UnboundFigure.gazeShown: rad, yaw + = her left, pitch + = up). */
  eyesShown: { yaw: number; pitch: number } | null; headShown?: { yaw: number; pitch: number } | null;
}
export interface WindowHeadRhythmFrame {
  state: HeadRhythmState; place: HeadPlace | null; busy: HeadRhythmOut['busy'];
  head: Rot; neck: Rot; torso: Rot;
  idle: number;
  own: number; x: number; y: number;
  /** Added to the look (rad): the eyes turn back by what the rhythm turned her head. */
  eyeYaw: number; eyePitch: number;
}

/** One of her own motions has her: a chat gesture, an action, an automatic body motion, a face shape (her motions move), or a reaction to your pose. Both stages ask this. */
export function ownMotionHolds(motions: { readonly moving: boolean }, reacting: boolean | undefined): boolean { return motions.moving || reacting === true; }

/**
 * Her own life keeps her eyes or her head (she does not look around then, she only tilts now and then): following your screen, or a held
 * pose (a hand at her chin while she thinks, the slump of being drowsy), as far as the performer shows it (the cursor's pull it takes).
 */
const OCCUPIED_PULL = 0.65, OCCUPIED: ReadonlySet<string> = new Set(['thinking', 'drowsy', 'watching']);
export function occupiedBy(activity: LifeActivity | null | undefined, doing: string | undefined): boolean {
  return !!activity && (Math.abs(activity.gazeFixedX ?? 0) + Math.abs(activity.gazeFixedY ?? 0) > 0.02 || (activity.pointerFollow < OCCUPIED_PULL && !!doing && OCCUPIED.has(doing)));
}
/** How still her own activity has her (0..1; daydreaming stares): that much less often she looks around. */
export function stillBy(activity: LifeActivity | null | undefined): number { return activity ? Math.min(1, Math.max(0, 1 - fin(activity.saccade))) : 0; }

/** The owners of her head out of a frame's input (the table's inputs). */
export function headRhythmOwners(level: HeadRhythmLevel, input: WindowHeadRhythmInput): HeadRhythmOwners {
  const life = input.ownLife, view = input.view, phase = view?.fatigue?.phase;
  return {
    off: level === 'off' || !input.lifeOn || !input.temper || view?.expressions !== true,
    contact: input.owners.contact || (!!view?.snapshot && view.snapshot.phase !== 'idle'),
    adjusting: input.adjusting, pulled: input.pulled, games: input.games, music: input.music, show: input.show,
    performing: input.performing || !!view?.behavior?.state || !!view?.behavior?.reaction,
    ownMove: !!life && (life.look > 0.01 || Math.abs(life.headRoll) > 1e-3 || Math.abs(life.neckRoll) > 1e-3),
    lookUp: (input.activity?.lookUp ?? 0) > 0.02,
    sleep: input.asleep || !input.owners.gazeAllowed || input.owners.fatigueFace || view?.fatigue?.sleeping === true || phase === 'falling-asleep' || phase === 'asleep' || phase === 'micro-awake',
    headOwned: input.owners.head,
    headHeld: headHeld(heldHead(input.face)) > 0.5, // her mood's way of holding it (lifeHead) is not somebody holding it
    walking: input.walking === true, owner: input.owner === true,
  };
}

const ZERO: Readonly<Rot> = Object.freeze({ pitch: 0, yaw: 0, roll: 0 });

export class WindowHeadRhythm {
  readonly rhythm: HeadRhythm;
  private level: HeadRhythmLevel = 'off';
  private owner: object | null = null;
  private seedKey = '';
  /** The rhythm's own part of what the intent layer's neck and head springs show. */
  private neck = new RotationSpring({ ...MOTION_GROUPS.neck, eased: true });
  private head = new RotationSpring({ ...MOTION_GROUPS.head, eased: true });
  private torso = new RotationSpring({ ...MOTION_GROUPS.chest, eased: true });
  private readonly back = { yaw: 0, pitch: 0 };
  /** The last frame's output (diagnostics and tests). */
  last: WindowHeadRhythmFrame | null = null;

  constructor(private readonly knobs: HeadRhythmKnobs = HEAD_RHYTHM_KNOBS) { this.rhythm = new HeadRhythm(knobs); }

  /** The setting 「待着时头动得多少」; anything that is not one of its values: off (as before it was added). */
  set(level: unknown): void { this.level = headRhythmLevel(level) ?? 'off'; }
  get setting(): HeadRhythmLevel { return this.level; }

  /** The developer readout (canvas data-head-rhythm): what it does now, in degrees; null before the first frame. */
  diagnostics(): string | null {
    const r = this.last, deg = (value: number) => Math.round(value * 18000 / Math.PI) / 100;
    return r && JSON.stringify({ level: this.level, state: r.state, place: r.place, busy: r.busy, own: Math.round(r.own * 100) / 100, yaw: deg(r.head.yaw + r.neck.yaw), pitch: deg(r.head.pitch + r.neck.pitch),
      roll: deg(r.head.roll + r.neck.roll), body: deg(r.torso.yaw), idle: Math.round(r.idle * 100) / 100 });
  }

  /** One frame. `owner`: the mesh (a new one starts from neutral); null: no model. */
  frame(delta: number, owner: object | null, input: WindowHeadRhythmInput): WindowHeadRhythmFrame {
    const view = input.view, snapshot = view?.snapshot, seedKey = this.seedKey = view?.characterId ?? this.seedKey;
    if (owner !== this.owner) {
      this.owner = owner; this.rhythm.reset(seedKey); this.back.yaw = this.back.pitch = 0; this.followers();
    }
    const eyes = input.eyes ?? ZERO_EYES, pointer = input.pointer;
    // Her eyes without the rhythm's own turning back (shown last frame; + = down here).
    const shown = input.eyesShown ? { yaw: fin(input.eyesShown.yaw) - this.back.yaw, pitch: -fin(input.eyesShown.pitch) - this.back.pitch } : { yaw: 0, pitch: 0 };
    const rhythm: HeadRhythmInput = {
      level: this.level, seedKey, busy: headRhythmBusy(headRhythmOwners(this.level, input)), talking: input.talking,
      temper: input.temper ? headTemper(input.temper, snapshot, view?.parameters?.weights, input.join) : CALM_TEMPER,
      pointer: pointer ? { x: fin(pointer.x) - eyes.x, y: fin(pointer.y) - eyes.y } : null, cursor: pointer,
      user: input.user, atUser: input.atUser, occupied: occupiedBy(input.activity, view?.herLife?.activity), still: stillBy(input.activity), userFocus: fin(view?.herLife?.userFocus ?? 0),
      tiltRoom: roll => { const e = turnBack(shown, 0, 0, -roll), limit = eyeLimitsAlong(EYE_HEAD_DEFAULTS, e.yaw, e.pitch).soft; return Math.hypot(e.yaw, e.pitch) <= limit; },
    };
    const out = this.rhythm.frame(delta, rhythm), share = Math.min(1, Math.max(0, this.knobs.neckShare));
    const neck = scaled(out, share), head = scaled(out, 1 - share);
    this.neck.target(neck.pitch, neck.yaw, -neck.roll); this.head.target(head.pitch, head.yaw, -head.roll);
    const here = out.state === 'target' || out.state === 'own' ? (1 - out.idle) / Math.max(1e-6, 1 - this.knobs.idleHead) : 0; // eased in with the rhythm
    const torso: Rot = { pitch: 0, yaw: here * bodyFollow(fin(input.eyesShown?.yaw ?? 0) + fin(input.headShown?.yaw ?? 0) + this.torso.value.y, this.knobs), roll: 0 };
    this.torso.target(0, torso.yaw, 0);
    const { count, h } = substeps(delta);
    for (let i = 0; i < count; i++) { this.neck.advance(h); this.head.advance(h); this.torso.advance(h); }
    this.settle(out.yaw === 0 && out.pitch === 0 && out.roll === 0 && torso.yaw === 0);
    const body = this.torso.value.y, a = this.neck.value, x = a.x, y = a.y + body, z = a.z, b = this.head.value;
    if (x === 0 && y === 0 && z === 0 && b.x === 0 && b.y === 0 && b.z === 0) { this.back.yaw = 0; this.back.pitch = 0; }
    else {
      const turned = turnBack(shown, x + b.x, y + b.y, z + b.z);
      this.back.yaw = turned.yaw - shown.yaw; this.back.pitch = turned.pitch - shown.pitch;
    }
    return this.last = { state: out.state, place: out.place, busy: out.busy, head, neck, torso, idle: out.idle, own: out.own, x: out.x, y: out.y, eyeYaw: this.back.yaw, eyePitch: this.back.pitch };
  }

  /** The followers are exactly at rest once nothing is asked and nothing shows (so a rhythm that went leaves nothing at all). */
  private settle(asked: boolean): void {
    const size = (spring: RotationSpring) => { const v = spring.value; return Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z); };
    if (!asked || size(this.neck) + size(this.head) + size(this.torso) > 1e-7) { this.calmFrames = 0; return; }
    if (++this.calmFrames === 4) this.followers();
  }
  private calmFrames = 0;
  private followers(): void {
    this.neck = new RotationSpring({ ...MOTION_GROUPS.neck, eased: true }); this.head = new RotationSpring({ ...MOTION_GROUPS.head, eased: true });
    this.torso = new RotationSpring({ ...MOTION_GROUPS.chest, eased: true });
  }
}
/** How far the upper body goes along with a look this far aside (rad): nothing near the middle, then `bodyShare` of it, smoothly; at most 4 deg. */
export function bodyFollow(look: number, knobs: Pick<HeadRhythmKnobs, 'bodyShare' | 'bodyFromDeg'>): number {
  const size = Math.abs(fin(look)), u = Math.min(1, Math.max(0, (size * 180 / Math.PI - knobs.bodyFromDeg) / 6)), share = Math.min(1, Math.max(0, knobs.bodyShare));
  return Math.sign(look) * Math.min(4 * Math.PI / 180, share * size * u * u * (3 - 2 * u)) + 0;
}
const ZERO_EYES = Object.freeze({ x: 0, y: 0 });
const fin = (value: number) => Number.isFinite(value) ? value : 0;
const scaled = (r: { pitch: number; yaw: number; roll: number }, k: number): Rot => r.pitch === 0 && r.yaw === 0 && r.roll === 0 ? { ...ZERO } : { pitch: r.pitch * k, yaw: r.yaw * k, roll: r.roll * k };

/** Her face's goals with the rhythm under them: its head (the lowest layer), its own look in the cursor's place, the eyes' turning back. */
export function withHeadRhythm(face: WindowFaceFrame, full: WindowHeadRhythmFrame | null, turnEyes = true): WindowFaceFrame {
  const k = face.moodShow?.rhythm ?? 1; // her mood shows (window-mood-show.ts): less of it, never none
  const r = full && k < 1 ? { ...full, head: scaled(full.head, k), neck: scaled(full.neck, k), torso: scaled(full.torso, k), own: full.own * k, eyeYaw: full.eyeYaw * k, eyePitch: full.eyePitch * k } : full;
  if (!r || (r.own === 0 && r.idle === 1 && still(r.head) && still(r.neck) && still(r.torso) && r.eyeYaw === 0 && r.eyePitch === 0)) return face;
  const g = face.gaze, own = r.own;
  return { ...face, rhythm: { head: r.head, neck: r.neck, torso: r.torso, idle: r.idle },
    gaze: { ...g, pull: g.pull * (1 - own), x: g.x + own * r.x, y: g.y + own * r.y,
      eyeYaw: g.eyeYaw + (turnEyes ? r.eyeYaw : 0), eyePitch: g.eyePitch + (turnEyes ? r.eyePitch : 0) } };
}
const still = (r: Rot) => r.pitch === 0 && r.yaw === 0 && r.roll === 0;

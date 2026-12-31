/**
 * "看"是真的看 (I-107, I-081; docs/claude/2026-12-23-real-looking.md): her look at a real place of the screen, the same code in the companion
 * window (window-liveliness.ts) and out in full screen (out-face.ts). What she looks at and for how long: shared/behaviors/real-looking/.
 * Here its places become goals:
 *  - a place is measured from her eyes in her own heights as she is drawn, so it works for any model, window size and zoom; the look goes
 *    exactly along that line on the screen (aimAt);
 *  - eyes, then head: the figure's own eye-head coordinator splits the look (the eyes dart, the head starts 0.15 s later); then the upper body
 *    comes along a little, later still, through its own spring, and the look is asked that much less, so the place she looks at stays;
 *  - the cursor she follows in the window is taken where it really is, not where the window's edge cut it off;
 *  - it takes the look over and hands it back by a weight, from whatever she was looking at: nothing here can make her jump.
 * Off: nothing here runs and nothing of the frame changes. Goals only, no bone written. No DOM.
 */
import { Vector3, type Camera } from 'three';
import { PointerKeys, dampCritical } from '../../stage';
import { herMoodNow, hurtShowing, liftOf, sleepyOf, type MoodView } from '../../../shared/mood';
import { REAL_LOOKING, RealLook, aimAt, lookTemper, parseSightsReading, realLookingOn, type Aim, type LookCharacter, type LookEvent, type LookKind, type LookMood, type LookOut,
  type Offset, type Seen, type Sight, type SightsReading } from '../../../shared/stage';
import { MOTION_GROUPS, RotationSpring, substeps } from '../dynamics';
import type { HeadRhythmBusy } from '../../stage';
import type { GazeReadout } from '../../../shared/senses';
import type { WindowFaceFrame } from '../window-mode/window-face';
import { WINDOW_LOOK } from '../window-mode/window-life';

/** A reading from the host is used this long (s). */
export const SIGHTS_FRESH_S = 1;
/** How quickly her look is taken over and given back (1/s, critically damped; the eyes and springs smooth it further). */
const TAKE = 26, GIVE = 9;
/** Her face, from between her eyes (her heights): your cursor within this is on it. */
const FACE = 0.085;
/** What takes her head wholly; anything else that has it (her own small motions switched off, too) still lets her look where you ask her to. */
const HARD: ReadonlySet<HeadRhythmBusy> = new Set(['contact', 'adjusting', 'pulled', 'games', 'music', 'show', 'sleep', 'head-owned', 'walking']);
export function mayLook(busy: HeadRhythmBusy | null, talking: boolean): 'all' | 'said' | 'none' { return busy && HARD.has(busy) ? 'none' : busy || talking ? 'said' : 'all'; }

export interface RealLookFrameInput {
  readonly may: 'all' | 'said' | 'none';
  readonly view: MoodView | null; readonly character: Partial<LookCharacter> | null;
  /** Her eyes in the window's units, and one of her heights in them (heightInUnits). */
  readonly eyes: { x: number; y: number } | null; readonly tall: { x: number; y: number } | null;
  /** The way she faces off the screen's (rad, + = her left); the companion window: 0. */
  readonly heading?: number;
  /** Where you are, as a look of hers (rad), when that is known; absent: straight out at you. */
  readonly you?: Aim | null; readonly youKnown?: boolean;
  /** Nothing follows the cursor here (full screen): one that flies past may draw her eyes. */
  readonly flights?: boolean;
  /** 这一处的偷看归 caught-looking（shared/stage who-first）。 */
  readonly noPeek?: boolean;
  /** Her head's yaw from the look as shown now (rad): the upper body goes along with it. */
  readonly headYaw: number;
  /** Whoever stands on stage with her (full screen: her own page knows them, the host does not say them). */
  readonly others?: readonly Sight[];
}
export interface RealLookFrame { readonly weight: number; readonly aim: Aim; readonly recenter: number | undefined; readonly torso: number; readonly torsoShown: number; readonly kind: LookKind | null }

/** What developer mode's label says she looks at while this has her look (src/senses/gaze-debug-view.ts); null: as the label said before. */
const LABEL: Readonly<Record<LookKind, readonly [GazeReadout['target'], string]>> = { said: ['away', '你说的地方'], opened: ['away', '刚弹出来的窗口'], window: ['away', '你在用的窗口'], switched: ['away', '你切过去的窗口'], other: ['away', '身边的人'],
  pointer: ['mouse', '鼠标从她面前飞过'], peek: ['user', '偷看你一眼'], back: ['user', '看完，回头看你'], aside: ['away', '偷看被你发现，躲开一下'] };
export function lookedReadout(kind: LookKind | null | undefined): GazeReadout | null {
  if (!kind) return null;
  const [target, why] = LABEL[kind];
  return { target, user: 0, mouse: 0, away: 0, [target]: 1, why };
}
/** How much of a flush her mood page lets show: off with her expressions or her blushes, and as strong as its slider (35 as shipped: 1). */
export const blushAllowed = (view: MoodView | null): number => view && view.expressions !== false && view.parameters.blush.enabled ? Math.min(1.2, Math.max(0, view.parameters.blush.intensity / 35)) : 0;

/** Her mood now, as her looking reads it: against her own baseline (shared/mood/reading.ts). */
export function lookMood(view: MoodView | null): LookMood | null {
  const now = herMoodNow(view);
  return now && { D: liftOf(now, 'D'), O: liftOf(now, 'O'), N: liftOf(now, 'N'), C: liftOf(now, 'C'), sleepy: sleepyOf(now), B: now.B ?? 0, M: now.M ?? 0, ...(hurtShowing(view) ? { hurt: true } : {}) };
}
const a = new Vector3(), b = new Vector3();
const REST_TORSO = () => new RotationSpring({ ...MOTION_GROUPS.chest, eased: true });
/** One of her heights as the camera draws it where she stands, in the window's units across and up; null: not to be seen. */
export function heightInUnits(camera: Camera, foot: { x: number; y: number; z: number }, height: number, aspect: number): { x: number; y: number } | null {
  a.set(foot.x, foot.y, foot.z).project(camera); b.set(foot.x, foot.y + height, foot.z).project(camera);
  const y = Math.abs(b.y - a.y);
  return y > 1e-3 && Number.isFinite(y) && aspect > 0 ? { x: y / aspect, y } : null;
}

export class RealLooking {
  readonly on: boolean;
  onEvent: ((event: Exclude<LookEvent, 'flush'>) => void) | null = null;
  readonly chooser: RealLook;
  private held: { reading: SightsReading; at: number } | null = null;
  private readonly cursor = new PointerKeys();
  private weight = 0; private readonly rate = { v: 0 };
  private aim: Aim = { yaw: 0, pitch: 0 }; private recenter: number | undefined;
  private body = REST_TORSO();
  private bodyIn = 0; private blushed = 0; private red = 0; private flush = 0; private readonly redRate = { v: 0 };
  private t = 0; private tall: { x: number; y: number } | null = null;
  /** The last frame (diagnostics and tests). */
  last: RealLookFrame | null = null; out: LookOut = { kind: null, at: null };

  constructor(random: () => number = Math.random, on = realLookingOn()) { this.on = on; this.chooser = new RealLook(random); }

  /** The host's latest answer (every 100 ms), checked; anything else is nothing to look at. True: something to see that was not there. */
  set(value: unknown): boolean {
    if (!this.on) return false;
    const reading = parseSightsReading(value), was = this.held?.reading.sights;
    this.held = reading ? { reading, at: this.t } : null;
    return !!reading && reading.sights.some(s => !was?.some(w => w.id === s.id));
  }
  /** She is hidden: nothing of a place stays (her pose eases back when she is drawn again). */
  forget(): void { this.held = null; this.cursor.reset(); this.chooser.forget(); this.out = { kind: null, at: null }; }
  /** Another body: it looks nowhere yet, and nothing of how far the last one had turned, or of its flush, is on it. */
  reset(): void { this.forget(); this.weight = this.rate.v = 0; this.aim = { yaw: 0, pitch: 0 }; this.recenter = undefined; this.body = REST_TORSO(); this.bodyIn = this.blushed = this.red = this.redRate.v = 0; this.tall = this.last = null; }
  private get reading(): SightsReading | null { return this.held && this.t - this.held.at <= SIGHTS_FRESH_S ? this.held.reading : null; }
  /** A flush of being caught, 0..1 (her card says how it shows). */
  get blush(): number { return Math.min(1, this.red * this.flush); }
  get moving(): boolean { return this.on && (this.weight > 0 || !this.body.idle); }

  /** From her eyes to a place, in her heights. */
  private offset(p: { x: number; y: number }, eyes: { x: number; y: number }): Offset { return { x: (p.x - eyes.x) / this.tall!.x, y: (p.y - eyes.y) / this.tall!.y }; }

  /** The cursor she follows, where it really is: given back as the pointer whose old reading (x · 0.48, y · 0.28 rad) is the true look. */
  trueCursor<P extends { x: number; y: number }>(dt: number, pointer: P, eyes: { x: number; y: number } | null, tall: { x: number; y: number } | null): P | { x: number; y: number } {
    this.tall = tall ?? this.tall;
    const raw = this.reading?.pointer;
    if (!eyes || !this.tall) return pointer;
    const at = raw ? this.cursor.frame(dt, raw.x, raw.y) : pointer, look = aimAt(this.offset(at, eyes));
    return { x: eyes.x + look.yaw / WINDOW_LOOK.yawPerUnit, y: eyes.y - look.pitch / WINDOW_LOOK.pitchPerUnit };
  }

  frame(delta: number, i: RealLookFrameInput): RealLookFrame {
    const dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0, k = REAL_LOOKING.body;
    this.t += dt; this.tall = i.tall ?? this.tall; this.flush = blushAllowed(i.view);
    const reading = this.reading, eyes = i.eyes, able = !!eyes && !!this.tall, temper = lookTemper(i.character, lookMood(i.view));
    const seen: Seen[] = able && reading ? [...reading.sights, ...(i.others ?? [])].map(s => ({ id: s.id, kind: s.kind, at: this.offset(s, eyes!) })) : [];
    const pointer = able && reading?.pointer ? this.offset(reading.pointer, eyes!) : null;
    const out = this.out = this.chooser.frame({ dt, may: able ? i.may : 'none', seen, pointer: i.flights ? pointer : null, youKnown: i.youKnown === true, ...(i.noPeek ? { noPeek: true } : {}),
      onHer: !!pointer && Math.hypot(pointer.x, pointer.y) < FACE, temper });
    for (const event of this.chooser.takeEvents()) { if (event === 'shy' || event === 'flush') this.blushed = this.t + 2.6 + 1.2 * Math.max(0, temper.shy); if (event !== 'flush') try { this.onEvent?.(event); } catch { /* a report never changes her look */ } }
    this.red = dampCritical(this.red, this.t < this.blushed ? Math.min(1, 0.6 + 0.35 * temper.shy) : 0, 4.5, dt, this.redRate, 'v'); if (this.red < 1e-3 && this.t >= this.blushed) { this.red = 0; this.redRate.v = 0; }
    const you = i.you ?? { yaw: -(i.heading ?? 0), pitch: 0 };
    if (out.at === 'you') this.aim = you;
    else if (out.at && 'yaw' in out.at) this.aim = { yaw: you.yaw + out.at.yaw, pitch: you.pitch + out.at.pitch };
    else if (out.at) { const look = aimAt(out.at); this.aim = { yaw: look.yaw - (i.heading ?? 0), pitch: look.pitch }; }
    this.recenter = out.kind ? out.recenter : this.recenter;
    this.weight = Math.min(1, dampCritical(this.weight, out.kind ? 1 : 0, out.kind ? TAKE : GIVE, dt, this.rate, 'v'));
    if (!out.kind && this.weight < 1e-3) { this.weight = 0; this.rate.v = 0; this.recenter = undefined; }
    // The upper body, after the eyes and the head: a share of how far the head has gone with this look.
    this.bodyIn = out.kind && out.recenter === undefined ? this.bodyIn + dt : 0;
    const turned = i.headYaw + this.body.value.y, far = Math.abs(turned) * 180 / Math.PI - k.fromDeg, ease = Math.min(1, Math.max(0, far / 8));
    const goal = this.bodyIn >= k.afterS ? Math.sign(turned) * Math.min(k.max * Math.PI / 180, k.share * Math.abs(turned) * ease * ease * (3 - 2 * ease)) : 0;
    this.body.target(0, goal, 0);
    const { count, h } = substeps(dt); for (let n = 0; n < count; n++) this.body.advance(h);
    if (goal === 0 && Math.abs(this.body.value.y) < 1e-6 && this.weight === 0) this.body = REST_TORSO();
    return this.last = { weight: this.weight, aim: this.aim, recenter: this.recenter, torso: goal, torsoShown: this.body.value.y, kind: out.kind };
  }
}

/** Her face's goals with the look on top (its look by weight, its upper body, how much of it stays in the eyes). */
export function withRealLook(face: WindowFaceFrame, r: RealLookFrame | null): WindowFaceFrame {
  if (!r) return face;
  const g = face.gaze, w = g.allowed ? r.weight : 0;
  const gaze = { ...g, wide: true as const, eyeYaw: g.eyeYaw - r.torsoShown, ...(w > 0 ? { real: { yaw: r.aim.yaw, pitch: r.aim.pitch, weight: w } } : {}) };
  const own = face.gazeRecenter; // her mood's own look keeps less of her head with her eyes (window-mood-show.ts): a look at a place goes over it, a hurt's or a quiet's does not give way
  return { ...face, gaze, ...(r.torso !== 0 ? { torso: { ...face.torso, yaw: face.torso.yaw + r.torso } } : {}),
    ...(w > 0 && r.recenter !== undefined && (own === undefined || face.moodShow) ? { gazeRecenter: own === undefined ? r.recenter : own + (r.recenter - own) * w } : {}) };
}

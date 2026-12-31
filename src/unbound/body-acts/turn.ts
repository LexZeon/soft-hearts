/**
 * I-128（docs/claude/2026-12-22-i128-body-words.md）: she turns once round where she stands, generated, no clip. Pure: meters on her floor,
 * radians, seconds; no Three.js, so it is measured on its own (tests/body-acts-turn.test.ts).
 *
 * A full turn ends where it began, so while it plays this is the owner of her feet, heading and hips (figure.ts) and the gait simply waits
 * with its state as it was; nothing of the gait changes and nothing of her moves along the floor afterwards.
 *
 * The shape, in the order a person does it:
 *  - a small counter-turn and a dip (anticipation);
 *  - the turn itself: eight small steps, alternating, each foot placed ahead of where her body is going to be, on an arc around her, a
 *    little wider than she stands: the inner foot opens well out, the outer one only comes a little past her, so her shoes never pass through
 *    each other (six even steps on a narrow arc did, for three quarters of the turn); heels a little up; a planted foot never moves;
 *  - her head stays on you as long as her neck lets it, then whips round ahead of the body (a dancer's spot);
 *  - arms open a little and fall, her chest leads;
 *  - a touch past the front, then back, the knees taking it.
 * Her mood adds, each 0 at her own baseline (turnSpecFor, character.ts): delighted, half a step too far, taken back as she settles; sleepy or
 * burdened, a small slump before she goes; close, the turn carries her a little nearer to you, on the same steps (figure.ts moves the gait's
 * whole state there on the last frame, so nothing of her moves then).
 */
import type { FootState, ToeLever } from '../gait-types';
import type { BodyMood } from './character';

const DEG = Math.PI / 180;
const S5 = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (10 + x * (-15 + 6 * x)); };
/** ∫ S5: 0 → 0.5 over 0..1 (speed ramps up smoothly, no step in acceleration). */
const S5int = (u: number) => u * u * u * u * (2.5 - 3 * u + u * u);
/** A bump 0 → 1 → 0, at rest at both ends. */
const bump = (u: number) => { const x = Math.min(1, Math.max(0, u)); return 64 * x * x * x * (1 - x) * (1 - x) * (1 - x); };

export const TURN_KNOBS = Object.freeze({
  anticipationS: 0.28, settleS: 0.5, counter: 8 * DEG,
  /** Main turn (s): calm … lively, then divided by the character's tempo. */
  mainS: [2.4, 1.7] as const, minMainS: 1.6,
  /** Share of the main turn spent getting up to speed (and again slowing down). */
  ramp: 0.3,
  steps: 8,
  /** As a foot lands it is this far ahead of her body (rad), [inner, outer] (the inner: on the side she turns to): where it points, where it stands. */
  toe: [39 * DEG, 13 * DEG] as const, place: [62 * DEG, 45 * DEG] as const,
  /** Her feet are at least this far from her middle while she turns (share of ankle to toe tip): a shoe's room beside the other; at most this much wider than she stands. */
  arc: 0.9, arcMost: 2.2,
  clearanceM: 0.022,
  /** Her hips go this share of the way over the foot she stands on at each step (little steps: more would waddle). */
  sway: 0.12,
  /** Heels up while she turns (rad, about the toes). */
  heel: 0.11,
  /** Arms open by this share of their relaxed drop (calm … lively). */
  arms: [0.14, 0.34] as const,
  /** Her elbows unfold by this share, or she turns with her hands still held together in front. */
  elbows: 0.55,
  dipM: [0.016, 0.028] as const,
  overshoot: [6 * DEG, 12 * DEG] as const,
  /** Delighted: this much further round (rad), her last foot with her; its step back lifts this share of a step at most, and takes this long. */
  extra: 26 * DEG, extraBackS: 0.42,
  /** Reluctant: this long a slump before she goes (s), her hips this much lower (m), her head down (rad). */
  hesitateS: 0.95, slumpM: 0.012, slumpHead: 9 * DEG,
  /** Close: this much nearer to you at most (m), and never more than this share of how far you are. */
  nearM: 0.5, nearShare: 0.07,
  /** How far her head stays turned back against her body (neck and head together). */
  spot: 68 * DEG,
});

/** How she turns: from her mood and character (turnSpecFor). `dir` +1: toward her left. */
export interface TurnSpec {
  dir: 1 | -1; mainS: number; arms: number; dipM: number; overshoot: number;
  /** From her mood; absent or 0: none (her baseline). `extra` rad too far, `hesitateS` a slump first, `near` meters she ends away from where she began. */
  extra?: number; hesitateS?: number; near?: { x: number; z: number };
  /** Multiplies the settle (comfortable: longer and softer); absent: 1. */
  settle?: number;
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** `energy` 0..1 (lively); `tempo` and `amplitude` are the character's motion style (1: none). */
export function turnSpecFor(energy: number, dir: 1 | -1, style: { tempo?: number; amplitude?: number; mood?: Readonly<BodyMood>; reluctant?: number } = {}): TurnSpec {
  const e = Math.min(1, Math.max(0, Number.isFinite(energy) ? energy : 0.5));
  const tempo = Math.min(1.3, Math.max(0.58, style.tempo ?? 1)), amp = Math.min(1.35, Math.max(0.55, style.amplitude ?? 1));
  const mood = style.mood, unwilling = Math.min(1, Math.max(0, style.reluctant ?? 0)), glad = mood ? Math.max(0, mood.excited) * (1 - unwilling) : 0;
  return {
    dir, mainS: Math.max(TURN_KNOBS.minMainS, lerp(TURN_KNOBS.mainS[0], TURN_KNOBS.mainS[1], e) / tempo),
    arms: lerp(TURN_KNOBS.arms[0], TURN_KNOBS.arms[1], e) * amp,
    dipM: lerp(TURN_KNOBS.dipM[0], TURN_KNOBS.dipM[1], e) * amp,
    overshoot: lerp(TURN_KNOBS.overshoot[0], TURN_KNOBS.overshoot[1], e) * amp,
    extra: TURN_KNOBS.extra * Math.min(1, glad + 0.2 * (mood?.bored ?? 0) * (1 - unwilling)), hesitateS: TURN_KNOBS.hesitateS * unwilling,
    settle: 1 + 0.35 * (mood?.ease ?? 0) + 0.3 * unwilling,
  };
}

export interface TurnStart {
  x: number; z: number; heading: number;
  feet: readonly [Readonly<FootState>, Readonly<FootState>];
  pelvis: Readonly<{ lateral: number; vertical: number; forward: number }>;
}
export interface TurnPose {
  heading: number;
  /** How far she has moved over the floor since she began (m). */
  moved: { x: number; z: number };
  feet: [FootState, FootState];
  pelvis: { lateral: number; vertical: number; forward: number };
  /** Head (and neck) yaw against her chest, and a little tilt (rad); her chest's lead; how far each arm opens (share, [left, right]) and her elbows unfold. */
  headYaw: number; headRoll: number; headPitch: number; chestYaw: number; arms: [number, number]; elbows: number;
  /** How far round she has gone (rad, 0..2π and a little past). */
  turned: number;
  /** Each foot's swing 0..1, null while it is down (the sole follow reads it). */
  swing: [number | null, number | null];
  done: boolean;
}

interface Step { foot: 0 | 1; from: number; to: number; yawFrom: number; yawTo: number; at: number; dur: number; fromScale: number; toScale: number; fromNear: number; toNear: number; lift: number }

export class TurnInPlace {
  private t = 0;
  private readonly total: number;
  private readonly settleS: number;
  private readonly hesitateS: number;
  private readonly extra: number;
  private readonly steps: Step[] = [];
  private readonly rel: { x: number; z: number; yaw: number }[];

  constructor(readonly spec: TurnSpec, private readonly start: TurnStart, private readonly toes: readonly [ToeLever, ToeLever]) {
    const K = TURN_KNOBS;
    this.extra = Math.max(0, spec.extra ?? 0); this.hesitateS = Math.max(0, spec.hesitateS ?? 0);
    const over = this.extra / K.extra;
    this.settleS = K.settleS * (spec.settle ?? 1) + over * 0.3;
    this.total = this.hesitateS + K.anticipationS + spec.mainS + this.settleS;
    this.rel = [0, 1].map(i => ({ x: start.feet[i].x - start.x, z: start.feet[i].z - start.z, yaw: start.feet[i].yaw }));
    // Alternating, the foot on the side she turns to first; each lands a little ahead of the body; the last two land on their old places.
    const n = K.steps, each = spec.mainS / n, at = [0, 0], yaws = [0, 0], scale = [1, 1], near = [0, 0];
    for (let k = 0; k < n; k++) {
      const foot = ((spec.dir > 0 ? 0 : 1) + k) % 2 as 0 | 1;
      const begins = K.anticipationS - 0.04 + k * each, dur = each * 0.94;
      const last = k >= n - 2;
      const inner = k % 2 as 0 | 1, body = this.angle(begins + dur), more = k === n - 2 ? this.extra : 0; // delighted: the inner foot goes too far, opening out
      const to = last ? 2 * Math.PI + more : Math.min(2 * Math.PI, body + K.place[inner]), yawTo = last ? 2 * Math.PI + more : Math.min(2 * Math.PI, body + K.toe[inner]);
      const stands = Math.hypot(this.rel[foot].x, this.rel[foot].z), toScale = last ? 1 : Math.min(K.arcMost, Math.max(1, K.arc * toes[foot].forward / Math.max(1e-6, stands)));
      const toNear = last ? 1 : this.travelled(begins + dur + 0.1);
      this.steps.push({ foot, from: at[foot], to, yawFrom: yaws[foot], yawTo, at: begins, dur, fromScale: scale[foot], toScale, fromNear: near[foot], toNear, lift: 1 });
      at[foot] = to; yaws[foot] = yawTo; scale[foot] = toScale; near[foot] = toNear;
    }
    // Half a step too far: the same foot takes it back as her body comes back over it.
    const foot = spec.dir > 0 ? 0 : 1;
    if (this.extra > 0) this.steps.push({ foot, from: at[foot], to: 2 * Math.PI, yawFrom: yaws[foot], yawTo: 2 * Math.PI, at: K.anticipationS + spec.mainS + 0.06, dur: K.extraBackS, fromScale: 1, toScale: 1, fromNear: 1, toNear: 1, lift: Math.min(1, over * 2) * 0.7 });
  }

  get duration(): number { return this.total; }

  /** How much of the way nearer she has gone at time t (0..1): with the turn, eased at both ends. */
  private travelled(t: number): number { return S5((t - TURN_KNOBS.anticipationS) / this.spec.mainS); }

  /** How far round her body has gone at time t (rad, before the direction; from the end of any slump): counter-turn, turn, a little past, back. */
  angle(t: number): number {
    const K = TURN_KNOBS, { mainS } = this.spec, overshoot = this.spec.overshoot + this.extra * 0.75, a = K.anticipationS;
    if (t <= 0) return 0;
    if (t < a) return -K.counter * S5(t / a);
    if (t < a + mainS) return -K.counter + (2 * Math.PI + overshoot + K.counter) * cruise((t - a) / mainS, K.ramp);
    return 2 * Math.PI + overshoot * (1 - S5((t - a - mainS) / this.settleS));
  }

  step(dt: number): TurnPose {
    const K = TURN_KNOBS, { dir, mainS } = this.spec, a = K.anticipationS;
    this.t = Math.min(this.total, this.t + Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0)));
    const h = this.hesitateS, t = Math.max(0, this.t - h), turned = this.angle(t), done = this.t >= this.total - 1e-9, settleS = this.settleS;
    const went = this.travelled(t), near = this.spec.near ?? { x: 0, z: 0 };
    // The slump before she goes: down slowly, a breath there, and out of it into the turn's own dip.
    const slump = h > 0 ? Math.min(1, h / 0.5) * S5(this.t / (h * 0.6)) * (1 - S5((this.t - h) / (a * 1.3))) : 0;
    const heading = this.start.heading + dir * turned;
    // Feet: where each has got to on its arc, lifted while it goes; heels up on the balls while she turns.
    const up = S5(t / a) * (1 - S5((t - a - mainS + 0.1) / (settleS * 0.7))), pitch = K.heel * up;
    const feet: FootState[] = [], moving: number[] = [-1, -1];
    for (const i of [0, 1] as const) {
      let alpha = 0, points = 0, scale = 1, toward = 0, lift = 0, phase: FootState['phase'] = 'planted';
      for (const s of this.steps) {
        if (s.foot !== i || t < s.at) continue;
        const u = Math.min(1, (t - s.at) / s.dur), across = cruise((u - 0.05) / 0.9, 0.35); // an even swing: a sharper one throws her toe tip through a quarter turn in two frames
        alpha = s.from + (s.to - s.from) * across; points = s.yawFrom + (s.yawTo - s.yawFrom) * across; scale = s.fromScale + (s.toScale - s.fromScale) * across;
        toward = s.fromNear + (s.toNear - s.fromNear) * across;
        lift = K.clearanceM * s.lift * bump(u); phase = u < 1 ? 'swing' : 'planted';
        if (u < 1) moving[i] = u;
      }
      const rel = this.rel[i], turn = dir * alpha, c = Math.cos(turn), sn = Math.sin(turn);
      const yaw = rel.yaw + dir * points;
      let x = this.start.x + near.x * toward + (rel.x * c + rel.z * sn) * scale, z = this.start.z + near.z * toward + (-rel.x * sn + rel.z * c) * scale;
      // Rolled about its toes: the ankle rises and comes forward, the toe stays.
      const { forward: f, drop: d } = this.toes[i], p = pitch;
      const along = f - (f * Math.cos(p) - d * Math.sin(p));
      x += Math.sin(yaw) * along; z += Math.cos(yaw) * along;
      lift += d * Math.cos(p) + f * Math.sin(p) - d;
      feet.push({ phase, x, z, lift: lift + this.start.feet[i].lift * (1 - up), yaw, pitch: p });
    }
    // Hips: down before she goes, a little up on the turn (with her heels), down again as she lands; toward the foot she stands on.
    const rise = (i: 0 | 1) => this.toes[i].drop * Math.cos(pitch) + this.toes[i].forward * Math.sin(pitch) - this.toes[i].drop;
    const vertical = this.start.pelvis.vertical - this.spec.dipM * bump(t / (a * 1.6)) - this.spec.dipM * bump((t - a - mainS + 0.18) / (settleS + 0.1)) - K.slumpM * slump
      + Math.min(rise(0), rise(1)) * 0.8;
    let lateral = this.start.pelvis.lateral;
    for (const i of [0, 1] as const) {
      if (moving[i] < 0) continue;
      const s = feet[1 - i], leftX = Math.cos(heading), leftZ = -Math.sin(heading);
      const side = (s.x - this.start.x - near.x * went) * leftX + (s.z - this.start.z - near.z * went) * leftZ;
      lateral += side * K.sway * Math.sin(Math.PI * moving[i]) ** 2; // at rest at both ends of the step
    }
    // Her head: stays on you, then goes round first. r is her head against her body (before the direction).
    const R = K.spot, sat = (x: number) => R * Math.tanh(x / R), w = 55 * DEG;
    const early = turned <= 0 ? -turned : -sat(turned), late = sat(2 * Math.PI - turned);
    const whip = S5((turned - (Math.PI - w)) / (2 * w));
    const headYaw = dir * (early + (late - early) * whip);
    const settle = (t - a - mainS + 0.1) / (settleS + 0.05), headRoll = -dir * 5 * DEG * bump(settle) + dir * 4 * DEG * slump;
    const lead = bump((t - a * 0.6) / (mainS * 1.05));
    const open = S5((t - a + 0.05) / 0.45) * (1 - S5((t - a - mainS + 0.3) / 0.65));
    const arm = this.spec.arms * open;
    const pelvis = { lateral, vertical, forward: this.start.pelvis.forward };
    return {
      swing: [moving[0] < 0 ? null : moving[0], moving[1] < 0 ? null : moving[1]],
      heading, moved: { x: near.x * went, z: near.z * went }, feet: feet as [FootState, FootState], pelvis, headYaw, headRoll, headPitch: K.slumpHead * slump, chestYaw: dir * 8 * DEG * lead,
      arms: dir > 0 ? [arm, arm * 0.75] : [arm * 0.75, arm], elbows: K.elbows * open, turned, done,
    };
  }
}

/** 0 → 1 over u: speed eases up over `ramp`, holds, eases down over `ramp` (position, speed and acceleration continuous). */
export function cruise(u: number, ramp: number): number {
  const x = Math.min(1, Math.max(0, u)), r = ramp, v = 1 / (1 - r);
  if (x < r) return v * r * S5int(x / r);
  if (x <= 1 - r) return v * (r / 2 + (x - r));
  return 1 - v * r * S5int((1 - x) / r);
}

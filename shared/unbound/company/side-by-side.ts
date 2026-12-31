/**
 * 2026-12-25 (docs/claude/2026-12-25-stand-side-by-side.md): several on one full screen, seen from outside: whoever stands still covers nobody's face and
 * nobody's upper body, and everybody can be clicked. The floor (shared/unbound/company/bodies.ts) only keeps them out of each other's bodies: straight in
 * front of someone a step back is "free" there and hides her on the screen. Here the ruler is the picture: each one's outline where her own window draws her
 * (the floor framing's eye for her depth, her measured width: hair, sleeves, skirt), and how much of the farther one the nearer one's outline covers.
 *
 * `standBeside` picks where one stands for the wish she has (an entry, her own walk): the wish itself when it is clear, else the cheapest place around it.
 * Room for all: side by side with air between. No room (a narrow or upright screen, wide models): the least covered, a face last of all, a step back
 * into the gap between two heads when that shows more. Walking past in front of someone is not looked at here, only where she comes to stand.
 * Pure: no Electron, no Three.js, no clock.
 */
import { framedEyeHeight, framingGeometry, type FramingWorld } from '../framing/floor';
import { HALF_WIDTH_SHARE, sizeAtDepth, depthForSize, type ScreenFrame } from '../screen-terms';
import { placementAcross, type Placement } from '../world';
import { STAGE_BODY_KNOBS } from './bodies';

/** Somebody standing (or about to): where, and her measures (m). `halfM`: half her outline across, null: not measured yet. */
export interface Standing { xM: number; depthM: number; heightM: number; faceM?: number | null; halfM?: number | null; /** Her room on the floor (m); absent: a typical one. */ radiusM?: number }
/** Her outline on the display: shares of its width across, of its height down. */
export interface Outline { x: number; half: number; headHalf: number; crown: number; chin: number; waist: number; depthM: number }

export const SIDE_BY_SIDE = Object.freeze({
  /** Air between two outlines side by side (share of the display's width), and how much of it is enough to leave a wish as it is. */
  gap: 0.025, gapEnough: 0.5,
  /** Her upper body starts at this share of her height. */
  waist: 0.55,
  /** Where her middle may be (shares of the width), and the step it is tried in. */
  across: Object.freeze([0.04, 0.96] as const), step: 0.01,
  /** The sizes tried, as shares of the wished one: beside each other first, then a row back. Never smaller than `farthest` of the usable height. */
  sizes: Object.freeze([1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58, 0.52, 0.46] as const), farthest: 0.33,
  /** Depths this close (m) may be drawn in either order (company/bodies.ts stackHysteresisM): covering is counted both ways. */
  tieM: 0.12,
  /** A pair is fine while no more than this share of a face, of an upper body, is covered. */
  faceOk: 0.02, upperOk: 0.05,
  /** What a place costs: a face covered (any, and per share), an upper body, missing air, her own outline past the screen's edge, way across, a step back, a way there through somebody, inside somebody. */
  faceAny: 6, face: 60, upper: 8, air: 0.6, cut: 3, wholeCut: 40, shift: 0.5, back: 1, blocked: 5, inside: 200,
});
const K = SIDE_BY_SIDE;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const RADIUS_M = 0.25;

/** Half her width (m): measured, else a typical share of her height. */
export const halfWidthOf = (body: Pick<Standing, 'halfM' | 'heightM'>): number => clamp(finite(body.halfM) && body.halfM > 0 ? body.halfM : body.heightM * HALF_WIDTH_SHARE, body.heightM * 0.06, body.heightM * 0.6);

/** Where her window draws her when she stands there; null: it cannot be worked out. */
export function outlineOf(frame: ScreenFrame & FramingWorld, body: Standing): Outline | null {
  const g = framingGeometry(frame), d = frame.viewerDistanceM, ahead = d + body.depthM, h = body.heightM;
  if (!g || !(ahead > 1e-6) || !(h > 0) || !(frame.screen.widthM > 0) || !finite(body.xM)) return null;
  const faceM = finite(body.faceM) && body.faceM > h * 0.5 && body.faceM < h ? body.faceM : h * 0.92, head = 2 * (h - faceM);
  const eye = framedEyeHeight(g, body.depthM, { heightM: h, faceM }), t = d / ahead, w = frame.screen.widthM;
  const y = (up: number) => 0.5 - (up - eye) * t / frame.screen.heightM, half = halfWidthOf(body);
  return { x: 0.5 + body.xM * t / w, half: half * t / w, headHalf: Math.min(half, head * 0.55) * t / w, crown: y(h), chin: y(h - head), waist: y(h * K.waist), depthM: body.depthM };
}

const span = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
/** The air between two outlines across (share of the width); negative: they overlap across. */
export const airBetween = (a: Outline, b: Outline): number => Math.abs(a.x - b.x) - a.half - b.half;

/** The share of `far`'s face and upper body that `near`, drawn over her, covers (only what is on the screen counts). */
function hidden(near: Outline, far: Outline, bottom: number): { face: number; upper: number } {
  const over = (half: number, top: number, low: number) => { // the box of `far`, under `near`'s head and under her shoulders and down
    const from = Math.max(0, top), to = Math.min(bottom, low), area = 2 * half * (to - from);
    if (!(area > 0)) return 0;
    const head = span(far.x - half, far.x + half, near.x - near.headHalf, near.x + near.headHalf) * span(from, to, near.crown, near.chin);
    return (head + span(far.x - half, far.x + half, near.x - near.half, near.x + near.half) * span(from, to, near.chin, Infinity)) / area;
  };
  const body = Math.max(1e-6, Math.min(bottom, far.waist) - far.chin) * far.half, head = Math.max(0, far.chin - Math.max(0, far.crown)) * far.headHalf;
  const face = over(far.headHalf, far.crown, far.chin);
  return { face, upper: (face * head + over(far.half, far.chin, far.waist) * body) / (head + body) };
}
/** How much of the farther one of two is covered (about the same depth: the worse of both orders). */
export function coverBetween(a: Outline, b: Outline, bottom = 1): { face: number; upper: number } {
  if (airBetween(a, b) >= 0) return { face: 0, upper: 0 };
  const ways = Math.abs(a.depthM - b.depthM) < K.tieM ? [hidden(a, b, bottom), hidden(b, a, bottom)] : [a.depthM < b.depthM ? hidden(a, b, bottom) : hidden(b, a, bottom)];
  return { face: Math.max(...ways.map(w => w.face)), upper: Math.max(...ways.map(w => w.upper)) };
}
/** The line the screen shows people down to (share of the display's height): the work area's bottom. */
export const shownBottom = (frame: ScreenFrame): number => (frame.workArea.y + frame.workArea.height - frame.display.y) / frame.display.height;

/** What one pair costs on the screen (0: side by side with air between). */
function pairCost(a: Outline, b: Outline, bottom: number): number {
  const air = airBetween(a, b);
  if (air >= K.gap) return 0;
  const c = coverBetween(a, b, bottom);
  return (c.face > K.faceOk ? K.faceAny + K.face * c.face : 0) + K.upper * c.upper + K.air * clamp(1 - air / K.gap, 0, 1);
}
/** Two stand so that both are seen: no face and hardly any body covered. */
export function seenBoth(frame: ScreenFrame & FramingWorld, a: Standing, b: Standing): boolean {
  const oa = outlineOf(frame, a), ob = outlineOf(frame, b);
  if (!oa || !ob) return true;
  const c = coverBetween(oa, ob, shownBottom(frame));
  return c.face <= K.faceOk && c.upper <= K.upperOk;
}
const inside = (a: Standing, b: Standing) => Math.hypot(a.xM - b.xM, a.depthM - b.depthM) < (a.radiusM ?? RADIUS_M) + (b.radiusM ?? RADIUS_M) + STAGE_BODY_KNOBS.marginM;
/** The straight way there runs into somebody standing. */
function blocked(from: { xM: number; depthM: number }, at: Standing, others: readonly Standing[]): boolean {
  const dx = at.xM - from.xM, dz = at.depthM - from.depthM, l2 = dx * dx + dz * dz;
  if (l2 < 1e-6) return false;
  return others.some(o => { const s = clamp(((o.xM - from.xM) * dx + (o.depthM - from.depthM) * dz) / l2, 0, 1), reach = (at.radiusM ?? RADIUS_M) + (o.radiusM ?? RADIUS_M) + STAGE_BODY_KNOBS.marginM + STAGE_BODY_KNOBS.stopShortM;
    return s > 0 && Math.hypot(from.xM + dx * s - o.xM, from.depthM + dz * s - o.depthM) < reach; });
}

/** The work area's sides (shares of the display's width). */
const sides = (frame: ScreenFrame): [number, number] => { const left = (frame.workArea.x - frame.display.x) / frame.display.width; return [left, left + frame.workArea.width / frame.display.width]; };
/** `across` with all of her inside the work area (wider than it: its middle). */
const wholeIn = (frame: ScreenFrame, across: number, half: number): number => { const [left, right] = sides(frame), air = 0.002; return right - left < 2 * (half + air) ? (left + right) / 2 : clamp(across, left + half + air, right - half - air); };

export interface StandOptions {
  /** All of her has to be on the screen (I-297: from another screen, or an upright one). */
  whole?: boolean;
  /** She walks there from here (absent: she comes out there). */
  from?: { xM: number; depthM: number } | null;
  /** You (or her words to you) named how near: only across that row, never a row back ("come here" must not send her away). */
  oneRow?: boolean;
}
/** What standing at `at` costs her among the others, without the way she is moved from her wish. */
export function placeCost(frame: ScreenFrame & FramingWorld, at: Standing, others: readonly Standing[], options: StandOptions = {}): number {
  const mine = outlineOf(frame, at);
  if (!mine) return 0;
  const bottom = shownBottom(frame), [left, right] = sides(frame);
  const cut = (Math.max(0, left - (mine.x - mine.half)) + Math.max(0, mine.x + mine.half - right)) / (2 * mine.half);
  let cost = cut * (options.whole ? K.wholeCut : K.cut);
  for (const other of others) { const o = outlineOf(frame, other); if (o) cost += pairCost(mine, o, bottom); if (inside(at, other)) cost += K.inside; }
  return cost + (options.from && blocked(options.from, at, others) ? K.blocked : 0);
}

/** The wish is already fine: nobody's outline over anybody's, some air between, nobody's body touched, the way there free. */
function fine(frame: ScreenFrame & FramingWorld, at: Standing, others: readonly Standing[], options: StandOptions): boolean {
  const mine = outlineOf(frame, at);
  if (options.from && blocked(options.from, at, others)) return false;
  return !mine || others.every(other => { const o = outlineOf(frame, other); return !inside(at, other) && (!o || airBetween(mine, o) >= K.gap * K.gapEnough); });
}

/** Where she stands for the wish `who` (her place and measures): the wish when it is clear of the others on the screen, else the cheapest place near it. */
export function standBeside(frame: ScreenFrame & FramingWorld, who: Standing, others: readonly Standing[], options: StandOptions = {}): Placement {
  const wish: Placement = { xM: who.xM, depthM: who.depthM };
  if (!others.length || fine(frame, who, others, options)) return wish;
  const size = sizeAtDepth(frame, who.heightM, who.depthM), mine = outlineOf(frame, who);
  if (size === null || !mine) return wish;
  let best = wish, least = placeCost(frame, who, others, options);
  for (const [row, share] of (options.oneRow ? K.sizes.slice(0, 1) : K.sizes).entries()) {
    const depth = row === 0 ? who.depthM : depthForSize(frame, who.heightM, size * share);
    if (depth === null || (row > 0 && size * share < K.farthest)) continue;
    const back = K.back * -Math.log(share), row0 = outlineOf(frame, { ...who, ...placementAcross(frame, 0.5, depth) });
    if (back >= least) break; // every row from here costs more than what is found
    for (let step = K.across[0]; step <= K.across[1] + 1e-9; step += K.step) {
      const across = options.whole && row0 ? wholeIn(frame, step, row0.half) : step;
      const moved = back + K.shift * Math.abs(across - mine.x);
      if (moved >= least) continue;
      const at = placementAcross(frame, across, depth), cost = moved + placeCost(frame, { ...who, ...at }, others, options);
      if (cost < least - 1e-9) { least = cost; best = at; }
    }
  }
  return best;
}

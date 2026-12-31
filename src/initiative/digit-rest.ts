/**
 * Each digit rested on her (side-surface.ts): the turn at its root (about its own axis; a finger's shared out along its joints) that
 * keeps every point of it outside her surface under where the turn carries it, softly bounded, and what is left for the whole hand to
 * lift. A finger given only by its place: straight on from the knuckle, turned there. Split out of side-surface.ts unchanged (round 4).
 */
import { Vector3 } from 'three';
import type { SideSample, WaistSide } from './waist-measure';
import type { FrontNow } from './thumb-front';
import { clearingTurn, frontShort, thumbWrap, THUMB_WRAP } from './thumb-wrap';
import type { DigitPoint, DigitShape } from './digit-shape';
import { SIDE_SURFACE } from './side-surface-config';
import { softClamp, softMax, solveTurn } from './fit-math';
import { restDistal } from './distal-curl';
import { across1D, rowMean, surfaceAt, type Layout } from './surface-layout';

/** The hand's plane over her side and what her surface is read from (fitHand). */
export interface Plane { a: number; b: number; c: number; lb: number; ln: number; palm: number; layout: Layout; S: Float64Array; U: Float64Array; H: Float64Array;
  /** Her side's frame (where a point of the hand is, anchor-local) and the front of her hip as the thumb reads it (thumb-front.ts; null: not read). */
  side?: WaistSide; front?: FrontNow | null }
/** A digit's turn bounds by the way it turns (+: a turn lifts it, the thumb; −: a turn brings it in, a finger's curl), in lifting terms. */
const bounds = (way: number): readonly [number, number] => way > 0 ? SIDE_SURFACE.thumb : [-SIDE_SURFACE.bend[1], -SIDE_SURFACE.bend[0]];

/** How far point i of a digit is from clearing her (+: into her) at (t, t2), and how fast t (or t2, by `second`) lifts it. */
export type DigitAt = (i: number, t: number, t2: number, second?: boolean) => { short: number; rate: number };

/**
 * Where a digit's points are as it turns, read against her (restDigit, distal-curl.ts). `t`: the digit's turn in lifting terms (a turn
 * of way·t: at the root about `axis`, or shared out along a finger's joints by `share`); `t2`: a finger's further curl past its knuckle
 * (shared out by `distal`). The joints are turned outermost first, each about where it is at rest.
 */
export function digitReader(digit: DigitShape, plane: Plane): { way: number; at: DigitAt } {
  const { a, b, c, lb, ln, layout, S, U, H } = plane, { points, root, axis, chain, wrap } = digit;
  const way = Math.sign(points[points.length - 1]?.lever ?? 0) || 1;
  const place = (i: number, t: number, t2: number, into: number[]): number[] => {
    const p = points[i];
    into[0] = p.s; into[1] = p.u; into[2] = p.n;
    if (!chain) {
      // The thumb's wrap (thumb-wrap.ts): `t2` is its curl past the root, the joints outermost first, each about where it is at rest.
      if (wrap) for (let j = Math.min(i - 1, wrap.length - 1); j >= 0; j--) turnAbout(into, wrap[j], wrap[j].axis, t2 * wrap[j].share);
      return turnAbout(into, root, axis, way * t);
    }
    for (let j = Math.min(i, chain.length - 1); j >= 0; j--) turnAbout(into, chain[j], chain[j].axis, way * (t * chain[j].share + t2 * chain[j].distal));
    return into;
  };
  const x = [0, 0, 0], y = [0, 0, 0], STEP = 1e-4, p1 = new Vector3(), p2 = new Vector3();
  const outAt = (ps: number, pu: number, pn: number) => a + b * ps * lb + c * pu + pn * ln;
  const at: DigitAt = (i, t, t2, second = false) => {
    const [s, u, n] = place(i, t, t2, x), [s2, u2, n2] = second ? place(i, t, t2 + STEP, y) : place(i, t + STEP, t2, y);
    // Where it is over her side: the hand's own frame leans (b) and rolls (c), so a point off the hand's plane (n) sits back along and
    // across her side by its normal's share of each. The thumb reads the front of her hip round her axis where it was read
    // (thumb-front.ts), her side's rows elsewhere.
    if (digit.finger === 'thumb' && plane.front && plane.side) {
      const here = frontShort(plane, anchored(plane.side, s * lb - n * b * ln, u - n * c * ln, outAt(s, u, n), p1), points[i].clear);
      const next = here && frontShort(plane, anchored(plane.side, s2 * lb - n2 * b * ln, u2 - n2 * c * ln, outAt(s2, u2, n2), p2), points[i].clear);
      if (here && next) return { short: here.short, rate: (next.r - here.r) / STEP };
    }
    const under = surfaceAt(layout, S, U, H, (digit.rows[i] ?? -1) >= 0, s * lb - n * b * ln, u - n * c * ln);
    return { short: under === null ? NaN : under + points[i].clear - outAt(s, u, n), rate: (outAt(s2, u2, n2) - outAt(s, u, n)) / STEP };
  };
  return { way, at };
}

/**
 * A digit of this model rested on her: the turn at its root (about its own axis; a finger's shared out along its joints) that keeps
 * every point of it outside her surface under where the turn carries it, the least such, softly bounded (solveTurn); then a finger curls
 * on past its knuckle where her side still falls away under its tip (distal-curl.ts); and what is left of the closest point (+: still
 * into her, for the whole hand to lift). In lifting terms (a turn of way·t); a curled finger also moves along the hand as it turns, and
 * her side may slope there, so each point is read where it is.
 */
export function restDigit(digit: DigitShape, plane: Plane): { turn: number; distal: number; left: number } {
  return settleDigit(digit, plane, turnDigit(digit, plane));
}

/** A digit's turn in lifting terms (`t`, a turn of way·t) and how it reads her, before its curl past the knuckle (restDigit's first step). */
export interface DigitTurn { t: number; way: number; at: DigitAt; floor: (i: number) => number }

/** restDigit's first step: the least turn that keeps every point of the digit outside her, softly bounded (solveTurn). */
export function turnDigit(digit: DigitShape, plane: Plane): DigitTurn {
  const { ln, palm } = plane, { points } = digit, { way, at } = digitReader(digit, plane), [low, high] = bounds(way);
  // A point the turn barely moves (next to the root) asks nothing of it; the lift keeps it off her.
  // The thumb, rounded and read round her axis, asks with every point past its root, each read at the rate the turn really moves it
  // round her (round 7: its tip points along the root's axis, so by its lever it asked nothing; on Gene the wrapped tip was left 0.2 palm
  // lengths into her and lifted the whole hand off her by that).
  const rounded = digit.wrap?.length ? THUMB_WRAP.least : 0;
  const floor = (i: number) => rounded ? 0.05 * palm : 0.3 * way * points[i].lever * ln;
  const asks = (i: number) => rounded ? i > 0 : floor(i) > 0.3e-3 * palm;
  // The thumb is turned onto her already rounded (thumb-wrap.ts THUMB_WRAP.least): its root lifts as far forward as the C needs.
  const t = rounded ? clearingTurn(points.length, asks, (i, turn) => at(i, turn, rounded), low, high)
    : solveTurn(points.length, asks, (i, turn) => at(i, turn, rounded), floor, low, high, SIDE_SURFACE.bendSoft);
  return { t, way, at, floor };
}

/**
 * restDigit's second step, at the turn `turn.t` (which finger-group.ts may have raised to keep the fingers together): the curl past the
 * knuckle (distal-curl.ts) and what is left of the closest point.
 */
export function settleDigit(digit: DigitShape, plane: Plane, turn: DigitTurn): { turn: number; distal: number; left: number } {
  const { t, way, at, floor } = turn, { points } = digit;
  const t2 = digit.chain ? restDistal(digit, t, at, floor, plane.palm) : digit.wrap ? thumbWrap(digit, t, at) : 0;
  let left = -Infinity;
  for (let i = 0; i < points.length; i++) { const short = at(i, t, t2).short; if (Number.isFinite(short)) left = Math.max(left, short); }
  // The thumb's wrap is a curl as the rig has it (+: flexion), not in lifting terms.
  return { turn: way * t, distal: digit.wrap ? t2 : way * t2, left };
}

/** A point over her side (along it, across it, out) where it is, anchor-local. */
function anchored(side: WaistSide, along: number, across: number, out: number, into: Vector3): Vector3 {
  return into.copy(side.centre).addScaledVector(side.along, along).addScaledVector(side.across, across).addScaledVector(side.out, out);
}

/** Turns point `p` (s, u, n) about the line through `pivot` along the unit `axis` by `angle` (Rodrigues), in place. */
export function turnAbout(p: number[], pivot: { s: number; u: number; n: number }, axis: { s: number; u: number; n: number }, angle: number): number[] {
  const cs = Math.cos(angle), sn = Math.sin(angle), dx = p[0] - pivot.s, dy = p[1] - pivot.u, dz = p[2] - pivot.n, kx = axis.s, ky = axis.u, kz = axis.n;
  const kd = kx * dx + ky * dy + kz * dz;
  p[0] = pivot.s + dx * cs + (ky * dz - kz * dy) * sn + kx * kd * (1 - cs);
  p[1] = pivot.u + dy * cs + (kz * dx - kx * dz) * sn + ky * kd * (1 - cs);
  p[2] = pivot.n + dz * cs + (kx * dy - ky * dx) * sn + kz * kd * (1 - cs);
  return p;
}

/** A finger given only its place: straight on from the knuckle at each finger row (her side's frame), turned at the knuckle. */
export function restStraight(points: StraightPoint[], plane: Plane): { turn: number; distal: number; left: number } {
  const { a, b, c, palm } = plane, [low, high] = bounds(-1), need: number[] = [], rows: { base: number; under: number; lever: number }[] = [];
  for (const point of points) {
    if (point.under === null) continue;
    const base = a + b * point.s + c * point.u, under = point.under + point.clear, lever = -point.lever;
    rows.push({ base, under, lever });
    if (lever > 1e-3 * palm) need.push(Math.asin(Math.max(-1, Math.min(1, (under - base) / lever))));
  }
  const t = need.length ? softClamp(softMax(need, need.length, SIDE_SURFACE.bendSoft), low, high) : 0;
  let left = -Infinity;
  for (const row of rows) left = Math.max(left, row.under - (row.base + Math.sin(t) * row.lever));
  return { turn: -t, distal: 0, left };
}

interface StraightPoint extends DigitPoint { under: number | null }
/** A finger given only its place across the hand: a point at each finger row, straight on from the knuckle, her surface there read. */
export function straightFinger(u: number, layout: Layout, samples: readonly SideSample[], S: Float64Array, U: Float64Array, H: Float64Array,
  knuckle: number): StraightPoint[] {
  return layout.fingerRows.slice(0, 3).map(row => ({ s: rowMean(row, S), u, n: 0, lever: -Math.max(1e-6, samples[row[0]].s - knuckle),
    clear: samples[row[0]].clear, under: across1D(row, U, H, u) }));
}

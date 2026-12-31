/**
 * Her side as the rays found it (side-surface.ts): per side, once, what only depends on the rays' layout (each hit's neighbours,
 * weights, the rows in order; the per-hit values a frame works in), each frame where a hit is now (her hips sway under the hand), and
 * her surface read at a point between the rows. Split out of side-surface.ts unchanged (round 4).
 */
import type { Matrix4, Vector3 } from 'three';
import type { HandPart, SideSample, WaistSide } from './waist-measure';
import { SIDE_SURFACE } from './side-surface-config';

/**
 * Per side, what only depends on the rays' layout: each hit's neighbours across the hand (the nearest on each side in its row) and
 * along it (in the rows before and after it, the nearest across, within NEAR_ACROSS palm lengths), its least squares weight (a finger
 * row weighs the same however many rays it has), the finger rows, the knuckle and finger rows in order along the hand, every row's hits.
 */
export interface Layout {
  across: number[][]; along: number[][]; weights: Float64Array; fingerRows: number[][]; lineRows: number[][];
  /** Every row's hits, in order across the hand (as measured: a sway never reorders rays a fifth of a palm apart). */
  rowHits: Map<number, number[]>;
  /**
   * The thumb rows on each side of the hand ([−u, +u]): each row's hits on that side (in order across), the rows in order along the
   * hand, a row with none there left out. A thumb point reads her on its own side only, between the rows by where it is along her side
   * (round 4). Its rays go out on both sides (the two hands mirror each other); a point past its own side's hits used to take the
   * nearest hit on the other side, a hand's width away (Gene's opened thumb, past the front of her waist where its own rays found
   * nothing, read her back half and turned 49° off her), and read its own row whatever its place (One's thumb, turned in where her
   * hand leans out, read her 0.34 palm lengths from where its tip was and went 0.15 into her coat).
   */
  thumbLines: readonly [number[][], number[][]];
  /** The per-hit values fitHand works in, kept so a frame allocates none (AKIMBO3); B: the heights with the ordinary clearances (rest-roll.ts). */
  S: Float64Array; U: Float64Array; Y: Float64Array; H: Float64Array; R: Float64Array; B: Float64Array;
}
const NEAR_ACROSS = 0.2;
const layouts = new WeakMap<WaistSide, Layout>();
export function layoutOf(side: WaistSide, palm: number): Layout {
  let layout = layouts.get(side);
  if (layout) return layout;
  const { samples } = side, n = samples.length, rowHits = new Map<number, number[]>();
  samples.forEach((sample, k) => (rowHits.get(sample.row) ?? rowHits.set(sample.row, []).get(sample.row)!).push(k));
  for (const hits of rowHits.values()) hits.sort((x, y) => samples[x].u - samples[y].u);
  const across: number[][] = [], alongs: number[][] = [];
  for (let k = 0; k < n; k++) {
    const { s, u, row } = samples[k];
    let left = -1, right = -1, before = -1, after = -1, bs = Infinity, as = Infinity;
    for (let j = 0; j < n; j++) {
      if (j === k) continue;
      const o = samples[j], du = o.u - u, ds = o.s - s;
      if (o.row === row) {
        if (du < 0 && (left < 0 || du > samples[left].u - u)) left = j;
        if (du > 0 && (right < 0 || du < samples[right].u - u)) right = j;
      } else if (Math.abs(du) <= NEAR_ACROSS * palm && Math.abs(ds) > 1e-9) {
        const d = Math.abs(ds) + Math.abs(du);
        if (ds < 0 && d < bs) { bs = d; before = j; }
        if (ds > 0 && d < as) { as = d; after = j; }
      }
    }
    across.push([left, right].filter(j => j >= 0)); alongs.push([before, after].filter(j => j >= 0));
  }
  const rowsOf = (parts: readonly HandPart[]) => [...rowHits.entries()].filter(([, hits]) => parts.includes(samples[hits[0]].part))
    .sort((x, y) => samples[x[1][0]].s - samples[y[1][0]].s).map(entry => entry[1]);
  const fingerRows = rowsOf(['finger']), lineRows = rowsOf(['knuckle', 'finger']);
  const weights = Float64Array.from(samples, sample => SIDE_SURFACE.weight[sample.part] * (sample.part === 'finger' ? 3 / rowHits.get(sample.row)!.length : 1));
  const values = () => new Float64Array(n);
  const thumbRows = rowsOf(['thumb']), sideOf = (negative: boolean) =>
    thumbRows.map(hits => hits.filter(k => (samples[k].u < 0) === negative)).filter(hits => hits.length);
  const thumbLines = [sideOf(true), sideOf(false)] as const;
  layouts.set(side, layout = { across, along: alongs, weights, fingerRows, lineRows, rowHits, thumbLines, S: values(), U: values(), Y: values(), H: values(), R: values(), B: values() });
  return layout;
}

/**
 * Her surface (no clear) at (s, u) on her side: between the knuckle and finger rows (the thumb's: its own rows on its own side), across
 * each and then along the hand (linear; the nearest row's beyond them). Null without hits.
 */
export function surfaceAt(layout: Layout, S: Float64Array, U: Float64Array, H: Float64Array, thumb: boolean, s: number, u: number): number | null {
  const lines = thumb ? layout.thumbLines[u < 0 ? 0 : 1] : layout.lineRows;
  if (!lines.length) return null;
  let i = 0;
  while (i < lines.length && rowMean(lines[i], S) < s) i++;
  if (i === 0 || i === lines.length) return across1D(lines[Math.min(i, lines.length - 1)], U, H, u);
  const s0 = rowMean(lines[i - 1], S), s1 = rowMean(lines[i], S), y0 = across1D(lines[i - 1], U, H, u), y1 = across1D(lines[i], U, H, u);
  if (y0 === null || y1 === null) return y0 ?? y1;
  return s1 - s0 > 1e-12 ? y0 + (y1 - y0) * (s - s0) / (s1 - s0) : Math.max(y0, y1);
}

/** The highest of the hits' values; +∞ without hits (a hit with no neighbours one way is never eased). */
export function highest(hits: readonly number[], values: Float64Array): number {
  let top = hits.length ? -Infinity : Infinity;
  for (const j of hits) top = Math.max(top, values[j]);
  return top;
}
export const rowMean = (row: readonly number[], values: Float64Array) => row.reduce((sum, k) => sum + values[k], 0) / row.length;
/** A row's value at `u` across the hand (its hits in order across, as the layout keeps them): between its hits (linear), the nearest hit's beyond them; null without hits. */
export function across1D(order: readonly number[], U: Float64Array, Y: Float64Array, u: number): number | null {
  if (!order.length) return null;
  if (u <= U[order[0]]) return Y[order[0]];
  for (let i = 1; i < order.length; i++) {
    const lo = order[i - 1], hi = order[i];
    if (u <= U[hi]) { const span = U[hi] - U[lo]; return span > 1e-12 ? Y[lo] + (Y[hi] - Y[lo]) * (u - U[lo]) / span : Math.max(Y[lo], Y[hi]); }
  }
  return Y[order[order.length - 1]];
}

/** A hit where her body carries it now (anchor-local). */
export function placed(sample: Pick<SideSample, 'p' | 'pl' | 'w'>, relative: Matrix4 | null, scratch: Vector3): Vector3 {
  scratch.copy(sample.p);
  if (!relative || !sample.pl || !(sample.w > 0)) return scratch;
  const e = relative.elements, x = sample.pl.x, y = sample.pl.y, z = sample.pl.z, w = sample.w;
  const lx = e[0] * x + e[4] * y + e[8] * z + e[12], ly = e[1] * x + e[5] * y + e[9] * z + e[13], lz = e[2] * x + e[6] * y + e[10] * z + e[14];
  return scratch.set(scratch.x * (1 - w) + lx * w, scratch.y * (1 - w) + ly * w, scratch.z * (1 - w) + lz * w);
}

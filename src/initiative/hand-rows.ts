/**
 * Where her waist is read under the hand (waist-measure.ts casts the rays): the rows along the hand's line (wrist, palm, knuckles,
 * three points down the fingers, each across the hand's width and at each finger's own place) and the thumb's grid. Split out of
 * side-surface.ts (round 4); the thumb's grid is new there.
 */
import type { HandLine } from './waist-measure';
import type { HandShapeFinger } from './hand-rig';
import { SIDE_SURFACE } from './side-surface-config';

/**
 * How far the fingertip side of a finger of length `length` comes toward her at a share `at` (0 knuckle … 1 tip) under a resting
 * shape's curls (degrees per joint, the three segments equally long).
 */
export function fingerDrop(curls: readonly number[], length: number, at: number): number {
  let drop = 0, angle = 0, left = Math.max(0, Math.min(1, at)) * length;
  const segment = length / 3;
  for (let j = 0; j < 3 && left > 0; j++) {
    angle += (curls[j] ?? 0) * Math.PI / 180;
    const go = Math.min(segment, left);
    drop += go * Math.sin(angle); left -= go;
  }
  return drop;
}

/**
 * The rows the hand's line is measured on (waist-measure.ts), anchor-local units: `palm` the palm's length, `finger` the middle
 * finger's (knuckle → tip), `curls` the resting shape's middle finger (degrees per joint). `places`: each finger's place across the
 * hand: the finger rows also read her there, on both sides (AKIMBO2 §7: a little finger 0.37 out read her surface at the rays' 0.29).
 * `thumb`: the thumb's points (digit-shape.ts; read on both sides of the hand, as left and right mirror it), a row each after the
 * hand's eight, in the order given.
 */
export function handRows(along: readonly [number, number], palm: number, finger: number, curls: readonly number[],
  extra: { places?: readonly number[]; thumb?: readonly { s: number; u: number }[] } = {}): HandLine {
  const thumb = extra.thumb ?? [];
  const c = SIDE_SURFACE.clear, wide = SIDE_SURFACE.across.palm * palm, narrow = SIDE_SURFACE.across.finger * palm, spread = SIDE_SURFACE.across.thumb * palm;
  // body-contact.ts gives the places of both hands: a mirror pair whose two rest positions differ only by floating-point
  // noise (Gene, One) would otherwise be two rays at the same place, and its near-twin keeps a lone hit there from ever
  // being eased (its across neighbour is just as high). One place per 0.001 palm.
  const places: number[] = [];
  for (const u of (extra.places ?? []).map(Math.abs).sort((x, y) => x - y)) {
    if (u > 0.05 * palm && (!places.length || u - places[places.length - 1] > 1e-3 * palm)) places.push(u);
  }
  const fingerAcross = [...new Set([-narrow, 0, narrow, ...places.flatMap(u => [-u, u])])].sort((x, y) => x - y);
  const rows: HandLine['rows'][number][] = [
    { s: -0.5 * palm, clear: c.wrist * palm, part: 'wrist', across: [-wide, 0, wide] },
    ...[-0.25, 0, 0.25].map(s => ({ s: s * palm, clear: c.palm * palm, part: 'palm' as const, across: [-wide, 0, wide] })),
    { s: 0.5 * palm, clear: c.knuckle * palm, part: 'knuckle', across: [-narrow, 0, narrow] },
    ...[1, 2, 3].map(k => ({ s: 0.5 * palm + finger * k / 3, clear: c.finger[k - 1] * palm + fingerDrop(curls, finger, k / 3), part: 'finger' as const,
      across: fingerAcross })),
    ...thumbRows(thumb, palm, spread).map(row => ({ ...row, clear: c.thumb[0] * palm, part: 'thumb' as const })),
  ];
  return { along, rows };
}

/**
 * The thumb's rows (round 4): a grid along the hand over its points and past them, each row across at every point's place (± the
 * spread, both sides). The hand leans out over her side (b) and the thumb dips toward her (n), so a point is read where it lies over her
 * side, s·lb − n·b·ln along, not where the hand's line puts it: One's opened thumb tip sat 0.34 palm lengths along from its own row
 * and read her surface there. The grid reaches THUMB_GRID.before palm lengths before the first point and .after past the last.
 */
export const THUMB_GRID = Object.freeze({ before: 0.25, after: 0.5, step: 0.2 });
function thumbRows(points: readonly { s: number; u: number }[], palm: number, spread: number): { s: number; across: number[] }[] {
  if (!points.length) return [];
  const across = [...new Set(points.flatMap(point => { const u = Math.abs(point.u); return [-u - spread, -u, -u + spread, u - spread, u, u + spread]; }))]
    .sort((x, y) => x - y);
  const lo = Math.min(...points.map(p => p.s)) - THUMB_GRID.before * palm, hi = Math.max(...points.map(p => p.s)) + THUMB_GRID.after * palm;
  const count = Math.max(1, Math.ceil((hi - lo) / (THUMB_GRID.step * palm))) + 1;
  return Array.from({ length: count }, (_, k) => ({ s: lo + (hi - lo) * k / (count - 1), across }));
}

/** The middle finger's resting curls of a shape (degrees per joint). */
export const middleCurls = (shape: Readonly<Record<HandShapeFinger, readonly (readonly [number, number])[]>>): number[] => shape.middle.map(row => row[0]);

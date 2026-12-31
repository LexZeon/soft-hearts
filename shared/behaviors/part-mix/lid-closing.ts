/**
 * I-281 step 1 (docs/claude/2026-12-05-one-close-eyes.md, "模型都能用"): where a model's own blink shuts the eye, read off its face, so the
 * engine can make a blink of 1 mean exactly shut on every model instead of a number tuned on some of them (the 0.95 her closed eyes were
 * written with). Pure: the face's numbers in, a weight out. Step 2 (./lid-reshape.ts) reshapes the lids from the same eye openings.
 *
 * Read like this. The lids' margins are the rim of the hole the face leaves for the eye: boundary edges (edges of one triangle only,
 * vertices welded by position first, since a UV seam is not a hole), inside one material group at a time, joined into loops. An eye's
 * opening is one loop: the part the blink lowers (by over a fifth of the face's largest drop) is the upper lid's margin, the rest of the
 * loop, below it, the lower lid's margin and the corners. A loop counts when both parts reach across most of the eye (a lash card, a crease
 * or a liner strip has a loop of its own, narrow or with no lower part, and would read a shut eye far too early: Seed-san's 0.215,
 * DeepSeek C-470). Each upper-margin vertex in the middle of the eye gives two weights: the old one, straight down (the gap over the
 * closing speed), and where it lands: the blink may also carry it sideways (`blinkDx`), so the lower margin is read at the upper vertex's
 * own x + w * dx, and it moves too (each lower vertex at x + w * dx, y + w * dy); bisected, w = 0 open to w = 1 shut. A face that does not
 * give blinkDx reads both the same. (Until 12-06 the eye was cut into twelve bins across x, one pair each: a VRoid lid has thirteen upper
 * vertices, so bins came up empty and one of the two eyes was left unread, Twist and AvatarSample_B.) The vertices that agree (within
 * `agree` of their median) give the eye's point: the LAST of them to shut, so the whole middle of the lid is shut at the point; the face
 * takes the largest over its eyes and groups (every layer shut). A vertex that does not meet the lower margin by the end of the blink is
 * left out (it never shuts); erring late errs toward how the model looked before.
 *
 * Which weight is used. The straight-down one decides first: a model it already puts at about 1 is left as its author made it, whether or
 * not its lid slides (Mumi reads 0.984 that way, 0.932 where her lid lands, and is still left). In the band the caller does act on (under
 * `leaveAbove`, at or over `floor`) where the lid lands is the truer measure and is used. One as her author exported her reads 0.756
 * straight down, 0.720 where her lid lands; the scaled blink then meets the lower margin instead of sinking past it.
 *
 * Not read (null, the caller leaves the model as it is): no opening found, too few vertices agree, a point under `floor` (no lid shuts that
 * early; a misread), or at `leaveAbove` or over (the model already shuts at about 1, or never does).
 * Numbers (12-06, .local/i281-step2/): One as her author exported her, bundled again since I-281 step 3, 0.756 straight down, 0.720
 * where her lid lands (her middle lid pairs read by hand by height alone: 0.745); AvatarSample_B (a VRoid sample) 0.85; I-280's
 * hand-fixed One (no longer bundled) 0.92; Mumi 0.984 straight down (left as she is; 0.932 where her lid lands); Twist 1.00 and Gene 1.00
 * (left as they are).
 */

export interface LidClosingFace {
  /** Vertices (all blocks side by side). */
  readonly count: number;
  x(vertex: number): number;
  y(vertex: number): number;
  z(vertex: number): number;
  /** The blink's vertical offset at full weight, in the face's own up (negative: lowered). */
  blinkDy(vertex: number): number;
  /** The blink's sideways offset at full weight (absent: none). The read follows the upper margin to where it lands, so a lid that
   *  slides sideways as it closes is read where it meets the lower margin, not straight below its open place. */
  blinkDx?(vertex: number): number;
  /** Triangles, three vertex numbers each. */
  readonly index: ArrayLike<number>;
  /** Material groups over `index` (start and count in index entries); absent or empty: one group. */
  readonly groups?: readonly { readonly start: number; readonly count: number }[];
}

export interface LidClosing {
  /** The weight at which the blink shuts the eye, when it was read and is worth acting on; else null. */
  readonly point: number | null;
  /** What was read (each eye of the group that decided, before the floor and leaveAbove tests); empty when nothing was. */
  readonly eyes: readonly number[];
  /** Why the point is null, or 'read'. */
  readonly why: 'read' | 'no-blink' | 'no-rim' | 'unsure' | 'too-early' | 'shuts-at-one';
}

/** One eye's hole in one material group: its rim loop split into the margin the blink lowers and the rest. */
export interface EyeOpening {
  /** Index into the groups read (0 when the face has none). */
  readonly group: number;
  /** The upper lid's margin (lowered rim vertices), sorted by x; welded duplicates are listed once. */
  readonly upper: readonly number[];
  /** The rest of the loop (the lower lid's margin and the corners), sorted by x. */
  readonly lower: readonly number[];
  /** The upper margin's reach across x. */
  readonly x0: number;
  readonly x1: number;
  /** Where its middle shuts, or null when too few of its vertices agree. */
  readonly point: number | null;
  /** The same, followed to where the upper margin lands sideways (the straight-down point where the face gives no `blinkDx`, or where a
   *  vertex never meets by a full blink); null with too few agreeing. Only used when `point` is already in the band the caller acts on. */
  readonly landing: number | null;
}

export const LID_CLOSING = {
  /** Only the upper margin's middle is read (the corners pinch, they are not where the lids meet). */
  middleFrom: 0.2, middleTo: 0.8,
  /** A vertex agrees when within this of the vertices' median (wide enough that a lid closing a little unevenly counts whole, e.g. Gene's
   *  middle 0.84 .. 1.03; a misread pair, like One's 2.31 beside 0.67 .. 0.74, does not); an eye needs this many agreeing, and this share. */
  agree: 0.2, minAgreeing: 3, agreeShare: 0.6,
  /** Points under this are misreads; at or over `leaveAbove` the model is left as it is. */
  floor: 0.5, leaveAbove: 0.98,
  /** Upper lid: lowered by over this share of the face's largest drop. */
  lidShare: 0.2,
  /** An opening's upper margin reaches across at least this share of its eye (every lowered rim vertex of its side), and its lower part
   *  across this share of its upper margin. */
  loopShare: 0.5,
  /** An opening's middle is at least this share of its width tall. A real eye is far taller; a lash card, a crease or a liner strip (a thin
   *  band lowered at its top and held at its bottom) is flat, and read as an eye it would reshape the layer instead of laying it on the lid. */
  openAspect: 0.1,
} as const;

/** The weight at which this face's blink shuts the eye (see the file comment). */
export function lidClosingPoint(face: LidClosingFace, knobs: typeof LID_CLOSING = LID_CLOSING): LidClosing {
  return readLids(face, knobs).closing;
}

/** The face's eye openings and the point they give (lidClosingPoint), read once for both steps. */
export function readLids(face: LidClosingFace, knobs: typeof LID_CLOSING = LID_CLOSING): { closing: LidClosing; openings: EyeOpening[] } {
  const index = face.index, groups = face.groups?.length ? face.groups : [{ start: 0, count: index.length }];
  // The face's largest drop: what "lowered" is measured against, in every group (an iris that drifts a millimetre is not a lid).
  let down = 0;
  for (const group of groups) for (let i = Math.max(0, group.start); i < Math.min(index.length, group.start + group.count); i++) {
    const dy = face.blinkDy(index[i]); if (Number.isFinite(dy) && dy < down) down = dy;
  }
  if (!(down < 0)) return { closing: { point: null, eyes: [], why: 'no-blink' }, openings: [] };
  const openings: EyeOpening[] = [];
  let sawRim = false;
  groups.forEach((group, g) => {
    const read = groupOpenings(face, g, Math.max(0, group.start), Math.min(index.length, group.start + group.count), down, knobs);
    if (read.rim) sawRim = true;
    openings.push(...read.openings);
  });
  let best: number[] | null = null, bestPoint = -Infinity, bestGroup = -1;
  for (let g = 0; g < groups.length; g++) {
    const eyes = openings.filter(o => o.group === g && o.point !== null).map(o => o.point!);
    if (eyes.length && Math.max(...eyes) > bestPoint) { bestPoint = Math.max(...eyes); best = eyes; bestGroup = g; }
  }
  if (!best) return { closing: { point: null, eyes: [], why: !sawRim ? 'no-rim' : 'unsure' }, openings };
  if (bestPoint < knobs.floor) return { closing: { point: null, eyes: best, why: 'too-early' }, openings };
  // A model the straight-down read already shuts at about 1 is left as its author made it: whether its lid slides sideways is not a reason
  // to start scaling it. In the band the caller does act on, where the lid lands is the truer measure of where the lids meet.
  if (bestPoint >= knobs.leaveAbove) return { closing: { point: null, eyes: best, why: 'shuts-at-one' }, openings };
  const landings = openings.filter(o => o.group === bestGroup && o.point !== null).map(o => o.landing ?? o.point!);
  const landing = landings.length ? Math.max(...landings) : bestPoint;
  const point = landing >= knobs.floor && landing <= knobs.leaveAbove ? landing : bestPoint;
  return { closing: { point, eyes: best, why: 'read' }, openings };
}

function groupOpenings(face: LidClosingFace, group: number, from: number, to: number, down: number, knobs: typeof LID_CLOSING): { rim: boolean; openings: EyeOpening[] } {
  const index = face.index, used: number[] = [], seen = new Set<number>();
  for (let i = from; i < to; i++) { const v = index[i]; if (!seen.has(v)) { seen.add(v); used.push(v); } }
  const lowered = (v: number) => face.blinkDy(v) < knobs.lidShare * down;
  if (!used.some(lowered)) return { rim: false, openings: [] };
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const v of used) {
    const x = face.x(v), y = face.y(v), z = face.z(v);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  // Weld by position: glTF and PMX split vertices at UV seams and normals; a seam is not a hole.
  const size = Math.hypot(x1 - x0, y1 - y0, z1 - z0), q = size > 0 ? size * 1e-6 : 1e-9, weld = new Map<string, number>(), rep = new Map<number, number>();
  for (const v of used) {
    const key = `${Math.round(face.x(v) / q)},${Math.round(face.y(v) / q)},${Math.round(face.z(v) / q)}`;
    const first = weld.get(key); if (first === undefined) weld.set(key, v);
    rep.set(v, first ?? v);
  }
  const edges = new Map<number, number>(), V = face.count; // an edge's key: low * V + high (exact below 2^53)
  for (let t = from; t + 2 < to; t += 3) {
    const a = rep.get(index[t])!, b = rep.get(index[t + 1])!, c = rep.get(index[t + 2])!;
    for (const [p, r] of [[a, b], [b, c], [c, a]] as const) { if (p === r) continue; const key = p < r ? p * V + r : r * V + p; edges.set(key, (edges.get(key) ?? 0) + 1); }
  }
  // The rim (edges of one triangle) and its loops.
  const along = new Map<number, number[]>(), join = (p: number, r: number) => { const list = along.get(p); if (list) list.push(r); else along.set(p, [r]); };
  for (const [key, n] of edges) if (n === 1) { const p = Math.floor(key / V), r = key - p * V; join(p, r); join(r, p); }
  if (!along.size) return { rim: false, openings: [] };
  const loops: number[][] = [], inLoop = new Set<number>();
  for (const start of along.keys()) {
    if (inLoop.has(start)) continue;
    const loop: number[] = [], stack = [start]; inLoop.add(start);
    while (stack.length) { const v = stack.pop()!; loop.push(v); for (const w of along.get(v)!) if (!inLoop.has(w)) { inLoop.add(w); stack.push(w); } }
    loops.push(loop);
  }
  // Each side's eye: the lowered rim split at its widest gap across x (what an opening must reach across most of).
  const eyes = splitEyes([...along.keys()].filter(lowered), face);
  const openings: EyeOpening[] = [];
  for (const loop of loops) {
    const upper = loop.filter(lowered).sort((a, b) => face.x(a) - face.x(b)), lower = loop.filter(v => !lowered(v)).sort((a, b) => face.x(a) - face.x(b));
    if (upper.length < 2 || lower.length < 2) continue;
    const ux0 = face.x(upper[0]), ux1 = face.x(upper[upper.length - 1]), lx0 = face.x(lower[0]), lx1 = face.x(lower[lower.length - 1]);
    const eye = eyes.find(e => e.x0 <= ux0 && ux1 <= e.x1);
    if (!eye || ux1 - ux0 < knobs.loopShare * (eye.x1 - eye.x0) || lx1 - lx0 < knobs.loopShare * (ux1 - ux0)) continue;
    if (mean(lower, face.y) >= mean(upper, face.y)) continue; // its "lower" part is not below: the top of a lid cut loose, not a hole
    const gap = middleGap(upper, lower, face, knobs);
    if (gap === null || gap < knobs.openAspect * (ux1 - ux0)) continue; // a thin band (a lash card, a crease, a liner): not an eye
    const read = readOpening(upper, lower, face, knobs);
    openings.push({ group, upper, lower, x0: ux0, x1: ux1, point: read.point, landing: read.landing });
  }
  return { rim: true, openings };
}

const mean = (list: readonly number[], of: (v: number) => number) => list.reduce((s, v) => s + of(v), 0) / list.length;

/** The lowered rim split into eyes at its widest gap across x (one eye when no gap is wide). */
function splitEyes(upper: number[], face: LidClosingFace): { x0: number; x1: number }[] {
  if (!upper.length) return [];
  const xs = upper.map(v => face.x(v)).sort((a, b) => a - b), span = xs[xs.length - 1] - xs[0];
  let gap = 0, at = -1;
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > gap) { gap = xs[i] - xs[i - 1]; at = i; }
  return gap > span * 0.2 && at > 0 ? [{ x0: xs[0], x1: xs[at - 1] }, { x0: xs[at], x1: xs[xs.length - 1] }] : [{ x0: xs[0], x1: xs[xs.length - 1] }];
}

/** A margin (sorted by x) at x: its y and blink drop, linear between the two vertices around x; null outside its reach. */
export function marginAt(margin: readonly number[], face: Pick<LidClosingFace, 'x' | 'y' | 'blinkDy'>, x: number): { y: number; dy: number } | null {
  if (!margin.length || x < face.x(margin[0]) || x > face.x(margin[margin.length - 1])) return null;
  let i = 1; while (i < margin.length && face.x(margin[i]) < x) i++;
  if (i >= margin.length) i = margin.length - 1;
  const a = margin[i - 1], b = margin[i], xa = face.x(a), xb = face.x(b), t = xb > xa ? (x - xa) / (xb - xa) : 0;
  return { y: face.y(a) + t * (face.y(b) - face.y(a)), dy: face.blinkDy(a) + t * (face.blinkDy(b) - face.blinkDy(a)) };
}

/** A margin at x with every vertex moved by weight w (the blink's own sideways and down offsets): its y, interpolated along the moved
 *  margin by the moved vertices' x; null outside their reach. */
function marginAtWeight(margin: readonly number[], face: Pick<LidClosingFace, 'x' | 'y' | 'blinkDy' | 'blinkDx'>, x: number, w: number): number | null {
  if (!margin.length) return null;
  const moved = margin.map(v => ({ x: face.x(v) + w * (face.blinkDx?.(v) ?? 0), y: face.y(v) + w * face.blinkDy(v) })).sort((a, b) => a.x - b.x);
  if (x < moved[0].x || x > moved[moved.length - 1].x) return null;
  let i = 1; while (i < moved.length - 1 && moved[i].x < x) i++;
  const a = moved[i - 1], b = moved[i], t = b.x > a.x ? (x - a.x) / (b.x - a.x) : 0;
  return a.y + t * (b.y - a.y);
}

/** The weight at which an upper-margin vertex meets the lower margin where it lands (see the file comment): bisected from 0 (open) to 1
 *  (shut); null when it starts shut, is still open at a full blink, or its landing place leaves the lower margin. */
function meetsAt(vertex: number, lower: readonly number[], face: LidClosingFace): number | null {
  const dx = face.blinkDx?.(vertex) ?? 0, dy = face.blinkDy(vertex);
  const gapAt = (w: number) => {
    const y = marginAtWeight(lower, face, face.x(vertex) + w * dx, w);
    return y === null ? null : face.y(vertex) + w * dy - y;
  };
  const open = gapAt(0), shut = gapAt(1);
  if (!(open !== null && open > 0) || shut === null || shut > 0) return null;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2, gap = gapAt(mid); if (gap !== null && gap > 0) lo = mid; else hi = mid; }
  return hi;
}

/** The middle gap between an opening's margins (the median over its middle upper vertices), or null when none is open. */
function middleGap(upper: readonly number[], lower: readonly number[], face: LidClosingFace, knobs: typeof LID_CLOSING): number | null {
  const x0 = face.x(upper[0]), span = face.x(upper[upper.length - 1]) - x0;
  if (!(span > 0)) return null;
  const gaps: number[] = [];
  for (const u of upper) {
    const at = (face.x(u) - x0) / span;
    if (at < knobs.middleFrom || at > knobs.middleTo) continue;
    const l = marginAt(lower, face, face.x(u));
    if (!l) continue;
    const gap = face.y(u) - l.y;
    if (gap > 0) gaps.push(gap);
  }
  if (!gaps.length) return null;
  return [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
}

/** The last of the weights that agree with their median (within `agree`), or null with too few; `tried` is how many were considered. */
function agreeingLast(ws: readonly number[], tried: number, knobs: typeof LID_CLOSING): number | null {
  if (!ws.length) return null;
  const sorted = [...ws].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
  const agreeing = sorted.filter(w => Math.abs(w - median) <= knobs.agree);
  if (agreeing.length < Math.max(knobs.minAgreeing, Math.ceil(knobs.agreeShare * tried))) return null;
  return agreeing[agreeing.length - 1];
}

/** An opening's point read straight down (the old measure) and where the lid lands (see the file comment); both over the middle upper
 *  vertices, each filtered by agreement. */
function readOpening(upper: readonly number[], lower: readonly number[], face: LidClosingFace, knobs: typeof LID_CLOSING): { point: number | null; landing: number | null } {
  const x0 = face.x(upper[0]), span = face.x(upper[upper.length - 1]) - x0;
  if (!(span > 0)) return { point: null, landing: null };
  const vertical: number[] = [], landing: number[] = [];
  let tried = 0;
  for (const u of upper) {
    const at = (face.x(u) - x0) / span;
    if (at < knobs.middleFrom || at > knobs.middleTo) continue;
    const l = marginAt(lower, face, face.x(u)), gap = l ? face.y(u) - l.y : 0;
    const straight = l && gap > 0 && l.dy > face.blinkDy(u) ? gap / (l.dy - face.blinkDy(u)) : null;
    const landed = gap > 0 ? meetsAt(u, lower, face) : null;
    if (straight === null && landed === null) continue;
    tried++;
    if (straight !== null) vertical.push(straight);
    landing.push(landed ?? straight!);
  }
  return { point: agreeingLast(vertical, tried, knobs), landing: agreeingLast(landing, tried, knobs) };
}

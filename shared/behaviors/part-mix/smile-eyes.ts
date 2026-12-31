/**
 * Which part of a smile shape is her eyes (docs/claude/2026-12-21-eyes-shut-while-talking.md, 用户自己的模型): a held smile gives her eyes back while
 * the rest of the smile stays (held-lids.ts), and on a model that is not VRoid's or MMD's usual kind the shape alone does not say which part that is:
 *  - one "happy" for the whole face (many VRMs have nothing else): lids, mouth, cheeks and brows in one shape. `smileEyePart` says per vertex how
 *    much of it is the eyes', so the loader can take it apart once (src/unbound/model/smile-split.ts). A shape found by an eye's name can be such a
 *    smile too: `smilesWithMouth` tells, by the mouth her vowels move;
 *  - "^ ^" eyes of their own, brought over the eyes (or swapped in) without moving a vertex the blink moves: `lidShapeShare` (lids-head.ts) reads
 *    0, as if nothing were shut. `laidOverEyes` tells it from a shape that only lifts the lower lid (that one never shut her eyes).
 * Read off the geometry, never off a name; each once per model. Pure: numbers in, numbers out.
 */

/** Rest positions and the blink's and the smile's offsets, per vertex (axis 0 x, 1 y up, 2 z), in one space. */
export interface SmileFace {
  readonly count: number;
  rest(vertex: number, axis: 0 | 1 | 2): number;
  blink(vertex: number, axis: 0 | 1 | 2): number;
  smile(vertex: number, axis: 0 | 1 | 2): number;
}

/** The standard face's morph that takes the eye part of a whole-face smile back (0..1); only on a model whose smile was taken apart. */
export const LIDS_BACK = 'heldLidsBack';
/** Under this share of a shut eye (lids-head.ts) a smile shape does not shut the lids themselves: whether it lies over them is asked. */
export const NO_LIDS = 0.1;

/** Shares of the blink's largest move: from STRONG on a vertex marks where the eye is, from LID on it is lid, under STILL the blink leaves it alone. */
const STRONG = 0.5, LID = 0.2, STILL = 0.05;
/** Shares of an eye's width: how far a piece comes from (forward, sideways) to have arrived rather than slid, how far round the eye it may reach, the soft edge of the eye's own skin. */
const FORWARD = 0.1, SIDEWAYS = 0.25, NEAR = 0.1, ROUND = 0.35, EDGE = 0.1;
/** Arrived pieces cover at least this much of an eye's width to stand for it. */
const COVERS = 0.5;
/** A part of the smile that moves less than this (of an eye's width) is not worth keeping apart. */
const COUNTS = 0.05;

/** Share of a vowel's largest move: from here on a vertex is her mouth. */
const MOUTH = 0.5;

/** `lid`: how high the shut lid lies (the open one stands up to `y1`). */
interface Box { x0: number; x1: number; y0: number; y1: number; readonly width: number; readonly lid: number }
const length = (at: (axis: 0 | 1 | 2) => number) => { const d = Math.hypot(at(0), at(1), at(2)); return Number.isFinite(d) ? d : 0; };
const smooth = (u: number) => { const t = Math.min(1, Math.max(0, u)); return t * t * (3 - 2 * t); };
const outside = (b: Box, x: number, y: number) => Math.hypot(Math.max(0, b.x0 - x, x - b.x1), Math.max(0, b.y0 - y, y - b.y1));

/** Where her eyes are: a box per side round what the blink moves most, from open to shut. Empty when the blink moves nothing. */
function eyesOf(face: SmileFace): { boxes: Box[]; most: number } {
  let most = 0, left = Infinity, right = -Infinity;
  for (let v = 0; v < face.count; v++) most = Math.max(most, length(a => face.blink(v, a)));
  if (!(most > 0)) return { boxes: [], most: 0 };
  const strong: number[] = [];
  for (let v = 0; v < face.count; v++) if (length(a => face.blink(v, a)) >= STRONG * most) { strong.push(v); const x = face.rest(v, 0) + face.blink(v, 0); left = Math.min(left, x); right = Math.max(right, x); }
  const middle = (left + right) / 2, boxes: Box[] = [];
  for (const side of [-1, 1]) {
    const own = strong.filter(v => (face.rest(v, 0) + face.blink(v, 0) < middle ? -1 : 1) === side), b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    const take = (x: number, y: number) => { b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); };
    for (const v of own) take(face.rest(v, 0) + face.blink(v, 0), face.rest(v, 1) + face.blink(v, 1));
    const width = b.x1 - b.x0;
    if (!(width > 0)) continue;
    const lid = b.y1;
    // The open lid's place too, unless the blink itself brings another piece in from elsewhere.
    if (most <= 1.5 * width) for (const v of own) take(face.rest(v, 0), face.rest(v, 1));
    const short = Math.max(0, 0.5 * width - (b.y1 - b.y0)) / 2;
    boxes.push({ ...b, y0: b.y0 - short, y1: b.y1 + short, width, lid });
  }
  return { boxes, most };
}

/** The smile brings this vertex to an eye (within `round` of its width) from behind, from the side or from elsewhere; the blink leaves it alone. */
function arrives(face: SmileFace, v: number, box: Box, most: number, round: number): boolean {
  const dx = face.smile(v, 0), dy = face.smile(v, 1), dz = face.smile(v, 2);
  if (dx === 0 && dy === 0 && dz === 0) return false;
  const x = face.rest(v, 0), y = face.rest(v, 1), reach = round * box.width;
  if (outside(box, x + dx, y + dy) > reach || length(a => face.blink(v, a)) >= STILL * most) return false;
  return Math.abs(dz) >= FORWARD * box.width || Math.abs(dx) >= SIDEWAYS * box.width || outside(box, x, y) > ROUND * box.width;
}

/** The smile's eyes are pieces of their own laid over (or swapped in for) hers. */
export function laidOverEyes(face: SmileFace): boolean {
  const { boxes, most } = eyesOf(face);
  return boxes.some(box => {
    let from = Infinity, to = -Infinity;
    for (let v = 0; v < face.count; v++) if (arrives(face, v, box, most, NEAR)) { const x = face.rest(v, 0) + face.smile(v, 0); from = Math.min(from, x); to = Math.max(to, x); }
    return Math.min(to, box.x1) - Math.max(from, box.x0) >= COVERS * box.width;
  });
}

/**
 * The smile moves her mouth as well (where any of `vowels` moves it and the blink does not): it is a smile for more than her eyes, whatever it is
 * called. A model without vowels has no mouth to tell it by: no.
 */
export function smilesWithMouth(face: SmileFace, vowels: readonly ((vertex: number, axis: 0 | 1 | 2) => number)[]): boolean {
  const { boxes, most } = eyesOf(face), counts = COUNTS * Math.max(0, ...boxes.map(b => b.width));
  if (!boxes.length) return false;
  const mouths = vowels.map(of => { let largest = 0; for (let v = 0; v < face.count; v++) largest = Math.max(largest, length(a => of(v, a))); return { of, largest }; }).filter(mouth => mouth.largest > 0);
  for (let v = 0; v < face.count; v++)
    if (length(a => face.smile(v, a)) >= counts && length(a => face.blink(v, a)) < STILL * most && mouths.some(mouth => length(a => mouth.of(v, a)) >= MOUTH * mouth.largest)) return true;
  return false;
}

/**
 * How much of the smile is her eyes', per vertex (0..1). On skin the blink moves: the lids themselves, and the lower lid (whatever lies about the
 * shut lid's line) with a soft edge. A piece of the surface the blink leaves alone goes whole, by where most of it is: the iris in the eye and
 * "^ ^" eyes brought over it are the eyes', a brow is not (it can reach into the eye's box: a split one would bend). `pieceOf`: which piece
 * a vertex is of (any numbers). null when there is nothing to take apart: the smile moves only the eyes, or none of them.
 */
export function smileEyePart(face: SmileFace & { pieceOf(vertex: number): number }): Float32Array | null {
  const { boxes, most } = eyesOf(face);
  if (!boxes.length) return null;
  const part = new Float32Array(face.count), counts = COUNTS * Math.max(...boxes.map(b => b.width)), still = (v: number) => length(a => face.blink(v, a)) < STILL * most;
  const pieces = new Map<number, { lids: boolean; all: number; eye: number }>();
  for (let v = 0; v < face.count; v++) {
    const id = face.pieceOf(v), piece = pieces.get(id) ?? { lids: false, all: 0, eye: 0 }, x = face.rest(v, 0), y = face.rest(v, 1);
    pieces.set(id, piece); piece.all++;
    if (!still(v)) piece.lids = true; else if (boxes.some(box => outside(box, x, y) === 0 || arrives(face, v, box, most, ROUND))) piece.eye++;
  }
  let eyes = false, rest = false;
  for (let v = 0; v < face.count; v++) {
    const moved = length(a => face.smile(v, a)), piece = pieces.get(face.pieceOf(v))!;
    if (!(moved > 0)) continue;
    if (!piece.lids) part[v] = piece.eye >= piece.all / 2 ? 1 : 0;
    else {
      let share = smooth((length(a => face.blink(v, a)) / most - STILL) / (LID - STILL));
      for (const box of boxes) share = Math.max(share, 1 - smooth(outside({ ...box, y1: box.lid }, face.rest(v, 0), face.rest(v, 1)) / (EDGE * box.width)));
      part[v] = share;
    }
    if (moved >= counts) { if (part[v] >= 0.5) eyes = true; else rest = true; }
  }
  return eyes && rest ? part : null;
}

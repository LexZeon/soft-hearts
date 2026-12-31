/**
 * Over the full screen the help card is a window above everything (I-117, electron/unbound/help-card-surface.ts). Her reply bubble keeps out
 * from under it (docs/claude/2026-12-26-help-card-layout.md): the card stays where it is, the bubble moves. A bubble the card does not reach
 * stands where placeBubble puts it. The card beside her (a setting card, 「带我去」) is kept clear of the same way; where no spot is clear
 * of both, the help card alone is (`other` is the one given up). The box you type in is kept clear of too (T-1991, shared/unbound/card-room.ts
 * has the order): where there is no room for all, `other` is given up first, then `box`.
 */
import { placeBubble, rectHitsHead, type BoxSize, type HeadSpot } from './typing';
import type { Rect } from './world';

const EDGE = 8, GAP = 10;
/** The least a bubble can be squeezed to and still show a line of her words. */
const LEAST = { width: 96, height: 40 };

/** `room`: nowhere is there space for the bubble as it is; it takes at most this much, from (x, y). */
export interface BubbleSpot { x: number; y: number; room?: BoxSize }

const clamp = (value: number, lo: number, hi: number) => Math.min(Math.max(value, lo), Math.max(lo, hi));
const meets = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function placeBubbleClear(head: HeadSpot, size: BoxSize, window: BoxSize, card: Rect | null, other: Rect | null = null, box: Rect | null = null): BubbleSpot {
  const { x, y } = placeBubble(head, size, window), { width, height } = size;
  const cards = [card, box, other].filter((item): item is Rect => !!item);
  const covered = (spot: BubbleSpot) => cards.some(item => meets({ ...spot, width, height }, item));
  if (!covered({ x, y })) return { x, y };
  const right = window.width - EDGE, bottom = window.height - EDGE;
  const across = clamp(head.x - width / 2, EDGE, right - width), level = clamp(head.y - height / 2, EDGE, bottom - height);
  const fits = (spot: BubbleSpot) => spot.x >= EDGE - 0.5 && spot.y >= EDGE - 0.5 && spot.x + width <= right + 0.5 && spot.y + height <= bottom + 0.5
    && !covered(spot);
  // Above her head, beside it, under her chin; then anywhere along the card's sides, over her if it must be.
  const spots: BubbleSpot[] = [
    { x: across, y: head.y - head.r - GAP - height }, { x: head.x + head.r + GAP, y: level }, { x: head.x - head.r - GAP - width, y: level },
    // The button beside her: the same side of her head, under it, before her body is covered.
    ...(other ? [head.x + head.r + GAP, head.x - head.r - GAP - width].map(side => ({ x: side, y: other.y + other.height + GAP })) : []),
    { x: across, y: head.y + head.r + GAP },
    ...cards.flatMap(item => [{ x: across, y: item.y + item.height + GAP }, { x: item.x + item.width + GAP, y: level }, { x: item.x - GAP - width, y: level }, { x: across, y: item.y - GAP - height }]),
  ].filter(fits);
  const clear = spots.find(spot => !rectHitsHead({ ...spot, width, height }, head)) ?? spots[0];
  if (clear) return clear;
  // T-1991: with the box up as well, the free room can be where no one card's side points: every side of each, crossed.
  if (box) {
    const xs = [across, EDGE, right - width, ...cards.flatMap(item => [item.x + item.width + GAP, item.x - GAP - width])];
    const ys = [level, EDGE, bottom - height, ...cards.flatMap(item => [item.y + item.height + GAP, item.y - GAP - height])];
    const far = (spot: BubbleSpot) => Number(rectHitsHead({ ...spot, width, height }, head)) * 1e6 + Math.hypot(spot.x + width / 2 - head.x, spot.y + height / 2 - head.y);
    const free = xs.flatMap(x => ys.map(y => ({ x, y }))).filter(fits).sort((a, b) => far(a) - far(b))[0];
    if (free) return free;
  }
  if (cards.length > 1) return other ? placeBubbleClear(head, size, window, card, null, box) : placeBubbleClear(head, size, window, card);
  const only = cards[0]!;
  const under = only.y + only.height, past = only.x + only.width;
  const strips: Rect[] = [
    { x: EDGE, y: under, width: right - EDGE, height: bottom - under }, { x: EDGE, y: EDGE, width: right - EDGE, height: only.y - EDGE },
    { x: past, y: EDGE, width: right - past, height: bottom - EDGE }, { x: EDGE, y: EDGE, width: only.x - EDGE, height: bottom - EDGE },
  ].filter(strip => strip.width >= LEAST.width && strip.height >= LEAST.height);
  const shows = (strip: Rect) => Math.min(strip.width, width) * Math.min(strip.height, height);
  const strip = strips.sort((a, b) => shows(b) - shows(a))[0];
  if (!strip) return { x, y }; // the card is all there is: it is read first
  const wide = Math.min(width, strip.width);
  // How tall it is once narrowed is not known here: beside the card it starts high enough to have the whole strip.
  const top = height <= strip.height && strip.width >= width ? clamp(head.y - height / 2, strip.y, strip.y + strip.height - height) : strip.y;
  return { x: clamp(head.x - wide / 2, strip.x, strip.x + strip.width - wide), y: top, room: { width: strip.width, height: strip.y + strip.height - top } };
}

/** How long a bubble takes to fade out (src/unbound/index.html's own 600 ms; the setting card beside her leaves the same way). */
export const BUBBLE_FADE_MS = 600;

/** The size a bubble is drawn at where it may take `room`. */
const drawnSize = (size: BoxSize, room?: BoxSize): BoxSize => ({ width: Math.min(size.width, room?.width ?? size.width), height: Math.min(size.height, room?.height ?? size.height) });

/** Where a bubble stands against her head: the side, and how far (dx, dy: the edge or the middle that stays put as it grows). */
export interface BubbleHold { side: 'right' | 'left' | 'above' | 'below' | 'over'; dx: number; dy: number;
  /** Where it was drawn last, its top left against her head (a window edge may have slid it along its side). */
  last: { x: number; y: number };
  /** The most it may take there (BubbleSpot.room): kept with the place, or it would be its full width again in the next frame. */
  room?: BoxSize;
  /** The sides this sentence left to make way for her face, and where her head was: it does not go back there for a graze (WORTH). */
  left?: readonly { side: BubbleHold['side']; x: number; y: number }[] }
function holdOf(spot: BubbleSpot, size: BoxSize, head: HeadSpot): BubbleHold {
  const { width, height } = drawnSize(size, spot.room), last = { x: spot.x - head.x, y: spot.y - head.y }, room = spot.room && { room: spot.room };
  const across = spot.x + width / 2 - head.x, level = spot.y + height / 2 - head.y;
  if (spot.x >= head.x + head.r - 1) return { side: 'right', dx: spot.x - head.x, dy: level, last, ...room };
  if (spot.x + width <= head.x - head.r + 1) return { side: 'left', dx: spot.x + width - head.x, dy: level, last, ...room };
  if (spot.y + height <= head.y - head.r + 1) return { side: 'above', dx: across, dy: spot.y + height - head.y, last, ...room };
  return { side: spot.y >= head.y + head.r - 1 ? 'below' : 'over', dx: across, dy: spot.y - head.y, last, ...room };
}

/** A bubble's place brought back inside the window: at the window's edge it slides, it does not give up its side for that. */
const inside = (spot: { x: number; y: number }, size: BoxSize, window: BoxSize) =>
  ({ x: clamp(spot.x, EDGE, window.width - EDGE - size.width), y: clamp(spot.y, EDGE, window.height - EDGE - size.height) });

/** Where its side puts a bubble of this size now. As she comes nearer her head grows: its edge pushes the bubble out, before it would lie on her face. */
function kept({ side, dx, dy }: BubbleHold, { width, height }: BoxSize, { x, y, r }: HeadSpot): { x: number; y: number } {
  const out = r + 1;
  if (side === 'right') return { x: x + Math.max(dx, out), y: y + dy - height / 2 };
  if (side === 'left') return { x: x + Math.min(dx, -out) - width, y: y + dy - height / 2 };
  return { x: x + dx - width / 2, y: side === 'above' ? y + Math.min(dy, -out) - height : y + (side === 'below' ? Math.max(dy, out) : dy) };
}

/**
 * What is wrong with a place, worst first: how much of the bubble (0 to 1) lies under the help card, the box you type in and the card beside her,
 * how much of it had to be squeezed away, and how deep it lies on her face (of her head's radius). The order in which placeBubbleClear gives them
 * up, so a place can be weighed against the one it would pick now.
 */
function wrongs(spot: BubbleSpot, size: BoxSize, head: HeadSpot, cards: readonly (Rect | null)[]): number[] {
  const drawn = drawnSize(size, spot.room), { width, height } = drawn, area = Math.max(1, width * height);
  const share = (card: Rect | null) => card ? Math.max(0, Math.min(spot.x + width, card.x + card.width) - Math.max(spot.x, card.x)) * Math.max(0, Math.min(spot.y + height, card.y + card.height) - Math.max(spot.y, card.y)) / area : 0;
  const away = Math.hypot(head.x - clamp(head.x, spot.x, spot.x + width), head.y - clamp(head.y, spot.y, spot.y + height));
  return [...cards.map(share), 1 - area / Math.max(1, size.width * size.height), Math.max(0, 1 - away / head.r)];
}
/**
 * How much less of a wrong is worth going elsewhere for, where both places have it: up close every place is on her face, or two cards leave none free.
 * A place clear of a card is always worth it, and one clear of her face; but not to go back to a side the sentence just left for her face (`back`: her
 * head is still about there, within SWAYS of its radius). She sways, and a finger's width of her hair is not worth crossing the screen for, there and back again.
 */
const WORTH = 0.1, SWAYS = 0.25;
function better(a: readonly number[], b: readonly number[], back = false): boolean {
  for (const [i, x] of a.entries()) {
    const y = b[i]!, face = i === a.length - 1;
    if ((x > 0) !== (y > 0) && !(face && back)) return y > 0;
    if (Math.abs(x - y) > WORTH) return x < y;
  }
  return false;
}

/**
 * T-2045 (docs/claude/2026-12-27-bubble-stays.md): the same sentence, frame after frame. It stays on the side of her head it was put on and
 * goes with her, sliding along the window's edge (T-2057). It is placed afresh only when something is wrong there (a card or the box in the
 * way, or it lies on her face) AND the new place is better: when her face fills the screen every place is on it, and one is as good as
 * another (docs/claude/2026-12-27-walk-c2749-fixes.md). `hold` null: a new sentence, placed as ever. `moved`: it went somewhere else in this frame.
 */
export function placeBubbleSteady(hold: BubbleHold | null, head: HeadSpot, size: BoxSize, window: BoxSize, card: Rect | null, other: Rect | null = null, box: Rect | null = null):
  { spot: BubbleSpot; hold: BubbleHold; moved: boolean } {
  const wrong = (spot: BubbleSpot) => wrongs(spot, size, head, [card, box, other]);
  const fresh = () => placeBubbleClear(head, size, window, card, other, box);
  if (!hold) { const spot = fresh(); return { spot, hold: holdOf(spot, size, head), moved: false }; }
  // Where its side puts it now; failing that (her words took the place of the dots, say), where it was drawn last against her head.
  const drawn = drawnSize(size, hold.room), put = (spot: { x: number; y: number }): BubbleSpot => ({ ...inside(spot, drawn, window), ...(hold.room && { room: hold.room }) });
  const side = put(kept(hold, drawn, head)), before = put({ x: head.x + hold.last.x, y: head.y + hold.last.y });
  const same = better(wrong(before), wrong(side)) ? before : side;
  const bad = wrong(same), next = bad.some(item => item > 0) ? fresh() : null;
  if (next) {
    const there = holdOf(next, size, head), left = (hold.left ?? []).filter(item => Math.hypot(head.x - item.x, head.y - item.y) < SWAYS * head.r), back = left.some(item => item.side === there.side);
    if (better(wrong(next), bad, back)) {
      const leaves = bad.at(-1)! > 0 ? [...left.filter(item => item.side !== hold.side), { side: hold.side, x: head.x, y: head.y }] : left;
      return { spot: next, hold: { ...there, ...(leaves.length && { left: leaves }) }, moved: Math.hypot(next.x - before.x, next.y - before.y) > 24 };
    }
  }
  // Held where it was drawn: from now on that is its side (or it would hop back the moment the old one came free).
  return { spot: same, hold: { ...(same === before ? holdOf(same, size, head) : hold), ...(hold.left && { left: hold.left }), last: { x: same.x - head.x, y: same.y - head.y } }, moved: false };
}

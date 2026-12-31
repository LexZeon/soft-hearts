/**
 * T-1991 (docs/claude/2026-12-27-card-room.md): the one rule for who stands where over the full screen. Her help card, the box you type
 * to her in and the card beside her are three windows of their own; her bubble is drawn on her page. In that order each one keeps out
 * from under the ones before it: the help card never moves for anybody, the box stands where you clicked, the card beside her gives way
 * to the box, the bubble (shared/unbound/bubble-clear.ts) takes what room is left.
 *
 * What already stands does not jump about: it moves only when something ahead of it opens on top of it, and stays where it went.
 * Rectangles here are what is DRAWN; a window is that plus its see-through margin (ROOM_MARGIN).
 */
import { rectHitsHead, type HeadSpot } from './typing';
import type { Rect } from './world';

export type CardHolder = 'help' | 'box' | 'beside';
const ORDER: readonly CardHolder[] = ['help', 'box', 'beside'];
/** Each window's own see-through edge (src/unbound/input.html, card.html; the help card's page). */
export const ROOM_MARGIN: Readonly<Record<CardHolder, number>> = Object.freeze({ help: 10, box: 8, beside: 8 });
const EDGE = 8, GAP = 6, HEAD_GAP = 14;
/** The narrowest the box is made to get out from under the help card on a very small screen (its senses panel stays readable). */
const BOX_NARROWEST = 260;

export const drawnPart = (window: Rect, margin: number): Rect =>
  ({ x: window.x + margin, y: window.y + margin, width: window.width - 2 * margin, height: window.height - 2 * margin });
export const rectsMeet = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const shared = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
const clamp = (value: number, lo: number, hi: number) => Math.min(Math.max(value, lo), Math.max(lo, hi));

/**
 * Where a window of `want`'s size stands: `want` itself while what it draws meets nothing in `taken` (most important first). Else the
 * first of `first` that is clear, else the clear spot nearest to `want`; off her head whenever a clear spot is. Where nothing is clear
 * the least important of `taken` is given up; where only the first one is left, the spot that covers it least.
 */
export function standClear(want: Rect, margin: number, area: Rect, head: HeadSpot | null, taken: readonly Rect[], first: readonly { x: number; y: number }[] = []): Rect {
  const { width, height } = want;
  const meets = (spot: Rect, among: readonly Rect[]) => { const drawn = drawnPart(spot, margin); return among.some(item => rectsMeet(drawn, item)); };
  if (!meets(want, taken)) return want;
  const at = (x: number, y: number): Rect => ({ x: clamp(x, area.x + EDGE, area.x + area.width - width - EDGE), y: clamp(y, area.y + EDGE, area.y + area.height - height - EDGE), width, height });
  const under = (item: Rect) => item.y + item.height + GAP - margin, over = (item: Rect) => item.y - GAP - height + margin;
  // Every place where it would just touch something: each side of each card, of her head, and of the screen, crossed.
  const xs = [want.x, area.x, area.x + area.width], ys = [want.y, area.y, area.y + area.height];
  if (head) {
    xs.push(head.x - width / 2, head.x + head.r + HEAD_GAP, head.x - head.r - HEAD_GAP - width);
    ys.push(head.y - height / 2, head.y + head.r + HEAD_GAP, head.y - head.r - HEAD_GAP - height);
  }
  for (const item of taken) {
    xs.push(item.x + item.width + GAP - margin, item.x - GAP - width + margin);
    ys.push(item.y + item.height + GAP - margin, item.y - GAP - height + margin);
  }
  const spots = xs.flatMap(x => ys.map(y => at(x, y)));
  const offHead = (spot: Rect) => !head || !rectHitsHead(drawnPart(spot, margin), head);
  const far = (spot: Rect) => Math.hypot(spot.x - want.x, spot.y - want.y);
  for (let among = taken.length; among > 0; among--) {
    const clear = (spot: Rect) => !meets(spot, taken.slice(0, among));
    const preferred = first.map(spot => at(spot.x, spot.y)).find(spot => clear(spot) && offHead(spot));
    if (preferred) return preferred;
    const free = spots.filter(clear).sort((a, b) => Number(!offHead(a)) - Number(!offHead(b)) || far(a) - far(b));
    if (free.length) return free[0]!;
  }
  const cost = (spot: Rect) => shared(drawnPart(spot, margin), taken[0]!);
  return [at(want.x, want.y), ...spots].sort((a, b) => cost(a) - cost(b) || far(a) - far(b))[0]!;
}

/** Who stands where now (screen coordinates), and the word to those behind when somebody ahead of them arrives or moves. */
export class CardRoom {
  private readonly at = new Map<CardHolder, Rect>();
  private readonly moves = new Map<CardHolder, () => void>();
  /** Where her head was last said to be (screen); for those that move without asking the page. */
  private head: HeadSpot | null = null;

  /** What is drawn by the ones ahead of `who`, most important first. */
  ahead(who: CardHolder): Rect[] { return ORDER.slice(0, ORDER.indexOf(who)).flatMap(holder => this.at.get(holder) ?? []); }
  drawnBy(who: CardHolder): Rect | null { return this.at.get(who) ?? null; }

  /** Where `who`'s window of `want`'s size stands now. */
  place(who: CardHolder, want: Rect, area: Rect, head: HeadSpot | null = null, first: readonly { x: number; y: number }[] = []): Rect {
    if (head) this.head = head;
    const margin = ROOM_MARGIN[who], taken = this.ahead(who), at = head ?? this.head;
    const spot = standClear(want, margin, area, at, taken, first);
    const covered = (rect: Rect) => taken.some(item => rectsMeet(drawnPart(rect, margin), item));
    if (who !== 'box' || !covered(spot)) return spot;
    for (let width = want.width - 16; width >= BOX_NARROWEST; width -= 16) {
      const narrower = standClear({ ...want, width }, margin, area, at, taken, first);
      if (!covered(narrower)) return narrower;
    }
    return spot;
  }

  /** `who` draws this now (null: it is gone). Those behind it are asked to look again; nobody moves back when it goes. */
  stands(who: CardHolder, drawn: Rect | null): void {
    const was = this.at.get(who) ?? null;
    if (!drawn) { this.at.delete(who); return; }
    this.at.set(who, { ...drawn });
    if (was && was.x === drawn.x && was.y === drawn.y && was.width === drawn.width && was.height === drawn.height) return;
    for (const holder of ORDER.slice(ORDER.indexOf(who) + 1)) this.moves.get(holder)?.();
  }

  /** `who`'s way of stepping aside. */
  follow(who: CardHolder, look: () => void): void { this.moves.set(who, look); }
}

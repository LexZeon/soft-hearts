/**
 * Where the standalone emoji goes: beside her head, as big as her head asks for.
 * One rule for the small window (screen DIP, the display's work area) and full screen (window px, the whole window):
 * docs/claude/2026-11-30-emoji-both-places.md. With her usual places taken it looks for one itself ("发表情显示没有空位，是不是要智能找地方显示"):
 * smaller or farther, still as near her head as it gets. It never covers what is already there (`avoid`: her bubble, the line you sent), and
 * her head only when nothing else is left (her face alone fills the screen): then it is in a corner.
 */
export interface EmojiBox { x: number; y: number; width: number; height: number }
/** Her head: its middle and a radius that covers it. */
export interface EmojiHead { x: number; y: number; r: number }
/** `place` is what `keep` takes: one of her usual places, or the one found, measured from her head. */
export interface EmojiSpot { x: number; y: number; size: number; place: string }

const GAP = 10, EDGE = 8, CLEAR = 6;
/** It grows and shrinks with her head; readable when she is far away, never a whole corner of the screen. `tight`: the smallest it gets to fit. */
export const EMOJI_SIZE = Object.freeze({ perRadius: 1.4, min: 60, max: 280, tight: 44 });
export const emojiSize = (head: EmojiHead): number => Math.min(EMOJI_SIZE.max, Math.max(EMOJI_SIZE.min, Math.round(head.r * EMOJI_SIZE.perRadius)));
/** What a found place costs, in emoji sizes: each size away from her head, the size it gave up, how far it is from the height of the upper part of her head (under her chin: more), lying over `soft` (at all, and all of it). */
const COST = Object.freeze({ away: 1, smaller: 1.2, low: 0.15, belowChin: 0.3, soft: 0.5 });

const meets = (a: EmojiBox, b: EmojiBox, gap: number) => a.x < b.x + b.width + gap && a.x + a.width > b.x - gap && a.y < b.y + b.height + gap && a.y + a.height > b.y - gap;
const valid = (head: EmojiHead) => [head.x, head.y, head.r].every(Number.isFinite) && head.r > 0;
const clamp = (value: number, lo: number, hi: number) => Math.min(Math.max(value, lo), hi);
/** From the middle of her head to the nearest point of the box. */
const distance = (head: EmojiHead, x: number, y: number, size: number) => Math.hypot(head.x - clamp(head.x, x, x + size), head.y - clamp(head.y, y, y + size));
const shared = (x: number, y: number, size: number, rect: EmojiBox) => Math.max(0, Math.min(x + size, rect.x + rect.width) - Math.max(x, rect.x)) * Math.max(0, Math.min(y + size, rect.y + rect.height) - Math.max(y, rect.y)) / (size * size);

/**
 * Beside the upper part of her head first (the reply bubble goes beside or above her head, the full-screen input box beside its middle), then
 * above it, then beside its middle; with none of these free, the best place anywhere (`found`). `keep` is the place it has now: kept while it is
 * free (it slides along the screen's edge rather than jumping). `soft`: better not over these (the control window), but over them rather than
 * far away. Null: she is not on the screen, or the rest of it is taken.
 */
export function placeEmoji(head: EmojiHead, area: EmojiBox, avoid: readonly EmojiBox[], keep?: string | null, soft: readonly EmojiBox[] = []): EmojiSpot | null {
  if (!valid(head)) return null;
  const size = emojiSize(head), middle = head.y - size / 2, up = head.y - head.r * 0.75 - size / 2;
  if (Math.hypot(head.x - clamp(head.x, area.x, area.x + area.width), head.y - clamp(head.y, area.y, area.y + area.height)) > head.r * 2) return null;
  const clear = (x: number, y: number, s: number) => !avoid.some(rect => meets({ x, y, width: s, height: s }, rect, CLEAR));
  const inside = (x: number, y: number, s: number) => x >= area.x + EDGE && y >= area.y + EDGE && x + s <= area.x + area.width - EDGE && y + s <= area.y + area.height - EDGE;
  const spot = (place: string, x: number, y: number, s: number): EmojiSpot => ({ place, x: Math.round(x), y: Math.round(y), size: Math.round(s) });
  const left = head.x - head.r - GAP - size, right = head.x + head.r + GAP;
  const usual = [['right-up', right, up], ['left-up', left, up], ['above', head.x - size / 2, head.y - head.r - GAP - size], ['left', left, middle], ['right', right, middle]] as const;

  const has = keep ? usual.find(([place]) => place === keep) ?? measured(keep, head, size) : null;
  if (keep && has) {
    const s = has[3] ?? size, x = clamp(has[1], area.x + EDGE, area.x + area.width - EDGE - s), y = clamp(has[2], area.y + EDGE, area.y + area.height - EDGE - s);
    if (inside(x, y, s) && clear(x, y, s) && (keep.startsWith('over:') || distance(head, x, y, s) >= head.r)) return spot(keep, x, y, s);
  }
  const free = usual.find(([, x, y]) => inside(x, y, size) && clear(x, y, size) && !soft.some(rect => meets({ x, y, width: size, height: size }, rect, 0)));
  if (free) return spot(free[0], free[1], free[2], size);
  return find(head, area, size, clear, soft, spot);
}

/** The best place there is: near her head and big, off `soft`; over the edge of her head only when there is none beside it. */
function find(head: EmojiHead, area: EmojiBox, full: number, clear: (x: number, y: number, s: number) => boolean, soft: readonly EmojiBox[],
  spot: (place: string, x: number, y: number, s: number) => EmojiSpot): EmojiSpot | null {
  const sizes: number[] = [];
  for (let s = full; s > EMOJI_SIZE.tight; s = Math.round(s * 0.8)) sizes.push(s);
  sizes.push(EMOJI_SIZE.tight);
  const upper = head.y - head.r * 0.75;
  for (const over of [false, true]) {
    let best: { x: number; y: number; s: number; cost: number } | null = null;
    for (const s of sizes) {
      const smaller = COST.smaller * (1 - s / full);
      if (best && best.cost <= smaller) break; // no smaller one can be better
      if (over && best && s < full * 0.4) break; // over her head: in the corner, but still to be read
      const step = clamp(s / 4, 10, 32), xEnd = area.x + area.width - EDGE - s, yEnd = area.y + area.height - EDGE - s;
      if (xEnd < area.x + EDGE || yEnd < area.y + EDGE) continue;
      for (let y = area.y + EDGE; ; y = Math.min(y + step, yEnd)) {
        for (let x = area.x + EDGE; ; x = Math.min(x + step, xEnd)) {
          const away = distance(head, x, y, s), bare = over ? head.r - away : away - head.r - GAP;
          if (over || bare >= 0) {
            const low = y + s / 2 - upper;
            const cost = smaller + Math.max(0, bare) / full * COST.away + Math.abs(low) / full * COST.low + (y + s / 2 > head.y + head.r ? COST.belowChin : 0);
            if ((!best || cost < best.cost) && clear(x, y, s)) {
              const whole = cost + soft.reduce((sum, rect) => { const part = shared(x, y, s, rect); return part > 0 ? sum + COST.soft * (1 + part) : sum; }, 0);
              if (!best || whole < best.cost) best = { x, y, s, cost: whole };
            }
          }
          if (x >= xEnd) break;
        }
        if (y >= yEnd) break;
      }
    }
    if (best) {
      const at = [(best.x + best.s / 2 - head.x) / full, (best.y + best.s / 2 - head.y) / full, best.s / full].map(value => value.toFixed(3));
      return spot(`${over ? 'over' : 'found'}:${at.join(',')}`, best.x, best.y, best.s);
    }
  }
  return null;
}

/** A found place again, with her head where it is now: it moves, grows and shrinks with her. */
function measured(place: string, head: EmojiHead, full: number): readonly [string, number, number, number] | null {
  const at = /^(?:found|over):(-?[\d.]+),(-?[\d.]+),([\d.]+)$/.exec(place)?.slice(1).map(Number);
  if (!at?.every(Number.isFinite)) return null;
  const s = Math.max(EMOJI_SIZE.tight, full * at[2]);
  return [place, head.x + at[0] * full - s / 2, head.y + at[1] * full - s / 2, s];
}

/**
 * The small window says where her lips are and how big her head is (the reply bubble's anchor, src/unbound/window-mode/window-view.ts:
 * 0.01 of her height under the head bone, a radius of 0.09); full screen says the middle of her head (0.055 above it, 0.075). The same head.
 */
export function headFromLips(lips: { x: number; y: number; radius: number }): EmojiHead {
  const height = lips.radius / 0.09;
  return { x: lips.x, y: lips.y - height * 0.065, r: height * 0.075 };
}

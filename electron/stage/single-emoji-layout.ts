import { placeEmoji, type EmojiHead } from '../../shared/stage/emoji-place';
/** Native DIP rectangles only. The entire companion viewport conservatively contains
 * every visible model projection and the companion's input/toolbar surfaces. */
export interface EmojiRect { x: number; y: number; width: number; height: number }
export interface EmojiPlacement { bounds: EmojiRect; slot: string }
/** The size it has beside her window when her head is not in sight (near her head: shared/stage/emoji-place.ts). */
export const EMOJI_SURFACE_SIZE = 80;
const GAP = 14;
const MARGIN = 8;
export function validEmojiRect(rect: EmojiRect): boolean {
  return !!rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
    && rect.width > 0 && rect.height > 0;
}
function overlaps(a: EmojiRect, b: EmojiRect, gap = 0): boolean {
  return a.x < b.x + b.width + gap && a.x + a.width > b.x - gap
    && a.y < b.y + b.height + gap && a.y + a.height > b.y - gap;
}
/** An absent/invalid geometry suppresses this cue rather than guessing or moving
 * the companion, its camera, or its reply window. No renderer coordinates are accepted. */
export function layoutSingleEmoji(owner: EmojiRect, area: EmojiRect, exclusions: readonly EmojiRect[],
  preferredSlot?: string): EmojiPlacement | null {
  if (!validEmojiRect(owner) || !validEmojiRect(area) || exclusions.some(rect => !validEmojiRect(rect))) return null;
  const size = EMOJI_SURFACE_SIZE;
  const ys = [owner.y, owner.y + owner.height * .25 - size / 2, owner.y + owner.height - size];
  const xs = [owner.x, owner.x + owner.width / 2 - size / 2, owner.x + owner.width - size];
  const candidates: EmojiPlacement[] = [];
  for (let i = 0; i < ys.length; i++) {
    candidates.push({ slot: 'right-' + i, bounds: { x: owner.x + owner.width + GAP, y: ys[i], width: size, height: size } });
    candidates.push({ slot: 'left-' + i, bounds: { x: owner.x - GAP - size, y: ys[i], width: size, height: size } });
  }
  for (let i = 0; i < xs.length; i++) {
    candidates.push({ slot: 'above-' + i, bounds: { x: xs[i], y: owner.y - GAP - size, width: size, height: size } });
    candidates.push({ slot: 'below-' + i, bounds: { x: xs[i], y: owner.y + owner.height + GAP, width: size, height: size } });
  }
  const allowed = candidates.map(candidate => ({ ...candidate, bounds: {
    ...candidate.bounds, x: Math.round(candidate.bounds.x), y: Math.round(candidate.bounds.y),
  } })).filter(({ bounds: rect }) =>
    rect.x >= area.x + MARGIN && rect.y >= area.y + MARGIN
    && rect.x + size <= area.x + area.width - MARGIN && rect.y + size <= area.y + area.height - MARGIN
    && ![owner, ...exclusions].some(obstacle => overlaps(rect, obstacle, GAP)));
  return allowed.find(candidate => candidate.slot === preferredSlot) ?? allowed[0] ?? null;
}

/** Where her head would be while only the rest of her is in her window: the top of the part of it that is on the screen. */
function topOfWindow(owner: EmojiRect, area: EmojiRect): EmojiHead {
  const left = Math.max(owner.x, area.x), right = Math.min(owner.x + owner.width, area.x + area.width), r = EMOJI_SURFACE_SIZE / 2;
  return { x: (left + right) / 2, y: Math.max(owner.y, area.y) + r, r };
}

/** Does the rectangle touch her head? */
const onHead = (rect: EmojiRect, head: EmojiHead): boolean => {
  const x = Math.min(Math.max(head.x, rect.x), rect.x + rect.width), y = Math.min(Math.max(head.y, rect.y), rect.y + rect.height);
  return Math.hypot(head.x - x, head.y - y) < head.r;
};
/**
 * 2026-11-30: beside her head while it is in sight (`head`, screen DIP), over the see-through part of her window
 * too; else beside her window as before. One already there stays put while her head only sways: a native window that follows every breath
 * would flicker. It is placed again once that place is taken, her head moved well away from it, or grew or shrank.
 * With no room beside her window either (it fills the screen and her head is above its top), it goes where her head would be. `soft`: better
 * not over these (the control window).
 */
export function layoutEmoji(owner: EmojiRect, area: EmojiRect, exclusions: readonly EmojiRect[], head: EmojiHead | null, kept?: EmojiPlacement | null,
  soft: readonly EmojiRect[] = []): EmojiPlacement | null {
  if (!validEmojiRect(owner) || !validEmojiRect(area) || exclusions.some(rect => !validEmojiRect(rect))) return null;
  const inSight = head ? placeEmoji(head, area, exclusions, kept?.slot, soft) : null;
  if (!head || !inSight) {
    const beside = layoutSingleEmoji(owner, area, exclusions, kept?.slot);
    if (beside) return beside;
    head = topOfWindow(owner, area);
  }
  const spot = inSight ?? placeEmoji(head, area, exclusions, kept?.slot, soft);
  if (!spot) return null;
  const bounds = { x: spot.x, y: spot.y, width: spot.size, height: spot.size };
  if (kept && kept.slot === spot.place) {
    const was = kept.bounds, near = spot.size * 0.3;
    if (Math.abs(was.x - bounds.x) <= near && Math.abs(was.y - bounds.y) <= near && Math.abs(was.width - spot.size) <= spot.size * 0.2
      && (spot.place.startsWith('over:') || !onHead(was, head)) && !exclusions.some(rect => overlaps(was, rect))) return kept;
  }
  return { bounds, slot: spot.place };
}

// How long a shown sentence of her reply rests before the next one appears, and how that shortens for a long reply
// (docs/claude/2026-12-21-long-reply-pace.md). Pure numbers; the timers are src/brain/reply-presentation.ts.
//
// an 885-character story took 82 s to finish appearing. Approved: the longer the reply, the shorter
// the pauses; one click on the bubble shows what has already arrived. A reply of up to PACE_PLAIN_CHARS keeps R27's waits to the
// millisecond. Past that the reading wait shrinks smoothly, but never under PACE_MS_PER_CHAR for the words just shown: the
// factor alone raced long sentences and English (885 characters in 25 s), the floor per character keeps any style near the
// approved 35 to 45 s, and a longer reply still never finishes sooner than a shorter one. The rest at the end of a paragraph
// shrinks less (she still sounds like someone telling a story). This is display speed only:
// her voice, her own pauses (停停说说) and what she says are untouched.

/** Up to this many characters a reply appears exactly as before. */
export const PACE_PLAIN_CHARS = 150;
/** How fast the waits shrink past it: factor = (PACE_PLAIN_CHARS / length) ^ this. */
export const PACE_CURVE = 0.65;
/** Never faster than this share of the ordinary wait. */
export const PACE_FACTOR_MIN = 0.38;
/** A shortened wait never shows words faster than one character per this many milliseconds (885 characters: at least about 35 s). */
export const PACE_MS_PER_CHAR = 40;
/** A shortened wait never goes under this (a wait that was already shorter stays as it was). */
export const PACE_WAIT_FLOOR_MS = 450;
/** Added back after a paragraph, times how much the waits were shortened (so it is 0 for a short reply). */
export const PARAGRAPH_REST_MS = 1_100;

/** 1 up to PACE_PLAIN_CHARS, then smoothly smaller. `length` is how much of the reply has arrived so far. */
export function replyPaceFactor(length: number): number {
  if (!(length > PACE_PLAIN_CHARS)) return 1;
  return Math.max(PACE_FACTOR_MIN, (PACE_PLAIN_CHARS / length) ** PACE_CURVE);
}

/** Does the piece that ends at `end` close a paragraph: a line break in the space just before or just after it, with text to follow. */
export function endsParagraph(raw: string, end: number): boolean {
  let from = end, to = end;
  while (from > 0 && /\s/.test(raw[from - 1])) from--;
  while (to < raw.length && /\s/.test(raw[to])) to++;
  return to < raw.length && raw.slice(from, to).includes('\n');
}

/** The wait after the piece of `chars` characters ending at `end`, from R27's own wait for it. Never longer than R27's. */
export function pacedWaitMs(plainMs: number, raw: string, end: number, chars = 0): number {
  const factor = replyPaceFactor(raw.length);
  if (factor >= 1) return plainMs;
  const shortened = Math.max(Math.min(plainMs, PACE_WAIT_FLOOR_MS), Math.round(plainMs * factor), Math.min(plainMs, chars * PACE_MS_PER_CHAR));
  return endsParagraph(raw, end) ? Math.min(plainMs, shortened + Math.round((1 - factor) * PARAGRAPH_REST_MS)) : shortened;
}

// no-pet-ok-file: names the existing element ids of the small window (pet-voice-state), which keep their old names
/**
 * I-259 step 5 (docs/claude/2026-11-28-i259-round2.md): the call's one hint (src/voice/voice-call/call-bar-queue.ts, I-258) sits just above
 * the talk bar on a solid dark background. The queue is not touched: what shows, one at a time, how long, in which order. Only the place
 * changed: the stylesheet (window-panels.css, `body.ub-hint`) puts it in the row right above the bar and keeps it in sight while it has
 * something to say (a hint the user cannot see is no hint). This file measures how much room it takes, so a slim panel that opens at the
 * same time rises above it instead of covering it.
 */
/** The gap between the hint and what rises above it. */
export const HINT_GAP_PX = 6;

/** How far the slim panels' bottom edge moves up for the hint: nothing while there is none. */
export function hintOffsetPx(hidden: boolean, height: number): number {
  return hidden || !Number.isFinite(height) || height <= 0 ? 0 : Math.ceil(height) + HINT_GAP_PX;
}

/**
 * Round 3 (docs/claude/2026-11-28-i259-round2.md, 「收尾」): the row above the bar is the one place for what the call has to say. The second
 * thing that used to float on its own, the voice level line (「音量偏低，请靠近麦克风」, `#pet-voice-state`, written by voice-chat-wiring.ts
 * with its own logic, unchanged), now sits in that row: wiring moves the element into the bar and the stylesheet gives it the hint's
 * look. One at a time, nothing overlapping: while the call's hint shows (a question to answer, or a note with 「不再提醒」) it wins and the
 * level line waits behind it, still on, and shows when the hint is gone.
 */
export type HintRowOwner = 'hint' | 'level' | null;
export function hintRowOwner(hintShown: boolean, levelShown: boolean): HintRowOwner {
  return hintShown ? 'hint' : levelShown ? 'level' : null;
}

interface RowItem { hidden: boolean; offsetHeight: number; classList?: { contains(name: string): boolean } }
export interface HintDom {
  querySelector(selector: string): RowItem | null;
}
export interface HintBody { style: { setProperty(name: string, value: string): void }; classList?: { toggle(name: string, force?: boolean): boolean } }

/** Whether the call's hint / the level line shows now (the level line is hidden by the class `hidden`, the hint by the attribute). */
const shown = (item: RowItem | null): boolean => !!item && !item.hidden && !item.classList?.contains('hidden');

/** Writes `--ub-hint-h` for the stylesheet (the height of whatever is in the row) and `ub-hint-busy` (the hint is showing, so the level line waits); returns the px. */
export function paintHintOffset(doc: HintDom, body: HintBody): number {
  const hint = doc.querySelector('.voice-call-devices'), level = doc.querySelector('#pet-voice-state');
  const owner = hintRowOwner(shown(hint), shown(level));
  const item = owner === 'hint' ? hint : owner === 'level' ? level : null;
  const px = hintOffsetPx(item === null, item?.offsetHeight ?? 0);
  body.style.setProperty('--ub-hint-h', `${px}px`);
  body.classList?.toggle('ub-hint-busy', owner === 'hint');
  return px;
}

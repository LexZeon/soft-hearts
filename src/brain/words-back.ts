// The user's words going back into their box: a line that did not go out, a reply that was stopped, a draft that made room for a line said elsewhere.

import { joinMarked, type MarkedText, type PastedMarks } from '../../shared/foundation/pasted-marks';
import { fillMarked, pastedIn } from '../foundation/pasted-words';

/** What was put back into a box that stood empty, while it is left as it is. */
const handedBack = new WeakMap<object, string>();
const written = (box: { value: string }): MarkedText => ({ text: box.value, pasted: pastedIn(box, box.value) });
const untouched = (box: { value: string }) => handedBack.get(box) === box.value;
/** Words are in the box that the user is writing. Words handed back and left alone are not (a due reminder waited for them; 2026-12-26). */
export function boxHoldsDraft(box: { value: string }): boolean { return !!box.value.trim() && !untouched(box); }

/** The user's words back into their box; a draft typed since stays, after them (2026-12-23; before, the words were gone). `pasted`: what of them was pasted (I-316). */
export function giveWordsBack(box: { value: string }, words: string, pasted?: PastedMarks): void {
  const now = box.value;
  if (!now.trim()) { fillMarked(box, { text: words, pasted }); handedBack.set(box, words); }
  else if (now.trim() !== words) fillMarked(box, joinMarked([{ text: words, pasted }, written(box)], '\n'));
}

/**
 * What the user began before a line of another box went through this one, and what is in it now: they went on writing, so it reads as if nothing had come
 * between (2026-12-28). A whole line that was handed back meanwhile is one of its own.
 */
export function draftBefore(draft: MarkedText, box: { value: string }): MarkedText {
  return !box.value ? draft : !draft.text ? written(box) : joinMarked([draft, written(box)], untouched(box) ? '\n' : '');
}
/** The box a word is being spelled in now (an input method), told by the page's own listeners (src/wiring/stage-wiring.ts wireInputGates). */
let spelledIn: unknown = null;
export function noteSpelling(box: unknown): void { spelledIn = box; }
/** Runs once the word being spelled in this very box is finished; at once when none is (one in another box of the page is no reason to wait). Changing the box in the middle of it would break it. */
export function onceSpelled(box: { value: string }, run: () => void): void {
  if (spelledIn === box) (box as unknown as EventTarget).addEventListener('compositionend', () => run(), { once: true }); else run();
}

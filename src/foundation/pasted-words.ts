/**
 * What of a draft was pasted or dropped into its box (I-316): the chat box of both windows (src/wiring/chat-view-wiring.ts) and her full-screen box
 * (src/unbound/input.ts). Only places in the text are kept, on this page, while the draft is there; the send takes them along
 * (src/brain/send-guard.ts) and the host leaves those words out when it reads what the user asked for (electron/brain/she-hears/own-words.ts).
 *
 * Every edit is followed, so a paste that was changed stays marked where it still stands and what the user wrote into it is theirs. Text a program
 * puts into the box (voice input) is the user's; a line that comes back is put in with its own marks by the one who has it (send-guard.ts, by the id it
 * went out under): the box remembers no line that left it.
 */
import { addPasted, cutPasted, editPasted, trimMarked, type MarkedText, type PastedMarks } from '../../shared/foundation/pasted-marks';

/** The box, as far as it is read here. */
export type PasteBox = { value: string; selectionStart?: number | null; selectionEnd?: number | null };
interface Draft {
  value: string;
  marks: PastedMarks | undefined;
  /** The box came to hold this by one paste of one line and nothing touched it since (`PastedMarks` 'once'). */
  once: boolean;
  /** Something was pasted here before: Ctrl+Z may bring it back, for as long as the page lives (the browser keeps its list when the box is emptied or filled). */
  pastedOnce: boolean;
}
const drafts = new WeakMap<object, Draft>();
function draftOf(box: PasteBox): Draft {
  let draft = drafts.get(box);
  if (!draft) drafts.set(box, draft = { value: box.value, marks: undefined, once: false, pastedOnce: false });
  return draft;
}

/** Where two texts differ: the shared start, and what stands between it and the shared end in each. */
function edit(was: string, now: string): { at: number; removed: number; added: number } {
  const most = Math.min(was.length, now.length);
  let at = 0, end = 0;
  while (at < most && was[at] === now[at]) at++;
  while (end < most - at && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  return { at, removed: was.length - at - end, added: now.length - at - end };
}

/** One change of the text. With all of it gone, nothing of what it was is left (that also ends an 'all'). */
const changed = (draft: Draft, was: string, at: number, removed: number, added: number) => removed === was.length ? undefined : editPasted(draft.marks, at, removed, added);

/** The app changed the box itself since the last key. */
function follow(draft: Draft, now: string): void {
  if (now === draft.value) return;
  const was = draft.value, from = now ? was.indexOf(now) : -1;
  if (from >= 0 && was.indexOf(now, from + 1) < 0) { // a part of it is left (the space around it is gone)
    draft.marks = cutPasted(draft.marks, from, from + now.length);
    draft.once &&= was.trim() === now;
  } else {
    const { at, removed, added } = edit(was, now), over = !!cutPasted(draft.marks, at, at + removed); // put in where something pasted stood: it may be made of it
    draft.marks = changed(draft, was, at, removed, added);
    if (over) draft.marks = addPasted(draft.marks, at, at + added);
    draft.once = false;
  }
  draft.value = now;
}

const watched = new WeakSet<object>();
/** Follows what is written into this box from now on. */
export function watchPastes(box: PasteBox & Pick<HTMLElement, 'addEventListener'>): void {
  if (watched.has(box)) return;
  watched.add(box);
  const draft = draftOf(box);
  /** The text on its way in from the clipboard or a drag, until this event is over. */
  let coming: string | null = null, line = false, over: { from: number; to: number } | null = null;
  const comes = (data: DataTransfer | null | undefined, clipboard: boolean) => {
    try { coming = (data?.getData('text/plain') ?? '').replace(/\r\n?/gu, '\n'); } catch { coming = ''; }
    line = clipboard && !!coming.trim() && !/[\n\u2028\u2029]/u.test(coming);
    setTimeout(() => { coming = null; }, 0);
  };
  box.addEventListener('paste', event => comes((event as ClipboardEvent).clipboardData, true));
  box.addEventListener('drop', event => comes((event as DragEvent).dataTransfer, false));
  box.addEventListener('beforeinput', () => {
    follow(draft, box.value);
    over = { from: box.selectionStart ?? box.value.length, to: box.selectionEnd ?? box.value.length };
  });
  box.addEventListener('input', event => {
    const now = box.value, was = draft.value, kind = (event as InputEvent).inputType ?? '', { at, removed, added } = edit(was, now);
    const pasted = coming !== null || /^insertFrom/u.test(kind), again = /^history/u.test(kind) && draft.pastedOnce;
    draft.marks = changed(draft, was, at, removed, added);
    draft.value = now;
    draft.once = pasted ? line && now === coming : draft.once && now === was;
    if (pasted || again) {
      let from = at, to = at + added;
      if (pasted) { // where a paste repeats what stood beside it, the texts alone do not say how far it goes: the caret does
        const caret = box.selectionEnd ?? now.length;
        if (coming && now.slice(caret - coming.length, caret) === coming) { from = Math.min(from, caret - coming.length); to = Math.max(to, caret); }
        else if (over) { from = Math.min(from, over.from); to = Math.max(to, now.length - Math.max(0, was.length - over.to)); }
      }
      draft.marks = addPasted(draft.marks, from, to);
      draft.pastedOnce = true;
    }
    coming = over = null;
  });
}

/** The line goes out now (`words`: the box's text, or that without the space around it): what of it was pasted. */
export function pastedIn(box: PasteBox, words: string): PastedMarks | undefined {
  const draft = draftOf(box);
  follow(draft, box.value);
  if (draft.once && words && words === draft.value.trim()) return 'once';
  const line: MarkedText = words === draft.value ? { text: words, pasted: draft.marks } : trimMarked(draft.value, draft.marks);
  return line.text === words ? line.pasted : draft.marks && 'all';
}

/** The box shows this now (her full-screen box when it opens, a line that comes back). */
export function fillMarked(box: PasteBox, { text, pasted }: MarkedText): void {
  if (box.value !== text) box.value = text;
  const draft = draftOf(box), whole = box.value === text; // a one-line box leaves line breaks out: the places no longer fit
  draft.value = box.value;
  draft.once = whole && pasted === 'once';
  draft.marks = pasted === undefined || !box.value ? undefined : !whole || pasted === 'all' ? 'all' : pasted === 'once' ? [[0, text.length]] : pasted;
  draft.pastedOnce ||= pasted !== undefined;
}

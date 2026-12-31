// The renderer tells the host that you did something in this window (I-174 item 3), as one of two things (2026-12-21,
// docs/claude/2026-12-21-touch-speech-waits.md): your hand (a press, a drag, the box taking the focus back because the window did) or your
// words (a key, typing; a slider or a switch you move is your hand). Both hold her own new lines back; only your words hold back her answer to a touch. Nothing runs on import.
/** Each kind is told at most this often (a drag reports many times a second); apart, so a key right after a press is still told. */
const EVERY_MS = 500;
const WORDS = new Set(['keydown', 'input', 'compositionstart']);
/** Controls that send 'input' and take keys without a word being typed (HTMLInputElement / HTMLSelectElement / HTMLButtonElement type). */
const NOT_TEXT = new Set(['range', 'checkbox', 'radio', 'color', 'file', 'button', 'submit', 'reset', 'select-one', 'select-multiple']);
/** What it reads of a DOM event. */
export interface ActivityEvent { readonly type?: string; readonly target?: unknown }

export interface ActivityDesktop { noteVisionUserActivity(): Promise<unknown>; noteUserInput(): Promise<unknown> }

export function createActivityNote(desktop: () => ActivityDesktop, clock: () => number = () => performance.now()): (event?: ActivityEvent) => void {
  let hand = -Infinity, words = -Infinity;
  return event => {
    const control = (event?.target as { type?: unknown } | null | undefined)?.type;
    const typed = WORDS.has(event?.type ?? '') && !(typeof control === 'string' && NOT_TEXT.has(control)), now = clock();
    if (now - (typed ? words : hand) < EVERY_MS) return;
    if (typed) words = now; else hand = now;
    void (typed ? desktop().noteUserInput() : desktop().noteVisionUserActivity()).catch(() => {});
  };
}

/** This window's own (src/wiring/chat-wiring.ts noteProactiveInput). */
export const tellActivity = createActivityNote(() => window.desktop);

/**
 * I-174 item 3 (docs/claude/2026-11-21-i174-parity-fixes.md): her own lines (the inner loop's, a line a touch asked for, her look's) are hard
 * to interrupt too, like her replies. The rule for who may
 * cut her off
 *
 * What happened: any pointer press or key anywhere on her window, and her mood leaving 'idle' (a touch makes it 'touched'), counted as "you
 * are interacting" and cancelled the line she was saying or about to show (dev journal 05:43:10.6Z: a 70-character line of hers cancelled with
 * no message from you, touch clicks around it).
 *
 * Now only a clear intent of yours ends a line she is saying: a new message (sending one), the stop button, a clear sentence or stop command in
 * a call (shared/behaviors/interrupt/judge.ts), or her surface going away (a tray hide, out of Unbound). A press, a touch, typing, a click
 * reaction or her mood moving do not; they still keep new lines from starting (her looks and offers not yet shown, the next opportunity).
 */
export type OwnLineCause = 'input' | 'touch' | 'mood' | 'app' | 'message' | 'stop' | 'sentence' | 'surface';

/** This cause ends a line she is already saying (or showing). */
export function ownLineYields(cause: OwnLineCause): boolean {
  return cause === 'message' || cause === 'stop' || cause === 'sentence' || cause === 'surface';
}

/** Your hand on her or her window (a press, a pinch, a pull, dragging the window; her mood saying she is being touched): not you typing to her. */
export function isTouchCause(cause: OwnLineCause): boolean { return cause === 'touch' || cause === 'mood'; }

/**
 * Until when her answer to a touch waits for your words. Everything you do holds her own new lines back for
 * `holdMs`; the touch itself was one of those things, so an answer to a pinch was always refused for the 15 seconds after it. Her answer waits
 * only for your words: a key ('input') starts the hold, a message that went out ends it (its reply has its own checks), nothing else changes it.
 * 'app' is neither hand nor words: a switch or a preview in a panel, a frame taken for your message, a page that could not show her line. Every
 * caller names its cause: a default of 'input' made dragging her window read "you are typing".
 */
export function touchAnswerHold(cause: OwnLineCause, now: number, before: number, holdMs = 15_000): number {
  return cause === 'input' ? now + holdMs : cause === 'message' ? 0 : before;
}

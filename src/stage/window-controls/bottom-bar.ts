/**
 * I-259 step 1 (docs/claude/2026-11-28-i259-round1.md): the talk bar at the bottom of the small window: phone, talk box, send (or stop) on one
 * line (the layout is in window-controls.css, switched on by the class `ub-bar` on the bar). What this file decides:
 *   - what the talk box says (its placeholder). Before the first message ever sent in this profile: 「在这里和她说话」 and the bar stays
 *     in sight (user's question 1, A). In a call the one status of the call is the placeholder: 「通话中 · 在听」 or 「通话中 · 她在说话」, and the
 *     moment the call connects, 「等待麦克风就绪…」 is that same one place, not a line of its own above the bar.
 *   - whether the bar is "first time": a flag in this profile's page storage that a first message was sent, from either window or a call
 *     (never a count: sent or not).
 * Showing the stop key while she speaks is in the stylesheet (it follows the stop button's own `hidden` state, which chat-wiring toggles).
 */
import { fitText } from './narrow-bar';
export type CallPhase = 'off' | 'waiting' | 'speaker' | 'listening' | 'her';
export type PlaceholderKind = 'base' | 'first' | 'waiting' | 'speaker' | 'listening' | 'her';

export interface BarTexts {
  /** The talk box when nothing special: 「和她说话…」. */
  base: string;
  /** Before the first message: 「在这里和她说话」. */
  first: string;
  /** Connecting: 「等待麦克风就绪…」. */
  waiting: string;
  /** Still connecting, and it is the speaker that is not awake: 「通话中 · 喇叭还没醒，再等一下…」. Missing: `waiting`. */
  speaker?: string;
  /** The screen is locked: 「锁屏了，先不听」. Missing: `waiting`. */
  locked?: string;
  /** In a call, listening: 「通话中 · 在听」. */
  listening: string;
  /** In a call, she is speaking: 「通话中 · 她在说话」. */
  her: string;
  /** For a narrow box: shorter wordings of each, longest first. Missing: only the full one. */
  shorter?: Partial<Record<PlaceholderKind, readonly string[]>>;
}

/** `locked`: the user locked the screen; the box says so where it would say 「在接通」. */
export interface CallBarState { inCall: boolean; herTurn: boolean; waiting: boolean; speakerAsleep?: true; locked?: true }

export function callPhase(state: CallBarState): CallPhase {
  if (!state.inCall) return 'off';
  return state.herTurn ? 'her' : state.waiting ? (state.speakerAsleep ? 'speaker' : 'waiting') : 'listening';
}

/** Which words the talk box shows now. A call's status wins over the first-time words. */
export function placeholderKind(phase: CallPhase, firstTime: boolean): PlaceholderKind {
  return phase === 'her' ? 'her' : phase === 'listening' ? 'listening' : phase === 'speaker' ? 'speaker' : phase === 'waiting' ? 'waiting' : firstTime ? 'first' : 'base';
}
/** The talk box's placeholder; with `room` (px of text the box has), the longest wording that fits, so a narrow box is never cut in the middle of a word. */
export function barPlaceholder(phase: CallPhase, firstTime: boolean, texts: BarTexts, room?: number): string {
  const kind = placeholderKind(phase, firstTime), full = texts[kind] ?? texts.waiting;
  return room === undefined ? full : fitText([full, ...(texts.shorter?.[kind] ?? [])], room);
}

export const FIRST_MESSAGE_KEY = 'soft-hearts.window-ui.first-message.v1';
type FlagStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** True until a first message was sent in this profile (an unreadable storage reads as "not yet": the words are only a hint). */
export function isFirstTime(storage: FlagStorage | null | undefined): boolean {
  try { return storage?.getItem(FIRST_MESSAGE_KEY) !== '1'; } catch { return true; }
}
export function markFirstMessageSent(storage: FlagStorage | null | undefined): void {
  try { storage?.setItem(FIRST_MESSAGE_KEY, '1'); } catch { /* the hint simply shows again */ }
}

export interface BarDom { bar: HTMLElement; input: HTMLTextAreaElement; form: HTMLElement }

/** Puts interface B's bar on the page and keeps its placeholder right; returns what the wiring calls on a call's changes. */
export function mountBottomBar(dom: BarDom, texts: () => BarTexts, storage: FlagStorage | null, room?: () => number): { call(state: CallBarState): void; refresh(): void; sent(): void } {
  let state: CallBarState = { inCall: false, herTurn: false, waiting: false };
  let first = isFirstTime(storage);
  dom.bar.classList.add('ub-bar');
  const pill = dom.bar.ownerDocument.createElement('div'); pill.className = 'ub-bar-pill'; pill.setAttribute('aria-hidden', 'true');
  dom.bar.prepend(pill); // the bar's painted background, so the gaps between its parts are part of it
  const refresh = () => {
    const words = texts();
    dom.input.placeholder = state.inCall && state.locked && words.locked ? words.locked : barPlaceholder(callPhase(state), first, words, room?.());
    dom.bar.classList.toggle('is-first', first);
  };
  const sent = () => { if (!first) return; first = false; markFirstMessageSent(storage); refresh(); };
  const typed = () => { if (dom.input.value.trim()) sent(); };
  // Capture phase: this looks at the box before the window's own send handlers empty it.
  dom.form.addEventListener('submit', typed, true);
  dom.input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) typed(); }, true);
  refresh();
  return { call(next) { state = next; refresh(); }, refresh, sent };
}

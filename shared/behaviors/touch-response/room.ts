/**
 * 2026-12-21：她决定回应一下你碰她时，这会儿有没有空说。
 * Record: docs/claude/2026-12-21-touch-speech-waits.md.
 *
 * Pure: the facts of this moment in, one closed word out (null: there is room). Two classes:
 *  - a wait (TOUCH_WAITS): one of you is talking, typing or touching right now. Her wish waits a short time (knobs speakWaitMs) and is said
 *    as soon as there is room;
 *  - a stop: asleep, a meeting, away, a switch off, the quiet hours, the card's speech switched off, or in the companion window the
 *    answers' own cap. Nothing waits.
 * Stops are read first: a wait never hides one.
 */
import { TOUCH_WAITS, type TouchHeldWhy, type TouchWait } from './interface';

export interface TouchRoomFacts {
  /** 自动表现 and 内心循环 are on, and the app is not closing. */
  readonly on: boolean;
  readonly asleep: boolean;
  /** Her line can be seen: the companion window shown, or her bubble out in Unbound. */
  readonly onScreen: boolean;
  /** The shared judgment says do not disturb (PresenceView.interrupt 'no'): why; null: she may. */
  readonly away: 'meeting' | 'away' | 'unsure' | null;
  readonly claudeReady: boolean;
  /** Her quiet hours, or drowsy (the inner loop's own reading). */
  readonly night: boolean;
  /** The companion window's speech interval or hourly cap, or the card's speech switched to none. */
  readonly cap: boolean;
  /** The companion window: her answers to touches are too close together or used up for this hour (their own count). */
  readonly touchCap: boolean;
  /** Your hand is still on her, or you are dragging her window. */
  readonly contact: boolean;
  readonly game: boolean;
  /** A voice call is on: its listening turn is yours. */
  readonly call: boolean;
  /** Your voice is being taken down outside a call. */
  readonly talking: boolean;
  readonly typing: boolean;
  /** A chat turn is under way. */
  readonly replying: boolean;
  /** Something of hers is being read aloud, or still held to be read. */
  readonly speaking: boolean;
  /** She is thinking of, or showing, a line of her own. */
  readonly herLine: boolean;
  readonly reunion: boolean;
  /** Another cue of hers is showing. */
  readonly cue: boolean;
}

export function isTouchWait(why: TouchHeldWhy | null): why is TouchWait { return (TOUCH_WAITS as readonly (string | null)[]).includes(why); }

/** Why she cannot answer the touch right now; null: she can. */
export function touchRoom(f: TouchRoomFacts): TouchHeldWhy | null {
  if (!f.on) return 'off';
  if (f.asleep) return 'asleep';
  if (!f.onScreen) return 'hidden';
  if (f.away) return f.away;
  if (!f.claudeReady) return 'claude';
  if (f.night) return 'night';
  if (f.cap) return 'cap';
  if (f.touchCap) return 'touch-cap';
  if (f.contact) return 'contact';
  if (f.game) return 'game';
  if (f.call) return 'call';
  if (f.talking) return 'talking';
  if (f.typing) return 'typing';
  if (f.replying) return 'replying';
  if (f.speaking) return 'speaking';
  if (f.herLine) return 'her-line';
  if (f.reunion) return 'reunion';
  return f.cue ? 'cue' : null;
}

/** Her answer is being thought of (one Claude call is out): it goes on through another touch; your words, a call or her leaving end it. */
export function touchAnswerGoesOn(f: Pick<TouchRoomFacts, 'on' | 'onScreen' | 'call' | 'talking' | 'typing' | 'replying'>): boolean {
  return f.on && f.onScreen && !f.call && !f.talking && !f.typing && !f.replying;
}

/** The shared presence judgment as the word above (null: she may speak). */
export function awayWhy(view: { readonly interrupt: string; readonly presence: string; readonly why?: string } | null | undefined): TouchRoomFacts['away'] {
  if (!view || view.interrupt !== 'no') return null;
  return view.presence === 'meeting' ? 'meeting' : view.why === 'look-unknown' || view.why === 'looking' || view.why === 'not-known' ? 'unsure' : 'away';
}

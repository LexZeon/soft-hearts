/**
 * 2026-12-01 (the sound device sleeps between chats and takes 10 to 28 s to open again): the user starting to type
 * in this window's chat box wakes her audio output once, so the device is already open when the message is sent and she answers.
 *
 * `noticed()` is called for the first key or the start of an input-method composition in the chat box (src/wiring/chat-view-wiring.ts). It
 * wakes the output (SharedAudioOutput.wake: the inaudible tone of I-150, never builds an AudioContext) at most once per TYPING_WAKE_COOLDOWN_MS.
 * Only the fact "a key was pressed in this box" arrives here: nothing of what is typed is read, kept or sent. Whether read-aloud is on and the
 * volume is above 0 is decided by the wake itself (VoiceOutput.wakeForReply); with read-aloud off nothing wakes. Pure: injected clock and wake.
 */
import { TYPING_WAKE_COOLDOWN_MS } from './output-wake/knobs';

export interface TypingWakePorts {
  now(): number;
  /** Wake the output (read-aloud on and volume above 0 are checked by the wake itself). */
  wake(): void;
  cooldownMs?: number;
}

/** Which events of the chat box count as "typing began": a key, or the start of choosing characters with an input method. Never the text. */
export const TYPING_WAKE_EVENTS = ['keydown', 'compositionstart'] as const;

/** Connect a chat box to `noticed`; returns the undo. The listener takes no event data: nothing of the key or the text is read. */
export function bindTypingWake(box: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>, noticed: () => void): () => void {
  const listener = () => noticed();
  for (const type of TYPING_WAKE_EVENTS) box.addEventListener(type, listener);
  return () => { for (const type of TYPING_WAKE_EVENTS) box.removeEventListener(type, listener); };
}

export class TypingWake {
  private last = -Infinity;
  /** Wakes asked for, for tests and diagnostics. */
  wakes = 0;
  constructor(private readonly ports: TypingWakePorts) {}

  /** A key was pressed (or a composition began) in the chat box. */
  noticed(): void {
    const now = this.ports.now();
    if (now - this.last < (this.ports.cooldownMs ?? TYPING_WAKE_COOLDOWN_MS)) return;
    this.last = now;
    this.wakes++;
    try { this.ports.wake(); } catch { /* the wake never blocks typing */ }
  }
}

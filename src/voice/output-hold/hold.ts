/**
 * 2026-12-22 (docs/claude/2026-12-22-sound-device-wait.md): a sound output that is slow to open is not closed while she is wanted.
 *
 * Closing the slow one costs 27 s and opening it again 13 s, during which she is silent. `mayHold` is the whole rule; src/wiring/output-hold-wiring.ts
 * looks at it every few seconds and whenever one of its facts changes. Holding means: the inaudible tone of ../output-wake goes on and the idle rest is
 * left out (SharedAudioOutput.keep). An open stream keeps Windows from sleeping, so it is let go of when the user is away, locked, asleep, on battery.
 *
 * 2026-12-23 (docs/claude/2026-12-23-call-silent-on-speaker.md): an open call holds any wired output, slow or not. A quiet minute in a call is part of the
 * call; with the output closed in it her next words are silent for as long as the device takes to open, and "quick" is only what was measured last (the
 * same speakers opened in 0.1 s and in 9 s within one hour). The microphone is open for as long, so this keeps nothing awake that was not already.
 */
import { HOLD_AFTER_AWAY_MS, HOLD_ON_BATTERY_MS, HOLD_UNSEEN_MS } from './knobs';

export interface HoldFacts {
  /** The output her voice is on was measured slow (./output-pace.ts). */
  slow: boolean;
  /** A wireless one keeps today's rule, slow or not: an open stream drains its battery. null: the page may not know its name (./known-outputs.ts). */
  wireless: boolean | null;
  /** Reading aloud is on, in a voice this window plays, at a volume above 0. */
  reading: boolean;
  /** She is on the desktop, in full screen, or in a call. */
  out: boolean;
  /** A call is open, in either window: neither side of it is hung up because nobody spoke for a while. */
  call: boolean;
  /** 'unknown': 「知道你是不是在忙」 is off. */
  user: 'here' | 'away' | 'gone' | 'unknown';
  /** Milliseconds since the user was first seen away. */
  awayMs: number;
  /** null: this computer has no battery, or does not say. */
  onBattery: boolean | null;
  /** Milliseconds since her voice last used the output. */
  quietMs: number;
}

/** Keep the output open now. */
export function mayHold(f: HoldFacts): boolean {
  if (!(f.slow || f.call) || f.wireless || !f.reading || !f.out || f.user === 'gone') return false;
  if (f.call) return f.wireless === false || f.quietMs < HOLD_UNSEEN_MS;
  if (f.user === 'away' && f.awayMs >= HOLD_AFTER_AWAY_MS) return false;
  if ((f.user === 'unknown' || f.wireless === null) && f.quietMs >= HOLD_UNSEEN_MS) return false;
  return !(f.onBattery === true && f.quietMs >= HOLD_ON_BATTERY_MS);
}

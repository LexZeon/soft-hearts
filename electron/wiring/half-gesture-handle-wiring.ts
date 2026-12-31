// The one handle to 半个暗号 (half-gesture-wiring.ts makes the host). A leaf, so the 1-second clock and the turn's facts can ask it without
// loading what the host reads (the same shape as her-day-handle-wiring.ts). Safe before the host exists and while the switch is off.
import type { HalfGestureHost } from '../initiative/hands/half';

let host: Pick<HalfGestureHost, 'turnLine' | 'notTold' | 'replyDone' | 'tick' | 'met' | 'meeting' | 'reachLine' | 'reach'> | null = null;
export function setHalfGesture(next: typeof host): void { host = next; }

export const halfGesture = {
  turnLine(owner: string | null): string { try { return host?.turnLine(owner) ?? ''; } catch { return ''; } },
  /** Someone else's turn: what the user's last turn was told stays untold unless its own reply finished. */
  notTold(): void { try { host?.notTold(); } catch { /* nothing kept */ } },
  replyDone(marks: readonly string[], owner: string | null): void { try { host?.replyDone(marks, owner); } catch { /* the reply is done either way */ } },
  tick(): void { host?.tick(); },
  /** You are just back: the fact for the one more option of her ask, and her choosing it (I-309 B2). */
  reachLine(characterId: string): string { try { return host?.reachLine(characterId) ?? ''; } catch { return ''; } },
  reach(): boolean { try { return host?.reach() ?? false; } catch { return false; } },
  /** Her hand is meeting this return: she does not also greet it in words. */
  met(): boolean { try { return host?.met() ?? false; } catch { return false; } },
  /** The user's presence as her openings read it: while her hand is out for this return, what she kept to say waits (it is not dropped). */
  presence<T extends { readonly interrupt: string; readonly presence: string }>(view: T | null): T | null {
    try {
      if (!view || view.interrupt === 'no' || !host?.meeting()) return view;
      return { ...view, interrupt: 'no' };
    } catch { return view; }
  },
};

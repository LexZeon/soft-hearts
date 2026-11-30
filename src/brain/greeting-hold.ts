/**
 * 2026-11-27 (I-252, decisions checklist 1-22): the explicit 「新对话」 button shows her greeting every time (that stays), but the host's
 * archive of it is held back until the user really sends something. Before this each click wrote a proactive 「开场问候」 record into the
 * chat memory page whether or not anything followed. A hold is one flag for one window: a new greeting replaces the older one (it is the
 * same single "to be archived" wish, never two). `flush` asks the host once, and only while the wish is still current: the window's
 * `stamp` (its clear/refill counter) has not moved since the greeting was shown, and no conversation has started since (the other window's
 * send, a voice turn). A stale wish is dropped, so a greeting is never archived after a conversation.
 */
export interface GreetingHold {
  /** The greeting was shown and its archiving waits for the user's first message. */
  hold(): void;
  /** Forget the wish. */
  drop(): void;
  /**
   * The user is sending: ask the host once if a current greeting is held. `conversationStarted`: the window already holds more than the
   * greeting (a chat happened meanwhile). True when it asked.
   */
  flush(conversationStarted: boolean): boolean;
  readonly held: boolean;
}

export function createGreetingHold(archive: () => void, stamp: () => number = () => 0): GreetingHold {
  let held = false, at = 0;
  return {
    hold() { held = true; at = stamp(); },
    drop() { held = false; },
    flush(conversationStarted) {
      if (!held) return false;
      held = false;
      if (conversationStarted || stamp() !== at) return false;
      archive();
      return true;
    },
    get held() { return held; },
  };
}

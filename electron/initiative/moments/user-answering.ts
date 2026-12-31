// I-304 (attack review 2026-12-22): whether the user is answering her right now, in any way there is. Her wait for an answer ends only once the words are
// in the conversation (userTurn), and that is late: while T is held, while the clip is being recognised, while a line is being written in her box on the
// full screen, nothing of it is there yet. Until then this keeps her follow-up from starting, and ends one that is still being thought of
// (electron/wiring/initiative-moments-wiring.ts gives the ports; the touch's own reading of the same facts: electron/wiring/touch-room-wiring.ts).
// Read when asked; nothing is kept but the time it was last so. A fact that cannot be read counts as "answering": she stays silent.
export interface UserAnsweringPorts {
  /** A key in a chat input of the app's windows, or a chat turn under way. */
  typing(): boolean;
  /** A key in her small input box on the full screen a moment ago. */
  boxTyping(): boolean;
  /** The user's voice is being taken (T held, or heard by voice input). */
  speaking(): boolean;
  /** What was said is being recognised. */
  recognising(): boolean;
}

/** Between two of these there is a moment with neither (the clip on its way to recognition, the words on their way to the chat). */
export const ANSWER_GAP_MS = 3_000;

export class UserAnswering {
  private last = -Infinity;
  constructor(private readonly ports: UserAnsweringPorts, private readonly clock: () => number = Date.now) {}

  now(): boolean {
    const at = this.clock();
    let now = true;
    try { now = this.ports.typing() || this.ports.boxTyping() || this.ports.speaking() || this.ports.recognising(); } catch { now = true; }
    // A clock set back would leave the last time in the future: the gap then runs from the new time, never off and never longer than itself.
    if (now || at < this.last) this.last = at;
    return now || at - this.last < ANSWER_GAP_MS;
  }
}

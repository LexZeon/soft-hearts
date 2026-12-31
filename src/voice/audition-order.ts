/**
 * 2026-12-19 (Codex T-1600, docs/claude/2026-12-19-audition-mouth-and-stale-start.md): two audition buttons (the voice panel's and the
 * settings page's) share one voice output, and the panel's waits for a save before it starts. Press the panel's, then the other before the
 * save returns: the other sounded at once, then the older press started and cut it, so the first click won. The latest press wins:
 * every audition takes a ticket when it is pressed, and one that waited checks, before it starts, that no later press came meanwhile.
 */
export class AuditionOrder {
  private last = 0;
  /** A press: this one is now the latest. */
  take(): number { return ++this.last; }
  /** No audition was pressed after `ticket`. */
  latest(ticket: number): boolean { return ticket === this.last; }
}

export const auditionOrder = new AuditionOrder();

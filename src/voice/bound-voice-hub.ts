// Codex T-1907: the one path by which the two voice pages' bound-voice notes re-read. The note depends on this month's Drama 3 usage and month (a push
// from the host), the monthly limit and the card's voice (a settings or card change). Each of those events says `changed()` here; each page subscribes
// once to re-read its note. No timer: the note moves with the event that moved what it says, not a moment later.
export class BoundVoiceHub {
  private readonly listeners = new Set<() => void>();
  /** A page's re-read; returns how to take it away. */
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  /** Something the bound-voice note depends on changed: usage, month, limit or the card. One page failing never stops the other. */
  changed(): void { for (const listener of [...this.listeners]) { try { listener(); } catch { /* a page that is gone is not the others' problem */ } } }
}
/** The one hub of the renderer (a module-level value of this folder, not of src/wiring: nothing there runs on import). */
export const boundVoiceHub = new BoundVoiceHub();

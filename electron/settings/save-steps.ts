// The writes a settings save starts besides the settings file (moved out of electron/wiring/settings-wiring.ts so it can be tested on its own).
// 2026-12-20 (Codex T-1697, T-1703): the card write that follows a voice change (electron/wiring/cards-ready-wiring.ts followSavedVoice) used to be
// fire-and-forget, so the save returned while her card still held the old Drama 3 voice id; the audition then chose its voice from a card the save
// was about to change. A step before the write now hands its write to `saveWrites.add`; the save returns only after every such write has settled,
// and fails when one fails (the settings are written either way; the caller must not act as if the whole save held).
// 2026-12-20 (Codex T-1773, T-1775): a write that must only happen once the settings file holds this save (her card following a voice choice: the
// choice is proven by the settings record written with it, shared/foundation/card-voice-choice.ts) is handed to `after` instead; settle() starts it,
// and the save calls settle() only after its own write succeeded. A settings write that fails therefore never leaves the card ahead of the settings.
// The saves of one profile run one at a time (the host's mutate queue), so one collector is enough.

export class SaveWrites {
  private pending: Promise<unknown>[] = [];
  private later: (() => Promise<unknown>)[] = [];
  /** This save changes what is kept with her model and nothing of hers on her card: a number put back there is no new choice for the voice she has by now. */
  cardStays = false;
  /** A save starts: forget what an earlier one collected (also a write an earlier save never got to start, its settings write having failed). */
  begin(cardStays: unknown = false): void { this.pending = []; this.later = []; this.cardStays = cardStays === true; }
  /** A write that starts only once the settings are written (settle() starts it); never if this save fails before. */
  after(write: () => Promise<unknown>): void { this.later.push(write); }
  /** A step's write that the save must wait for. A failure of it never goes unhandled while the save is still running. */
  add(write: Promise<unknown>): void { write.catch(() => {}); this.pending.push(write); }
  /** Resolves when every write has settled; rejects with the first failure, but only after all of them have finished. */
  async settle(): Promise<void> {
    const taken = [...this.pending, ...this.later.splice(0).map(write => Promise.resolve().then(write))]; this.pending = [];
    const results = await Promise.allSettled(taken);
    const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failed) throw failed.reason instanceof Error ? failed.reason : new Error(String(failed.reason));
  }
}

export const saveWrites = new SaveWrites();

// How one reply ends (docs/claude/2026-12-11-codex-c514-settlement.md). A reply has exactly one ending, written once into the archive, and only
// an ending of 'complete' is worth anything: familiarity, her mood, her look-closer offer, the voice. Two things could come between "the
// text is done" and "the closing line is written": the user stops her, or the character / conversation changes. The archive writes in its
// own queue, so whoever asked for 'complete' could not know; the stopped reply was then kept as complete and counted.
//
// One TurnSettlement is made per reply by whoever starts it (electron/brain/companion.ts: typed chat and a spoken utterance) and handed to the
// archive with the turn (MemoryStore.beginTurn). The archive asks it, in the queue, right before it writes the closing line, and tells it
// what was written. Everybody else reads the answer here; nobody decides a second time.

export type TurnEnding = 'complete' | 'stopped' | 'error';

export class TurnSettlement {
  private written: TurnEnding | null = null;
  private revoked = false;
  private counted = false;

  /**
   * `live`: the reply may still end complete (not stopped, still the same character and conversation). `ended` is told once, after the
   * closing line is on disk.
   */
  constructor(private readonly live: () => boolean, private readonly ended?: (ending: TurnEnding) => void) {}

  /** The archive, in its queue, right before it writes the closing line: a reply no longer live does not end complete. */
  ending(asked: TurnEnding): TurnEnding { return asked === 'complete' && !this.mayComplete() ? 'stopped' : asked; }
  /** The archive wrote the closing line. The first one stands. */
  close(ending: TurnEnding): void {
    if (this.written !== null) return;
    this.written = ending;
    try { this.ended?.(ending); } catch { /* a listener never changes what is archived */ }
  }
  /** Stopped by someone who does not go through `live` (a call that ends). A closing line already written stands. */
  revoke(): void { this.revoked = true; }
  /** It could still end complete. */
  mayComplete(): boolean { return !this.revoked && this.live(); }
  /** Not ended yet, or ended complete: what the reply brings may still be used. */
  get standing(): boolean { return this.written === null || this.written === 'complete'; }
  /** The one time a reply counts: true once, and only after it was archived complete. */
  count(): boolean {
    if (this.written !== 'complete' || this.counted) return false;
    return this.counted = true;
  }
}

/** The replies open in one archive, by the archive's own turn key (electron/memory/memory.ts). */
export class OpenSettlements {
  private readonly open = new Map<string, TurnSettlement>();
  hold(key: string, settlement: TurnSettlement | undefined): void { if (settlement) this.open.set(key, settlement); }
  ending(key: string, asked: TurnEnding): TurnEnding { return this.open.get(key)?.ending(asked) ?? asked; }
  close(key: string, ending: TurnEnding): void { this.open.get(key)?.close(ending); this.open.delete(key); }
  /** The reply has ended already or left the archive: nothing more to ask. */
  drop(key: string): void { this.open.delete(key); }
}

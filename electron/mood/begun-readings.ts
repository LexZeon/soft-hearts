/**
 * What each of her latest readings was begun with, by reply id: whose it is when it is not the desktop companion's (I-209 stage voice), and
 * the gate a reply that may not always be voiced carries (`live`: a receipt that may not spend money, electron/voice/receipt-voice.ts).
 *
 * The list has an end, so what falls out of it must be safe to have forgotten (docs/claude/2026-12-23-review-c626-gate.md). Until 2026-12-23
 * only the gated ones were listed: a gate pushed out by newer ones looked like a reply that never had one, and a late reading of that reply
 * could spend money. Every reading is listed now, so "not listed" means "forgotten", and nobody begins that again: `refused` says no.
 * One that fell out with a gate or as someone else's is remembered by its id alone, so that `expected` cannot take it for one never begun
 * and list it again with neither (2026-12-24, review c628). Should one that had a gate be begun again all the same and no gate given, what
 * its gate said is not known: it stays refused (2026-12-25, review c651).
 * A reply being begun for the first time is not asked. One that may be read late without ever having been begun (a spoken reply whose mood
 * reading failed) is listed when that is agreed (`expected`). Such replies are few and recent (electron/voice/reading-ledger.ts: eight at
 * most, for minutes), far inside the list, so nothing that may be read is lost by this.
 */
const KEEP = 256;
/** The gate of one that had a gate nobody knows any more. */
const shut = (): boolean => false;

interface Begun { readonly owner: string | null; readonly live: (() => boolean) | null }

export class BegunReadings {
  private readonly rows = new Map<string, Begun>();
  /** Ids of the gated and the other companions' readings that fell out, and whether it had a gate: those alone, so it stays small. */
  private readonly forgotten = new Map<string, boolean>();

  /** A reading begins. Begun again (read late), it is whose this start says it is, and keeps its gate unless a new one is given. */
  note(replyId: string, owner?: string, live?: () => boolean): void {
    const gate = live ?? this.rows.get(replyId)?.live ?? (this.forgotten.get(replyId) ? shut : null);
    this.rows.delete(replyId); this.forgotten.delete(replyId);
    this.rows.set(replyId, { owner: owner || null, live: gate });
    if (this.rows.size <= KEEP) return;
    const [oldest, row] = this.rows.entries().next().value!;
    this.rows.delete(oldest);
    if (row.live || row.owner) this.forgotten.set(oldest, !!row.live);
  }
  /** It may be read late from here on: listed, with no gate, when it was never begun. One that was keeps what it was begun with, or nothing. */
  expected(replyId: string): void { if (!this.rows.has(replyId) && !this.forgotten.has(replyId)) this.note(replyId); }
  known(replyId: string): boolean { return this.rows.has(replyId); }
  gateOf(replyId: string): (() => boolean) | null { return this.rows.get(replyId)?.live ?? null; }
  /** It may not be begun again: its gate says no now, or what it was begun with is not known any more. */
  refused(replyId: string): boolean { const row = this.rows.get(replyId); return !row || row.live?.() === false; }
  /** Null: the desktop companion's, or not known. */
  ownerOf(replyId: string): string | null { return this.rows.get(replyId)?.owner ?? null; }
}

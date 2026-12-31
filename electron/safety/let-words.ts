import type { ProactiveChatRow } from '../../shared/foundation/proactive-context';
import type { ElsewhereLine } from '../../shared/safety';
import { Elapsed } from '../../shared/safety/elapsed';

/**
 * The last messages with a word of danger that were let by (two-nets.ts): what is said after one is read by the background judge with it in front (「我也试过」 says
 * nothing alone). The recent chat in the judge's prompt mostly has them; not when they are too long ago for it, or are not kept there yet. THE USER'S WORDS, so: in memory only,
 * two of them at most, each let go after `LET_KEPT_MS` whether or not anybody asks, never written, logged or told to her; in the judge's
 * own prompt only for the character they were said to (`before`), for any other one apart from it (`elsewhere`, let-elsewhere.ts); and gone with the chat they are in when the user deletes that (electron/brain/companion.ts). For `LET_NEAR_MS` they go in front of anything; later only of what says that it goes on from them.
 */
export const LET_KEPT_MS = 30 * 60_000;
export const LET_NEAR_MS = 10 * 60_000;
const LET_KEPT = 2, CHARS = 200, FOLLOWS = 16, KNOWN = 32;

export interface LetWordsPorts { clock(): number; later?(run: () => void, ms: number): void }

export class LetWords {
  private rows: { readonly id: string; readonly to: string | undefined; readonly at: number; readonly row: ProactiveChatRow }[] = [];
  private readonly time = new Elapsed();
  private follows: string[] = [];
  /** Whom the last messages were said to. */
  private readonly to = new Map<string, string>();
  constructor(private readonly ports: LetWordsPorts) {}
  saidTo(id: string, characterId: string): void { this.to.set(id, characterId); if (this.to.size > KNOWN) this.to.delete(this.to.keys().next().value!); }
  keep(id: string, text: string, visitor = false): void {
    const row = { role: 'user' as const, content: text.slice(-CHARS), createdAt: this.ports.clock(), ...(visitor ? { speaker: 'visitor' as const } : {}) };
    this.rows = [...this.rows.filter(one => one.id !== id), { id, to: this.to.get(id), at: this.now(), row }].slice(-LET_KEPT);
    (this.ports.later ?? ((run, ms) => { setTimeout(run, ms).unref?.(); }))(() => this.letGo(), LET_KEPT_MS + 1);
  }
  /** Message `id` goes on from one of them. */
  goesOn(id: string): void { this.follows = [...this.follows.filter(one => one !== id), id].slice(-FOLLOWS); }
  /** Oldest first, without message `id` itself; `characterId`: whom it is said to. */
  before(id: string, characterId?: string): readonly ProactiveChatRow[] { return this.near(id).filter(one => one.to === characterId).map(one => one.row); }
  /** The same person's, said to somebody else than message `id` was. */
  elsewhere(id: string, visitor: boolean): readonly ElsewhereLine[] {
    const now = this.now();
    return this.near(id).filter(one => one.to !== this.to.get(id) && (one.row.speaker === 'visitor') === visitor).map(one => ({ id: one.id, ago: (now - one.at) / 60_000, text: one.row.content, named: true }));
  }
  /** It goes on from nothing that was said to the same character. */
  onlyElsewhere(id: string, visitor: boolean): boolean { return this.elsewhere(id, visitor).length > 0 && !this.before(id, this.to.get(id)).length; }
  private near(id: string) {
    this.letGo();
    const now = this.now();
    return this.rows.filter(one => one.id !== id && (this.follows.includes(id) || now - one.at <= LET_NEAR_MS));
  }
  /** The user deleted these messages. */
  forget(ids: readonly string[]): void { this.rows = this.rows.filter(one => !ids.includes(one.id)); }
  private now(): number { return this.time.at(this.ports.clock()); }
  private letGo(): void { const now = this.now(); this.rows = this.rows.filter(({ at }) => now - at <= LET_KEPT_MS); }
}

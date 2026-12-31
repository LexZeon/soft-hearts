/**
 * Which windows say "she is speaking right now" (the window's mouth opened; it tells the host so listening along waits).
 * A Set that forgets: a window that said "speaking" and then never said "stopped" (the message lost, the reading replaced or
 * cancelled before it began, a hidden window) used to keep listening along paused until the app was restarted
 * (2026-11-06, 朗读过后听不见了). Each "speaking" message renews the owner's lease; no renewal for the lease means it is over.
 * Same surface as the Set it replaces (size / add / delete / has).
 *
 * 2026-12-21 (docs/claude/2026-12-21-page-comes-back.md): a window whose page is gone, and a lease that ran out, end what follows her
 * voice as well (her mouth on the full screen, her short sound in a call): the window that would have said "stopped" cannot.
 */
export const SPEAKING_OWNER_LEASE_MS = 5 * 60_000;

export interface SpeakingOwnersOptions {
  /** An owner's lease ran out without a "stopped" (journal it; re-evaluate whatever waited). */
  expired?(owner: number): void;
  /** A window's voice ended without its own word: is another window still speaking, and was a short sound of its (a call's 嗯) going on. */
  ended?(now: { speaking: boolean; filler: boolean }): void;
  setTimer?(run: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
}

export class SpeakingOwners {
  private readonly leases = new Map<number, unknown>();
  private fillerOwner: number | null = null;
  constructor(private readonly options: SpeakingOwnersOptions = {}) {}
  get size(): number { return this.leases.size; }
  has(owner: number): boolean { return this.leases.has(owner); }
  add(owner: number): this {
    this.drop(owner);
    const set = this.options.setTimer ?? ((run: () => void, ms: number) => { const handle = setTimeout(run, ms); handle.unref?.(); return handle; });
    this.leases.set(owner, set(() => {
      this.leases.delete(owner);
      try { this.options.expired?.(owner); } catch { /* a journal problem never changes listening */ }
      this.tell(this.endFiller(owner));
    }, SPEAKING_OWNER_LEASE_MS));
    return this;
  }
  delete(owner: number): boolean { return this.drop(owner); }
  /** This window's short sound began or ended (it says so itself). */
  filler(owner: number, on: boolean): void { if (on) this.fillerOwner = owner; else if (this.fillerOwner === owner) this.fillerOwner = null; }
  /** The window's page is gone, or new: whatever it was saying is over. */
  gone(owner: number): void {
    const spoke = this.drop(owner), filler = this.endFiller(owner);
    if (spoke || filler) this.tell(filler);
  }
  /** Its short sound is over too; true: one was on. */
  private endFiller(owner: number): boolean { const on = this.fillerOwner === owner; if (on) this.fillerOwner = null; return on; }
  private tell(filler: boolean): void { try { this.options.ended?.({ speaking: this.leases.size > 0, filler }); } catch { /* a closed window has no mouth to stop */ } }
  private drop(owner: number): boolean {
    if (!this.leases.has(owner)) return false;
    (this.options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>)))(this.leases.get(owner));
    this.leases.delete(owner);
    return true;
  }
}

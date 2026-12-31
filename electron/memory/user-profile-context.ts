import type { ChatMessage } from '../../shared/foundation/chat';
import { UserProfileStore, type UserProfileOptions, type UserProfileView } from './user-profile';
import { isConversationOpening } from './diary/diary-data';
import type { BesideTurn } from './beside-profile';
import { selectProfileEntries } from './profile-relevance';

/** What of the shown profile a message is given (profile-relevance.ts); nothing while 「允许记录」 is off. */
export function selectUserProfileContext(view: UserProfileView, query: string): string[] { return view.enabled ? selectProfileEntries(view.entries, query) : []; }

/** Each lease belongs to one actual host request; cancellation is local evidence. */
export class UserProfileContext {
  private readonly requests = new Map<string, { cancel: () => boolean; finishes: boolean }>();
  private readonly beside = new Map<string, { turn: BesideTurn; cancel: () => boolean }>();
  private besideCount = 0;
  private cancellation = { requested: 0, localAbortAccepted: 0, failed: 0 };
  constructor(private readonly store: UserProfileStore) {}
  /**
   * `finishes` (her reply): the user deleting or rewriting one thing ends the lease, so nothing of the profile is read from then on, but does not stop what is
   * under way: she says her sentence to its end (only the user cutting in interrupts her, 2026-11-25). Everything else that ends a lease stops it as before.
   * `messages` (the request's history window): on a conversation's first user turn her recent diary rides along (L3).
   */
  begin(query: string, cancel: () => boolean, messages?: readonly ChatMessage[], options: { memes?: boolean; finishes?: boolean } = {}): string | null {
    try {
      const ids = selectUserProfileContext(this.store.view(), query);
      const diary = isConversationOpening(messages);
      if (!ids.length && !diary) return null;
      // 熟悉度: `memes` is the relationship's decision (default: from the first day; slowly warming: from "熟悉").
      const handle = this.store.createContext(ids, { diary, memes: options.memes === true });
      if (handle) this.requests.set(handle, { cancel, finishes: options.finishes === true });
      return handle;
    } catch { return null; }
  }
  /**
   * A turn said to someone else on stage (c637 R1): the same lease over HER profile (beside-profile.ts). `opening`: her conversation's first turn of the
   * user's. The desktop changing hands does not end it: it was never the desktop companion's.
   */
  beginBeside(turn: BesideTurn, query: string, cancel: () => boolean, options: { opening: boolean; memes: boolean }): string | null {
    try {
      if (!turn.choose(query, options)) return null;
      const handle = `beside-${++this.besideCount}`;
      this.beside.set(handle, { turn, cancel });
      return handle;
    } catch { return null; }
  }
  read(handle: string | null): string | null {
    const beside = handle ? this.beside.get(handle) : undefined;
    if (beside) { try { return beside.turn.context(); } catch { return null; } }
    if (!handle || !this.requests.has(handle)) return null;
    try { return this.store.readContext(handle); } catch { return null; }
  }
  release(handle: string | null): void {
    if (!handle) return;
    if (this.beside.delete(handle)) return;
    this.requests.delete(handle); this.store.releaseContext(handle);
  }
  /** `reason` as the store gives it; without one, everything ends. Someone else's lease ends with the switch, not with the desktop companion's page or place. */
  invalidate(reason?: Parameters<NonNullable<UserProfileOptions['onInvalidated']>>[0]): { requested: number; localAbortAccepted: number; failed: number } {
    const one = reason === 'edit' || reason === 'delete';
    const pending = [...this.requests.values()].filter(({ finishes }) => !(one && finishes)).map(({ cancel }) => cancel); this.requests.clear();
    if (reason !== 'scope' && !one) { for (const { cancel } of this.beside.values()) pending.push(cancel); this.beside.clear(); }
    const receipt = { requested: pending.length, localAbortAccepted: 0, failed: 0 };
    for (const cancel of pending) {
      try { if (cancel()) receipt.localAbortAccepted++; else receipt.failed++; }
      catch { receipt.failed++; }
    }
    this.cancellation = receipt;
    return { ...receipt }; // This does not prove a provider stopped or erased sent data.
  }
  get lastCancellation(): { requested: number; localAbortAccepted: number; failed: number } { return { ...this.cancellation }; }
}

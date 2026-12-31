// c637 R1 (docs/claude/2026-12-25-audit-c642-643-turn.md): what someone else on stage knows of the user. A profile, a diary and a plan list belong to one
// character each (docs/data-map.md: per character and connection), and UserProfileStore holds the one shown on the desktop. A turn said to someone else on
// stage reads and adds to HER files, never the desktop companion's: this is that one turn's view of them.
//  - The switch 「允许记录」 is the same one for every character (recording.json): off, there is no view, and one opened earlier gives nothing more.
//  - Her files are read and written in the store's own queue, so nothing here can overtake a deletion, a restore or a desktop switch.
//  - Deleted, restored or shown on the desktop meanwhile: the view is over (nothing is read from it, nothing is written back).
import type { UserProfileEntry, UserProfileScope } from './user-profile';
import { calendarTexts } from '../../shared/memory';
import type { UserDiaryEntry } from './diary/diary-data';
import { profileContextBody } from './profile-body';
import { selectProfileEntries } from './profile-relevance';
import { literalUserProfileCandidates } from './user-profile-reply';

export interface BesideStored { entries: readonly UserProfileEntry[]; diary?: readonly UserDiaryEntry[] }
export interface BesidePorts<S extends BesideStored> {
  scopeId(scope: UserProfileScope): string;
  /** The scope the desktop shows (or null): its own path is used for that one. */
  shown(): string | null;
  /** Whether the user's recording choice holds for this profile now. */
  on(stored: S): boolean;
  /** Counts the user's own turns of the switch: a view from before one is over. */
  epoch(): number;
  /** Her profile as stored (an empty one when she has none); throws when the file cannot be read. In the store's queue. */
  read(scopeId: string): Promise<S>;
  /** Reads again, applies the literal candidates and writes, as one step of the store's queue, only while `still` holds. */
  add(scopeId: string, input: { requestId: string; messageId: string; text: string }, candidates: readonly unknown[], still: (stored: S) => boolean): Promise<number>;
  /** Her plan list and look-backs are read into memory. */
  companions(scopeId: string): Promise<void>;
  /** Her look-backs' one line for a new conversation. */
  look(scopeId: string): string;
  now(): number;
}

export interface BesideTurn {
  readonly scopeId: string;
  /** What she knows for sure, for dates (I-059); null once the view is over. */
  texts(): readonly string[] | null;
  /** Chooses what of hers this message is given; true when there is something. */
  choose(query: string, options: { opening: boolean; memes: boolean }): boolean;
  /** The chosen data block, while the view holds. */
  context(): string | null;
  /** Her completed reply took the user's own literal words in: they are noted, in her profile. */
  remember(input: { requestId: string; text: string }): Promise<number>;
}

export class ProfileBeside<S extends BesideStored = BesideStored> {
  /** Each deletion or restore of a scope ends the views opened before it. */
  private readonly ended = new Map<string, number>();
  constructor(private readonly ports: BesidePorts<S>) {}

  end(scopeId: string): void { this.ended.set(scopeId, (this.ended.get(scopeId) ?? 0) + 1); }

  /** Null: 「允许记录」 is off, she is the one on the desktop, or her file cannot be read (then she is given nothing, never someone else's). */
  async open(scope: UserProfileScope): Promise<BesideTurn | null> {
    try {
      const scopeId = this.ports.scopeId(scope), epoch = this.ports.epoch(), mark = this.ended.get(scopeId) ?? 0;
      const stored = await this.ports.read(scopeId);
      const holds = (now: S = stored) => this.ports.on(now) && this.ports.epoch() === epoch && (this.ended.get(scopeId) ?? 0) === mark && this.ports.shown() !== scopeId;
      if (!holds()) return null;
      await this.ports.companions(scopeId);
      let body: string | null = null;
      return {
        scopeId,
        texts: () => holds() ? calendarTexts(stored.entries) : null,
        choose: (query, { opening, memes }) => {
          if (!holds()) return false;
          body = profileContextBody(stored, selectProfileEntries(stored.entries, query), { diary: opening, memes, now: this.ports.now(), look: () => this.ports.look(scopeId) }) || null;
          return body !== null;
        },
        context: () => holds() ? body : null,
        remember: async input => {
          const candidates = literalUserProfileCandidates(input.text);
          if (!candidates.length || !holds()) return 0;
          return this.ports.add(scopeId, { requestId: input.requestId, messageId: input.requestId, text: input.text }, candidates, holds);
        },
      };
    } catch { return null; }
  }
}

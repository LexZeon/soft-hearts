// I-303 point 4 (docs/claude/2026-12-30-knows-its-off.md): a name changed or taken back by hand is something she does not know: her opening lines only say what
// stands now, and the talk before it is full of the old one. Told once per character (electron/brain/switched-off/). In her relationship file only THAT it
// changed is kept (`renamed`), never the word: a name the user deleted is in the recycle bin and nowhere else. The word is known while the app runs.
// `heard`: reading aloud was on once while she answered, so she does not say she never had a voice. `sawScreen`: when a picture of the user's screen last
// really reached her; with sharing off she else says of what she did see that she made it up (4 of 10 lines in the real app). That time is written, and read
// from the file, only while 「允许记录」 is on: with it off it is known for as long as the app runs.
import type { RelationshipData } from '../../../shared/memory/relationship';
import type { RelationshipStore } from './store';

type Change = (data: RelationshipData) => RelationshipData;
export interface UntoldNames {
  readonly forUser: { readonly was: string | null; readonly now: string | null } | null;
  /** `was`: the names that are gone; null: not known any more which. */
  readonly forHer: { readonly was: readonly string[] | null; readonly now: readonly string[] } | null;
  /** The names as they stood then. */
  readonly then: { readonly user: string | null; readonly her: readonly string[] };
}
/** The names the user calls her: the table, or for older files just the one (host.ts herNicknameList). */
const herNames = (data: RelationshipData): string[] => data.herNicknames ?? (data.herNickname ? [data.herNickname] : []);

/** The file's `renamed` as it may be kept: two marks and nothing else. */
export function readRenamed(value: unknown): RelationshipData['renamed'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { user, her } = value as Record<string, unknown>;
  return user === true || her === true ? { ...(user === true ? { user: true as const } : {}), ...(her === true ? { her: true as const } : {}) } : undefined;
}
function marked(data: RelationshipData, user: boolean, her: boolean): RelationshipData {
  const { renamed: _was, ...rest } = data;
  return user || her ? { ...rest, renamed: { ...(user ? { user: true as const } : {}), ...(her ? { her: true as const } : {}) } } : rest;
}

export class NameNews {
  /** What she knew before the first change she has not been told of; an entry without a mark in the file means nothing. */
  private readonly knew = new Map<string, { user?: string; her?: string[] }>();
  private readonly screens = new Map<string, number>();
  constructor(private readonly store: Pick<RelationshipStore, 'peek' | 'update'>) {}

  /** `change` made by the user's hand, with the mark that she does not know of it. */
  byHand(characterId: string, change: Change): Change {
    return current => {
      const next = change(current), knew = { ...this.knew.get(characterId) };
      let user = current.renamed?.user === true, her = current.renamed?.her === true;
      if (!user && current.nickname && next.nickname !== current.nickname) { user = true; knew.user = current.nickname; }
      if (!her && herNames(current).some(name => !herNames(next).includes(name))) { her = true; knew.her = herNames(current); }
      if (user && knew.user !== undefined && knew.user === next.nickname) { user = false; delete knew.user; } // back as she knew it: nothing to tell, and the file is as it was
      if (her && knew.her && knew.her.every(name => herNames(next).includes(name))) { her = false; delete knew.her; }
      this.knew.set(characterId, knew);
      return marked(next, user, her);
    };
  }
  /** Something of hers found back from the bin. What it replaced is a change too; where it is not known what she knew (the app was closed since), nothing is left to tell. */
  back(characterId: string, change: Change, of: 'user' | 'her'): Change {
    return current => {
      const known = this.knew.get(characterId)?.[of] !== undefined, next = this.byHand(characterId, change)(current);
      return known || !current.renamed?.[of] ? next : marked(next, of === 'user' ? false : next.renamed?.user === true, of === 'her' ? false : next.renamed?.her === true);
    };
  }

  /** What she has not been told of, as it stands now; null: nothing (a name that is back as she knew it is nothing). */
  untold(characterId: string): UntoldNames | null {
    const data = this.store.peek(characterId), mark = data?.renamed;
    if (!data || !mark) return null;
    const knew = this.knew.get(characterId), left = herNames(data), gone = knew?.her?.filter(name => !left.includes(name));
    return { forUser: mark.user && (knew?.user === undefined || knew.user !== data.nickname) ? { was: knew?.user ?? null, now: data.nickname } : null,
      forHer: mark.her && (!gone || gone.length) ? { was: gone ?? null, now: left } : null, then: { user: data.nickname, her: left } };
  }
  /** Her reply to the turn that carried `told` is done. What changed again meanwhile stays to be told, from what she now knows. */
  told(characterId: string, { then }: UntoldNames): void {
    void this.store.update(characterId, current => {
      const left = herNames(current), user = current.renamed?.user === true && then.user !== null && current.nickname !== then.user;
      const her = current.renamed?.her === true && then.her.some(name => !left.includes(name));
      this.knew.set(characterId, { ...(user ? { user: then.user! } : {}), ...(her ? { her: [...then.her] } : {}) });
      return marked(current, user, her);
    }).catch(() => { /* told once more, at worst */ });
  }

  /** `recording`: 「允许记录」 is on, so the file is asked too. */
  lastScreen(characterId: string, recording: boolean): number | null { return this.screens.get(characterId) ?? (recording ? this.store.peek(characterId)?.sawScreen ?? null : null); }
  sawScreen(characterId: string, at: number, recording: boolean): void {
    this.screens.set(characterId, at);
    if (recording) void this.store.update(characterId, current => ({ ...current, sawScreen: at })).catch(() => { /* the next picture */ });
  }
  /** Her relationship is deleted: what was only known here goes too. */
  forget(characterId: string): void { this.knew.delete(characterId); this.screens.delete(characterId); }

  heardOnce(characterId: string): boolean { return this.store.peek(characterId)?.heard === true; }
  /** Written once. */
  heard(characterId: string): void {
    if (!this.heardOnce(characterId)) void this.store.update(characterId, current => ({ ...current, heard: true })).catch(() => { /* the next reply */ });
  }
}

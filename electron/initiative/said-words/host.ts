// I-309 状态原话, host side (docs/claude/2026-12-24-own-words-core.md): the user's own sentence, kept because she wrote an unseen mark in her reply to it, and put
// in front of her again whenever she answers or feels like speaking first. What it means, how long it holds and whether it is over is hers to read; nothing
// here keeps her from anything. Two things she writes herself have an effect on others: `ask=` (askHeld) and `beside` (beside).
//  - Only the user's own words to her can be kept: they are taken from the archive by the turn she answered (MemoryStore.userWords gives nothing for a
//    visitor's line, a line she began, one she only heard on the stage, or another character's chat).
//  - Every text is read from the archive each time. Gone, unreadable or another length than it was: that one is not shown, nothing is made up.
//  - 「允许记录」 off: nothing new is kept, and she is not told there is a mark for it. What she keeps already stays in front of her and can be let go: the
//    chat it points into is there as before, and the switch deletes no chat either.
//  - The words go into her own prompt and onto the user's own page. The journal gets closed words and counts.
import type { MemoryScope } from '../../../shared/memory';
import { pieceRange, sentenceRange, saidMarksIn, saidOwnText, saidTurnText, SAID_WORDS_KNOBS, wholeRange, type SaidJournalRow, type SaidPointer, type SaidRange, type SaidRow, type SaidView, type SaidWordsRequest } from '../../../shared/initiative/said-words';
import type { SaidWordsStore } from './store';

export interface SaidWordsPorts {
  /** The switch. */
  on(): boolean;
  /** 「允许记录」. */
  recording(): boolean;
  /** Something said at this time was said while 「允许记录」 was off (it came on again before her reply was done): it is not kept. */
  saidWhileOff?(at: number, until?: number): boolean;
  /** The archive's hash of a conversation scope (MemoryStore.noteScope). */
  scopeKey(scope: MemoryScope): string;
  /** The user's own words in a turn, or null (MemoryStore.userWords); throws while the archive cannot be read. */
  words(scopeKey: string, turnId: string): { readonly text: string; readonly at: number; readonly until?: number; readonly app?: true } | null;
  /** Whose chat a scope is, when known: a row that points into another character's (a damaged file) is not read. */
  owner?(scopeKey: string): string | null;
  /** Her card is an English one. */
  english(characterId: string): boolean;
  /** Whether the user is away from the computer; null when it is not known. */
  away?(): boolean | null;
  /** Someone other than the user is clearly at the computer now (I-135). */
  visitor?(): boolean;
  journal?(row: SaidJournalRow): void;
  clock?(): number;
}
/** Her completed reply to the user. `owner`: whose reply it is; `turnId`: the turn it answers, in the conversation `scope`. */
export interface SaidReply { readonly owner: string; readonly turnId: string; readonly scope: MemoryScope; /** Someone other than the user was talking. */ readonly visitor?: boolean }

const HOUR = 3_600_000;
/** Lists shown lately, per character: her done marks count in the list of the turn they answer. */
const TURNS_KEPT = 4;
const sameWords = (text: string) => text.replace(/\s+/gu, ' ').trim();
/** The sentence it stands in, and the piece itself when that is more than an end mark shorter. */
const shownOf = (text: string, piece: SaidRange): { words: string; piece?: string } => {
  const { from, to } = sentenceRange(text, piece), words = text.slice(from, to), part = text.slice(piece.from, piece.to), bare = (s: string) => s.replace(/[\s\p{P}]/gu, '');
  return bare(part) === bare(words) ? { words } : { words, piece: part };
};

export class SaidWordsHost {
  private readonly shown = new Map<string, { turn: string; ids: readonly string[] }[]>();
  /** She sits beside the user since then. In memory only: after a restart her body starts over, the words stay. */
  private readonly sitting = new Map<string, { id: string; since: number }>();
  constructor(readonly store: SaidWordsStore, private readonly ports: SaidWordsPorts) {}

  /**
   * What she reads in the turn `turnId` she is about to answer ('' with the switch off, or while the file has not been read: then nothing would be kept).
   * `scope`: the turn is in the archive already; when it is not the user speaking to her there (a visitor, a line she only heard), she reads nothing of
   * this: the marks of such a reply would not count, and what the user said is not a visitor's business. With 「允许记录」 off she reads nothing either:
   * its page says that quoting by itself stops then. What is kept stays on the user's page, to be struck.
   */
  turn(owner: string, turnId: string, scope?: MemoryScope): string {
    if (!this.told() || !owner) return '';
    void this.store.load();
    const said = scope && (scope.characterId !== owner ? null : this.ask(() => this.ports.words(this.ports.scopeKey(scope), turnId), null));
    if (!this.store.ready || said === null) return '';
    const items = this.items(owner);
    this.shown.set(owner, [...(this.shown.get(owner) ?? []).filter(one => one.turn !== turnId), { turn: turnId, ids: items.map(item => item.id) }].slice(-TURNS_KEPT));
    return saidTurnText(items, this.now(), { english: this.ask(() => this.ports.english(owner), false), keeps: !said?.app }); // a line the app wrote for the user (a picture alone) is not one to keep
  }

  /** What she reads before she decides to speak first ('' when she keeps nothing). */
  ownWords(characterId: string): string {
    if (!this.told() || !characterId || this.ask(() => this.ports.visitor?.() ?? false, false)) return ''; // what the user said is not a visitor's business
    void this.store.load();
    return saidOwnText(this.items(characterId), this.now(), { english: this.ask(() => this.ports.english(characterId), false), away: this.ask(() => this.ports.away?.() ?? null, null) });
  }
  /** Changes when something was taken away, or 「允许记录」 was switched: a line she is still thinking of with another number read words she no longer reads. */
  revision(characterId: string): number { return this.store.revision(characterId) * 2 + (this.recording() ? 0 : 1); }

  /** The marks of her completed reply (a stopped one's are not handed in). Returns whether something was kept. */
  take(marks: readonly string[] | undefined, reply: SaidReply): boolean {
    const { owner, turnId, scope } = reply;
    if (!marks?.length || !this.on() || !this.store.ready || reply.visitor || scope.characterId !== owner) return false;
    const now = this.now(), { keep, done } = saidMarksIn(marks, now);
    if (!keep && !done.length) return false;
    const key = this.ask(() => this.ports.scopeKey(scope), ''), said = this.ask(() => this.ports.words(key, turnId), null);
    if (!said) return false; // not the user's own words to her: nothing in this reply counts
    const listed = this.shown.get(owner)?.find(one => one.turn === turnId)?.ids ?? [];
    for (const which of done) if (listed[which - 1] && this.store.remove(owner, listed[which - 1]!)) this.journal(owner, 'done');
    const range = keep && !said.app && this.recording() && !this.ask(() => this.ports.saidWhileOff?.(said.at, said.until) ?? false, true) ? (keep.only ? pieceRange(said.text, keep.only) : null) ?? wholeRange(said.text) : null;
    if (!keep || !range) return false;
    // The same words said again, or the same turn kept again: one entry, with the new time.
    const words = sameWords(shownOf(said.text, range).words), before = this.store.list(owner).map(one => ({ id: one.id, words: this.wordsOf(one, owner)?.words ?? null, here: one.scope === key && one.turn === turnId }));
    const instead = new Set(before.filter(one => one.here || (one.words !== null && sameWords(one.words) === words)).map(one => one.id)), empty = new Set(before.filter(one => one.words === null).map(one => one.id));
    const sat = this.besideNow(owner) ? this.sitting.get(owner) : undefined;
    const result = this.store.add(owner, { scope: key, turn: turnId, ...range, of: said.text.length, at: said.at, kept: now, ...(keep.ask === null ? {} : { ask: keep.ask }) }, { instead, empty });
    if (!result) return false;
    if (keep.beside || (sat && instead.has(sat.id))) this.sitting.set(owner, { id: result.added.id, since: sat ? sat.since : now }); // still sitting there: since the same moment
    if (!before.some(one => one.here)) this.journal(owner, 'kept', keep.ask !== null); // a call: the same breath, answered twice, is one sentence
    for (let i = 0; i < result.left; i++) this.journal(owner, 'gave-way');
    return true;
  }

  /** The time she set herself has not come: the app does not ask her out of the blue whether she feels like reaching out. It stops nothing else. */
  askHeld(characterId: string): boolean {
    const now = this.now();
    return this.told() && this.store.list(characterId).some(one => one.ask !== undefined && one.ask > now && one.ask - now <= SAID_WORDS_KNOBS.askHours * HOUR && this.wordsOf(one, characterId) !== null);
  }
  /** She is sitting beside the user, since when; null when not (the words are gone, or it is over). */
  beside(characterId: string): { readonly since: number } | null {
    const sat = this.sitting.get(characterId);
    return this.told() && sat && this.besideNow(characterId) ? { since: sat.since } : null;
  }
  private besideNow(characterId: string): boolean {
    const id = this.sitting.get(characterId)?.id;
    return id !== undefined && this.store.list(characterId).some(one => one.id === id && this.wordsOf(one, characterId) !== null);
  }
  /** The computer's clock was moved (electron/mood/mood-clock.ts): she has sat there as long as before. What is kept has the archive's times and the hour she set: those stay. */
  clockMoved(by: number): void { for (const sat of this.sitting.values()) sat.since += by; }
  /** She got up for something else, or another character is there now. The words stay. */
  besideOver(characterId: string): void { this.sitting.delete(characterId); }

  /** The user's own page. */
  list(characterId: string): SaidView { return { on: this.on(), items: this.on() ? this.items(characterId) : [] }; }
  strike(characterId: string, id: string): SaidView {
    if (this.on() && this.store.remove(characterId, id)) this.journal(characterId, 'struck');
    return this.list(characterId);
  }

  /** The page's call: `strike` is a click on the page of the character shown now. */
  async pageCall(request: SaidWordsRequest, page: { characterId(): string | null; assertShown(page: unknown): void; settled(): Promise<void> | undefined }): Promise<SaidView> {
    if (request.strike === undefined) { await this.store.load(); await page.settled(); return this.list(page.characterId() ?? ''); }
    if (typeof request.strike !== 'string' || !request.strike) throw new Error('Invalid request.');
    page.assertShown(request.page);
    return this.strike(page.characterId() ?? '', request.strike);
  }

  /** The ones that read, newest first. */
  private items(characterId: string): SaidRow[] {
    return this.store.list(characterId).flatMap(one => { const words = this.wordsOf(one, characterId); return words === null ? [] : [{ id: one.id, at: one.at, ...words }]; }).reverse();
  }
  private wordsOf(one: SaidPointer, characterId: string): { words: string; piece?: string } | null {
    const whose = this.ask(() => this.ports.owner?.(one.scope) ?? null, null);
    if (whose !== null && whose !== characterId) return null;
    const said = this.ask(() => this.ports.words(one.scope, one.turn), null);
    // A spoken message only ever grows, by a new line (MemoryStore.extendOpenUser): what stood there still stands there.
    return said && (said.text.length === one.of || said.text[one.of] === '\n') ? shownOf(said.text, one) : null;
  }
  private journal(characterId: string, event: SaidJournalRow['event'], ask = false): void {
    try { this.ports.journal?.({ characterId, event, count: this.store.list(characterId).length, ...(ask ? { ask: true as const } : {}) }); } catch { /* never changes what she keeps */ }
  }
  private on(): boolean { return this.ask(() => this.ports.on() === true, false); }
  /** Whether what is kept is read at all. */
  private told(): boolean { return this.on() && this.recording(); }
  private recording(): boolean { return this.ask(() => this.ports.recording() === true, false); }
  private ask<T>(get: () => T, fallback: T): T { try { return get(); } catch { return fallback; } }
  private now(): number { return (this.ports.clock ?? Date.now)(); }
}

// I-309 状态原话: the one host and the questions the rest of the app asks it (docs/claude/2026-12-24-own-words-core.md, electron/initiative/said-words/README.md).
// brain-wiring.ts starts it once with her conversation (said-words-start-wiring.ts); before that, and with the switch off (早开的新功能 'said-words'), every
// answer here is "nothing", nothing is written and her prompt gets not one byte. Kept light on purpose (the chat, the call, her own openings, the page and
// the recycle bin read it). Nothing here runs on import. `file`: `<profile>/said-words.json` (the data map's row 'said-words').
import type { MemoryScope } from '../../shared/memory';
import { saidWordsOn, type SaidJournalRow, type SaidView, type SaidWordsRequest } from '../../shared/initiative/said-words';
import { SaidWordsHost, type SaidReply } from '../initiative/said-words/host';
import { SaidWordsStore } from '../initiative/said-words/store';
import type { HeldFile } from '../foundation/held-file';
import { readGone } from '../memory/read-gone';

export interface SaidWordsNeeds {
  /** Where the pointers are kept; null until the profile folder is known. */
  file(): string | null;
  memory: {
    noteScope(scope: MemoryScope): string;
    userWords(scopeKey: string, turnId: string): { readonly text: string; readonly at: number; readonly app?: true } | null;
    /** Whose a scope is, when the archive has learned it (MemoryStore.characterOfScope). */
    characterOfScope?(scopeKey: string): string | null;
    onTurnsRemoved(listener: (scopeKey: string, turnIds: readonly string[]) => void): void;
  };
  /** 「允许记录」 (UserProfileStore's switch). */
  recording(): boolean;
  saidWhileOff?(at: number, until?: number): boolean;
  english(characterId: string): boolean;
  away?(): boolean | null;
  visitor?(): boolean;
  /** Whose profile page it is: the character on the desktop. */
  current?(): string;
  journal?(row: SaidJournalRow): void;
  /** Something she kept was taken away: a line of her own she is still thinking of read it, and is dropped. */
  taken?(characterId: string): void;
  /** The switch, for a test; the app leaves it out. */
  on?(): boolean;
  clock?(): number;
}

let host: SaidWordsHost | null = null, current: (() => string) | undefined;

export function wireSaidWords(needs: SaidWordsNeeds): SaidWordsHost {
  current = needs.current;
  const on = needs.on ?? saidWordsOn;
  // Off: the file is neither read nor renamed. One already read is still written (a deleted chat leaves it).
  const store: SaidWordsStore = new SaidWordsStore(() => store.ready || on() ? needs.file() : null, { taken: id => { needs.taken?.(id); } });
  needs.memory.onTurnsRemoved((scope, turns) => { store.chatRemoved(scope, new Set(turns)); });
  host = new SaidWordsHost(store, {
    on, owner: key => needs.memory.characterOfScope?.(key) ?? null, recording: () => needs.recording(), saidWhileOff: (at, until) => needs.saidWhileOff?.(at, until) ?? false, english: id => needs.english(id), away: () => needs.away?.() ?? null, visitor: () => needs.visitor?.() ?? false,
    scopeKey: scope => needs.memory.noteScope(scope), words: (scope, turn) => needs.memory.userWords(scope, turn),
    ...(needs.journal ? { journal: needs.journal } : {}), ...(needs.clock ? { clock: needs.clock } : {}),
  });
  void store.load();
  return host;
}

const safe = <T>(get: () => T, fallback: T): T => { try { return get(); } catch { return fallback; } };
/** Her own line that read them: the one in the gate (thought of, or waiting to be shown), and the one she wrote ahead for a special day. */
export function dropOwnLine(gate: { cancel(reason: string): void } | null, day: { dropLine(): void } | null): void {
  gate?.cancel('words-gone');
  day?.dropLine();
}

/** The turn she is answering: its id and the conversation it is in. */
export interface SaidTurn { readonly id: string; readonly scope: MemoryScope }
/** What she reads in the turn she is about to answer. `turn.scope` left out: the words are in no archive yet (a call's line thought ahead at the user's pause). */
export function saidTurn(owner: string, turn: { readonly id: string; readonly scope?: MemoryScope }): string { return safe(() => host?.turn(owner, turn.id, turn.scope) ?? '', ''); }
/** What a spoken turn asks with: the user's turn when there is one; for a line thought ahead at the user's pause only whose list it is, and nobody's when somebody else is at the computer. */
export function spokenTurn(reply: SaidTurn | undefined, someoneElse: () => boolean, current: () => string): Partial<SaidTurn> & { readonly id: string; readonly owner: string | null } {
  return reply ? { ...reply, owner: reply.scope.characterId } : { id: 'early', owner: safe(() => (someoneElse() ? null : current()), null) };
}
/** What she reads before she speaks first (her own prompts, not the small judges'). */
export function saidForOwnWords(characterId: string): string { return safe(() => host?.ownWords(characterId) ?? '', ''); }
/** Compare before and after she thought of a line: another number means words it read are no longer kept, and the line is dropped. */
export function saidRevision(characterId: string): number { return safe(() => host?.revision(characterId) ?? 0, 0); }
/** The unseen marks of her completed reply to the user. */
export function takeSaid(marks: readonly string[] | undefined, reply: SaidReply): boolean { return safe(() => host?.take(marks, reply) ?? false, false); }
/** Her own `ask=` has not come yet: only "nothing is going on, she thought of the user by herself" waits for it. */
export function ownAskHeld(characterId: string): boolean { return safe(() => host?.askHeld(characterId) ?? false, false); }
export function besideNow(characterId: string): { readonly since: number } | null { return safe(() => host?.beside(characterId) ?? null, null); }
export function besideOver(characterId: string): void { safe(() => host?.besideOver(characterId), undefined); }
export function besideClockMoved(by: number): void { safe(() => host?.clockMoved(by), undefined); }
/** The user's own page (through the herAlarms call): what she keeps, and taking one away. */
export async function saidWordsCall(request: SaidWordsRequest, page: Omit<Parameters<SaidWordsHost['pageCall']>[1], 'characterId'>): Promise<SaidView> {
  const view = await host?.pageCall(request, { ...page, characterId: () => current?.() ?? null }) ?? { on: false, items: [] };
  if (request.strike !== undefined) readGone(current?.() ?? null); // crossed out: it leaves her chat process too
  return view;
}
export function saidList(characterId: string): SaidView { return safe(() => host?.list(characterId) ?? { on: false, items: [] }, { on: false, items: [] }); }
export function strikeSaid(characterId: string, id: string): SaidView { return safe(() => host?.strike(characterId, id) ?? { on: false, items: [] }, { on: false, items: [] }); }
/** Before the app quits (memory-cleanup-wiring.ts): what she kept or let go in the last moments is on the disk. */
export function saidStore(): SaidWordsStore | null { return host?.store ?? null; }
export async function flushSaid(): Promise<void> { await host?.store.flush(); }
/** For the recycle bin (recycle-in-step-wiring.ts); null while it is not running. */
export function saidHeld(): HeldFile | null { return host?.store.recyclable ?? null; }

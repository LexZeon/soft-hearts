/**
 * I-209 step 3: what the chat turn reads about whose turn it is, in one place (the chat handler names only `stageTurn`): who (the one you
 * clicked on stage, else the desktop companion), her card's persona, and whether the history handed to Claude is her own archive's.
 */
import { compileCharacterPersona } from '../../../shared/cards';
import { turnOwnerFor } from '../handed-line-gate';
import { ownHistory, ownerSettings } from './persona';
import type { OwnerReader } from './owners';
import { herUser } from './her-user';
import { unheardOf } from './unheard';
import { voiceSpeakerFor, type FaceChatPort } from '../../senses';

/** As many lines as the control window sends (shared/foundation/chat.ts keeps its list to 24). */
const SHORT_WINDOW = 24;
type Card = Parameters<typeof compileCharacterPersona>[0];

type Stage = { currentScope(): { characterId: string }; speechScopeOf(characterId?: string): string };
const standing = (companion: Stage, id: string): boolean => { try { companion.speechScopeOf(id); return true; } catch { return false; } };

/**
 * Whom each typed line is for: only the host chooses, when it is sent (T-2075-01), and a line that comes back into its box keeps it. null: that one
 * is no longer there, or nobody was (the middle of a change). Such a line is refused once and the user is told; its next try is for the one who is
 * there then, so no line is refused for good (docs/claude/2026-12-28-returned-line.md). The last 128 are kept: ids only, in memory.
 */
const LEDGER = 128, addressed = new Map<string, { who: string | null; claimed?: true }>();
const NOT_THEIRS = '这轮聊天所属的角色或对话已改变。这句还没发出去，再发一次就说给现在这位。';
export const stageTurn = Object.freeze({
  /** The page says which line it is about to send. `retry`: the line it handed back, sent again; `{ mixed }`: with words behind it that were written since. */
  announce(companion: Stage, sender: number, id: unknown, retry?: unknown): void {
    if (typeof id !== 'string' || !id || id.length > 128) return;
    const key = sender + ':' + id;
    if (addressed.has(key)) return;
    const here = ((): string | null => { try { const own = companion.currentScope().characterId; return turnOwnerFor(undefined) ?? own; } catch { return null; } })();
    let who = here;
    if (retry !== undefined) {
      const mixed = (retry as { mixed?: unknown } | null)?.mixed, old = sender + ':' + (mixed ?? retry), before = addressed.get(old);
      addressed.delete(old);
      if (!before) who = null;
      else if (before.who !== null) who = standing(companion, before.who) && (mixed === undefined || before.who === here) ? before.who : null;
    }
    if (addressed.size >= LEDGER) addressed.delete(addressed.keys().next().value!);
    addressed.set(key, { who });
  },
  receive(sender: number, value: unknown): string | null {
    const r = value as { id?: unknown; reserved?: boolean; line?: number } | null;
    if (!r?.reserved || r.line !== undefined) return turnOwnerFor(r?.line);
    const held = addressed.get(sender + ':' + r.id);
    if (!held?.who || held.claimed) throw new Error(NOT_THEIRS);
    held.claimed = true; // Keep the address after admission for a fresh retry id. This id cannot be received twice.
    return held.who;
  },
  /** The one it was for left while it waited at the door: the user has been told, so its next try is for the one who is there then. */
  refused(sender: number, value: unknown): void { const held = addressed.get(sender + ':' + (value as { id?: unknown } | null)?.id); if (held) held.who = null; },
  /** Whose turn: the one whose box the line came from (or, without a number, the one you clicked last); else `current`. */
  owner: (line: number | undefined, current: string | undefined): string | undefined => turnOwnerFor(line) ?? current,
  /**
   * What a line that waits at the door is for (../reply-ending.ts): the one it was sent to, on stage as she is now, and nobody else; without one, the
   * desktop companion in her conversation. null: she is gone. undefined: the desktop companion is being changed, when nobody's turn can begin (review c630 5).
   * A line sent to nobody in particular has no name to hold it to: caught in the middle of a change it reads as gone and returns to its box,
   * never to whoever comes next.
   */
  place: (companion: OwnerReader & { currentSpeechScope(): string }, to: string | null) => (): string | null | undefined => {
    if (to) try { companion.currentScope(); } catch { return undefined; }
    try { return to ? companion.speechScopeOf(to) : companion.currentSpeechScope(); } catch { return null; }
  },
  /**
   * A line for someone who is no longer on stage goes back to its box before anything of its turn runs, waiting at the door or not (null:
   * nothing to refuse). Review c633 7: let in, it stopped her voice and touched her mood before the turn found nobody to answer it.
   */
  left: (companion: OwnerReader & { currentSpeechScope(): string }, to: string | null): Promise<never> | null =>
    to && stageTurn.place(companion, to)() === null ? Promise.reject(new Error(NOT_THEIRS)) : null,
  /** What her turn is accepted under: the desktop companion's is the voice's speech scope; someone else's on stage her own ('' once she left). */
  scopeNow: (companion: { currentScope(): { characterId: string }; speechScopeOf(id?: string): string }, owner: string | undefined, own: () => string) => (): string => {
    if (!owner || owner === companion.currentScope().characterId) return own();
    try { return companion.speechScopeOf(owner); } catch { return ''; }
  },
  /** The message being answered, as her archive's window takes it: a visitor's carries the mark, as archived and voiced lines do (I-135). */
  said: (messages: readonly { content: string }[], visitor: boolean, createdAt: () => number | null | undefined) =>
    ({ content: messages.at(-1)?.content ?? '', createdAt, ...(visitor ? { speaker: 'visitor' as const } : {}) }),
  /** The settings copy with her own card's persona when the turn is someone else's (throws when her card cannot be read). */
  settings: <T extends { persona: string }>(settings: T, owner: string | undefined, current: string | undefined, card: (id: string) => Card): T =>
    ownerSettings(settings, owner, current, id => compileCharacterPersona(card(id))),
  /**
   * Her card, read when called. Someone else's on stage that no longer reads (deleted while she answers) stays as it was read: never the desktop
   * companion's in its place (c636). The desktop companion's own falls back to the active card, as before.
   */
  card: <C>(cards: { getCard(id: string): C; getActive(): C }, owner: string | undefined, current: string | undefined): (() => C) => {
    let read: { card: C } | null = null;
    return () => {
      try { return (read = { card: cards.getCard(owner!) }).card; }
      catch (error) { if (!owner || owner === current) return cards.getActive(); if (read) return read.card; throw error; }
    };
  },
  /** What she knows of the user, when it is not the desktop companion's turn (her-user.ts). */
  user: herUser,
  /** What an earlier turn taken for a visitor's kept back from her (unheard.ts). */
  unheard: unheardOf,
  /** The face check says now that someone other than the user sits there (I-135); read as a message comes in, before its photo is checked. */
  guest: (face: Pick<FaceChatPort, 'host'> | null | undefined): boolean => voiceSpeakerFor(face) === 'visitor',
  /**
   * What of the chat goes to Claude. `messages`: her own archive's window (`read`) wherever `ownHistory` asks for it. `short`: the few last lines, for a
   * refused reply asked again and for a call that follows. With others on stage the control window's list mixes who said what, so neither is ever that
   * list: a window that cannot be read leaves the message itself (c636).
   */
  window: <M>(input: { longChat: boolean; owner: string | undefined; current: string | undefined; onStage: (() => readonly string[]) | undefined; list: readonly M[];
    read(): readonly M[] | null }): { messages: M[]; short: M[] } => {
    const { owner, current, onStage } = input, list = [...input.list];
    if (!stageTurn.ownHistory(input.longChat, owner, current, onStage)) return { messages: list, short: list };
    const own = input.read(), mixed = stageTurn.ownHistory(false, owner, current, onStage);
    if (!mixed) return { messages: own ? [...own] : list, short: list };
    return own?.length ? { messages: [...own], short: own.slice(-SHORT_WINDOW) } : { messages: list.slice(-1), short: list.slice(-1) };
  },
  /** Whether the history comes from her own archive (with others on stage, or her turn), else the control window's list as before. */
  ownHistory: (longChat: boolean, owner: string | undefined, current: string | undefined, onStage: (() => readonly string[]) | undefined): boolean => {
    let others = 0;
    try { others = onStage?.().length ?? 0; } catch { others = 0; }
    return ownHistory(longChat, owner, current, others);
  },
});

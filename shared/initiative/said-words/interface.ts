// I-309 状态原话 (docs/claude/2026-12-24-own-words-core.md): something the user said to her that she wants to keep in front of her ("陪我待会儿，不用
// 说话"). She decides to keep it, with an unseen mark in her reply; the app never guesses it from words. What is kept is a pointer into the chat
// archive, never the words: they are read from the archive each time. Shapes only: no clock, no I/O.

/** One of her marks, read. `which`: the number in the list she was shown on that turn. */
export type SaidMark =
  | { readonly kind: 'keep'; /** The piece she copied (as written; it still has to be found in the user's words). */ readonly only: string | null;
      /** Until then the app does not ask whether she feels like reaching out. */ readonly ask: number | null; /** She sits beside the user, doing her own thing. */ readonly beside: boolean }
  | { readonly kind: 'done'; readonly which: number };

/** Where in the archive the words are: characters `from`..`to` (UTF-16, `to` not included) of the user's message of turn `turn` in the conversation scope `scope`. */
export interface SaidPointer {
  readonly id: string;
  /** The archive's own hash of the character and connection (MemoryStore.noteScope). */
  readonly scope: string;
  readonly turn: string;
  readonly from: number;
  readonly to: number;
  /** How long the whole message was: when it is another length now, the pointer no longer reads. */
  readonly of: number;
  /** When the user said it. */
  readonly at: number;
  /** When she kept it. */
  readonly kept: number;
  readonly ask?: number;
}

/**
 * What her prompt lines need of one: when, and the words exactly as archived. `piece`: the part of them she copied (`only=`), when it is less than the sentence:
 * the sentence it stands in is always there too, so a copied "talk about work" never stands alone where.
 */
export interface SaidShown { readonly at: number; readonly words: string; readonly piece?: string }
/** One row of the user's own page. */
export interface SaidRow extends SaidShown { readonly id: string }
export interface SaidView { readonly on: boolean; readonly items: readonly SaidRow[] }

/** The user's own page (it rides on the herAlarms call: the preload may not grow). `strike`: the one to take away; `page`: whose page it was clicked on. */
export type SaidWordsRequest = { readonly action: 'said-words'; readonly strike?: string; readonly page?: unknown };
export const isSaidWordsRequest = (value: unknown): value is SaidWordsRequest => !!value && typeof value === 'object' && (value as { action?: unknown }).action === 'said-words';

/** For the experience journal: closed words and counts, never a word of what was said. */
export interface SaidJournalRow {
  readonly characterId: string;
  /** done: she let it go; struck: the user did; gave-way: the oldest left because the list was full. */
  readonly event: 'kept' | 'done' | 'struck' | 'gave-way';
  /** How many she has now. */
  readonly count: number;
  /** She set a time until which she is not asked. */
  readonly ask?: true;
}

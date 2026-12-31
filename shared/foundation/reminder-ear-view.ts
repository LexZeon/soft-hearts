// I-317: what the chat page is told of what the app did with a sentence the small model read (the small line under her reply, with 「撤销」), and
// the one call that takes it back.

export interface EarView {
  readonly action: 'noted' | 'had' | 'skipped' | 'stopped' | 'changed' | 'restored' | 'none';
  readonly what: string;
  /** A repeating one. */
  readonly days?: readonly number[];
  readonly hour?: number;
  readonly minute?: number;
  /** A single one. */
  readonly dueAt?: number;
  /** Asked to repeat in a way the app cannot keep: only this once is noted. */
  readonly once?: boolean;
  /** A skip of one day that is not today: when that once would have come. */
  readonly on?: number;
  readonly ons?: readonly number[];
  readonly reason?: 'gone' | 'not-today' | 'not-that-day' | 'not-skipped' | 'past' | 'full' | 'unread';
}
export interface EarNote {
  readonly items: readonly EarView[];
  /** What is missing to note it ("没说几点"), or why the whole sentence was not read. */
  readonly ask?: string;
  readonly failed?: true;
  /** Read, and nothing came of it (she had said a line would say what did). */
  readonly nothing?: true;
  /** It reads as something forwarded: not taken as the user asking. */
  readonly quoted?: true;
  /** The user changed their mind in words: the step before was taken back. */
  readonly reverted?: true;
  /** Takes back what was done; absent when nothing was. */
  readonly undo?: string;
}
export type EarUndoRequest = { readonly action: 'ear-undo'; readonly token: string };

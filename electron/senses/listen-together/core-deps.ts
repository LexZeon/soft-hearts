// What ListenTogetherCore (./core.ts) keeps in its file, gives a chat turn, and is given from outside. Types and two constants.

import type { ListenKindView } from '../../../shared/senses/listen-kind';
import type { ListenNote, ListenSegment, ListenSegmentKind } from '../../../shared/senses/listen-together';
import type { NoteRequest } from '../../../shared/senses/listen-note';
import type { WatchTimelyKnobs } from '../../../shared/senses/watch-timely';
import type { Keyword } from '../../../shared/memory'; // a type only: nothing of the page is loaded
import type { Beside } from '../../../shared/behaviors/watch-together/interface';
import type { BesidePort } from './beside';
import type { NowItem } from './moved-on';

export interface ListenFile { version: 1; segments: ListenSegment[]; notes: ListenNote[]; deletedNotes: string[] }
export const emptyListenFile = (): ListenFile => ({ version: 1, segments: [], notes: [], deletedNotes: [] });

/** A chat turn's 一起听 block, and the same block as it may still go out (I-021 the late window, see ListenTogetherCore.askTurn). */
export interface ListenAskTurn {
  /** Put into the turn when it is composed ('' for an ordinary message). */
  readonly block: string;
  /** Read where the message is written: `persona` with the block as it may go out now; nothing taken back: `persona` itself. */
  current(persona: string): string;
  /** The block is written from beside the user (「一起看，像坐在旁边」 on): the perception line says it the same way. */
  readonly beside?: Beside;
}
export const NO_LISTEN_ASK: ListenAskTurn = Object.freeze({ block: '', current: (persona: string) => persona });

export type ListenCount = 'segment' | 'note' | 'note-local' | 'note-failed' | 'talk-dropped';

export interface ListenCoreDeps {
  kinds: { current(): ListenKindView };
  /** The active character; null while none. Segments and notes belong to the character they were heard with. */
  characterId(): string | null;
  /** The switch's words part is on (transcripts can arrive). When it goes off, open segments end. */
  listening(): boolean;
  /** One small-model call (haiku); its raw answer. Throwing or an invalid answer is simply no note. */
  note(request: NoteRequest, signal: AbortSignal): Promise<string>;
  save(file: ListenFile): Promise<void>;
  /** Optional local tempo for a pure-music note (the music-detection half may supply it). */
  tempo?(): 'fast' | 'medium' | 'slow' | null;
  /** A natural pause with a note worth mentioning (step 5). */
  pausePoint?(note: ListenNote, pause: 'ended' | 'paused'): void;
  /** The show goes on after a pause, or another one came on: what she was about to say about the pause is no longer so. */
  resumed?(): void;
  /** What the system says is on (memory only); null or absent: not known. */
  nowItem?(): NowItem | null;
  /** Another film or video came on: what was seen of the one before is not what came before this one. */
  newTitle?(): void;
  /** The control window's view changed. */
  changed?(): void;
  /** Categories and counts only (no text) for the experience record. */
  count?(category: ListenCount, kind: ListenSegmentKind): void;
  now?(): number;
  createId?(): string;
  /** I-047 knobs (tests); default WATCH_TIMELY_KNOBS. */
  watchKnobs?: Partial<WatchTimelyKnobs>;
  /** I-048: a transcribed piece of the computer's sound (memory only: the watch timeline's 'heard'). Told for every piece kept, waiting or talk. */
  heard?(text: string, at: number): void;
  /** The user cleared the raw text (or her memories): the watch timeline's heard lines go too. */
  heardCleared?(): void;
  /** Pieces kept as a show's or a song's turned out to be somebody talking: a summary written from them goes, and the keywords of the listen notes that went. Returns the ids of those summaries. */
  heardTaken?(characterId: string, ats: readonly number[], noteIds: readonly string[]): readonly string[] | void;
  /** I-048: the watch timeline as the block's material (a local read, never waits). null/absent: the I-047 block as before. */
  timeline?(character: string, options: { heard: boolean }): { text: string } | null;
  /** 「一起看，像坐在旁边」 (./beside.ts); null / absent: off, every block as before. */
  beside?(): BesidePort | null;
  /** I-089 item 4: what the system says is playing now, as a data block ('' when unknown). Asked only when the user is talking about what is playing. */
  nowPlaying?(beside?: boolean): string;
  /** I-049: what the keywords found for this user line, as a data block, and a check that nothing it shows has been forgotten since. */
  recall?(text: string, character: string): { text: string; still(): boolean } | null;
  /** I-049: a note was written and its writer also gave keywords (kept in the separate keyword index, never in the note). */
  keywords?(info: { characterId: string; noteId: string; at: number; keywords: readonly Keyword[] }): void;
}

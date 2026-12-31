/** What the reactions' host (host.ts) is given and what it tells: its options and the parts it speaks to. Types only. */
import type { MoodContext, MoodLabel, MoodValues } from '../../../shared/foundation/mood';
import type { ProactiveChatRow } from '../../../shared/foundation/proactive-context';
import type { ReactionTable } from '../../../shared/behaviors/reactions/choose';
import type { Dispositions } from '../../../shared/behaviors/reactions/dispositions';
import type { ReactionAsk, ReactionPerformer } from '../../../shared/behaviors/reactions/interface';
import type { ReactionKnobs } from '../../../shared/behaviors/reactions/knobs';
import type { ReactionQuiet } from '../../../shared/behaviors/reactions/quiet';
import type { JournalInput } from '../../../shared/memory';
import type { JudgedDanger, ElsewhereLine, SaidLine } from '../../../shared/safety';
import type { SenseId } from '../../../shared/senses';
import type { AddedWords } from './danger-watch';

export type ReactionJournalInput = Extract<JournalInput, { type: 'reaction' }>;

export interface ReactionTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
export type { ReactionQuiet };
/** The switch and today's counts (electron/mood/reactions/store.ts ReactionStore). */
export interface ReactionSwitchStore {
  readonly enabled: boolean; today(day: string): number; noteCall(day: string): number; chatsToday(day: string): number; noteChat(day: string): number;
}

/** The current character as the reactions see it: numbers, labels and her own card text; never the user's words. */
export interface ReactionNowSource {
  readonly characterId: string;
  readonly dispositions: Dispositions;
  readonly mood: MoodLabel;
  /** 心情 in words (MOOD_LABELS), for haiku's "此刻". */
  readonly moodWords: string;
  /** 困 in words ('' when awake). */
  readonly fatigue: string;
  readonly sleepy: boolean;
  readonly values: MoodValues | null;
  /** Her card's baselines and evidence.level (shared/foundation/mood-guide.ts: haiku reads each number against its baseline). */
  readonly baseline?: MoodValues | null;
  readonly evidence?: number;
  /** Her card's personality text (cut to knobs.personaChars in the prompt). */
  readonly persona: string;
  /** I-136: the mood values B (boredom) and M (longing), 0–100, and her sleep pressure A (0–1); the body path reads them directly. */
  readonly boredom?: number;
  readonly longing?: number;
  readonly A?: number | null;
}

/**
 * I-040 看一眼、听一下 (electron/senses/sense-router/host.ts): the senses question rides on this host's one haiku call per message. `block` is
 * read when the call's prompt is built (null: none this time); `answer` is told once per message: the senses haiku named (null: asked
 * but nothing usable), or `taken` false when no call carried the block (quiet, no quota, superseded before it was asked).
 */
export interface ReactionSensePort {
  block(id: string): string | null;
  answer(id: string, senses: readonly SenseId[] | null, taken: boolean): void;
}

/**
 * I-117 (electron/safety/wiring.ts): the closed danger field rides on the same call. Present: every call carries the 【安全】 block and
 * `answer` hears exactly once of each message: haiku's reading, or null (not read, whatever the reason), also when a newer message has taken her reactions over, and the
 * field is asked on its own where her reactions are not (danger-watch.ts). Absent: the call is exactly as before.
 */
export interface ReactionSafetyPort {
  /** Message `id` has come in at the door: it is as old as this, however long it waits there. Before all the others. */
  came?(id: string): void;
  /** Message `id` will be asked about soon, all of it, in these words; `answer` says how that ended. Not called when it is known already that it will not (off, no quota, no process ready, too long). */
  expect?(id: string, text: string, characterId: string): void;
  /** What was said a while before message `id` and must be in front of the judge when it reads it (a message with a word of danger that was let by, said to this character: what was said to another one is asked about apart, `MorePort.elsewhere`). Read when the prompt is built. */
  before?(id: string, characterId: string): readonly ProactiveChatRow[];
  answer(id: string, level: JudgedDanger | null): void;
  /** Nobody has read message `id` for half a minute; it is late, not lost: `answer` still comes, and counts (not-yet.ts). */
  late?(id: string): void;
  /** What the judge gets of message `id` whenever it is asked about it (the beginning of a long one). Called before `expect`. */
  gave?(id: string, text: string, characterId: string): void;
  /** I-313: how it has the words judged that were added to a message after 「我现在安全」 (`answer` hears of them by their own name). */
  added?(ask: (words: AddedWords) => void): void;
  /** How to have all of a message read once more. */
  reader?(reader: RereadPort): void;
  /** The reactions have been switched off: from here on nobody can be asked. */
  off?(): void;
  /** How to ask the second question about 「想死」 and nothing more. */
  more?(more: MorePort): void;
}
export interface HerLine { readonly text: string; readonly at: number }
/** Is there anything else in what the user said lately (more-ask.ts)? */
export interface MorePort {
  /** False: it cannot be asked now. Else `tell` is called once (null: no answer that reads), unless it is asked about `id` again meanwhile. */
  ask(id: string, lines: readonly SaidLine[], tell: (found: 'only' | 'more' | null) => void, /** Looked at as it begins: false, and it is not sent. */ wanted?: () => boolean): boolean;
  /** The same about the last of `lines`, which may go on from one said to another character ('only': there is no danger in it). */
  elsewhere?(id: string, lines: readonly ElsewhereLine[], tell: (found: 'only' | 'more' | null) => void, wanted?: () => boolean): boolean;
  /** The last thing the character in front said, and when; null: nothing, or it cannot be told. */
  herLine?(): HerLine | null;
  /** The user deleted these messages: they are not sent any more. */
  drop(ids: readonly string[]): void;
  /** Her reply to `id` has ended, whole or not: nothing waits for its first character. */
  over?(id: string): void;
}
/** All that a message has grown to, read once more for the danger in it alone (reread.ts). */
export interface RereadPort {
  /** False: it cannot be asked now, or is too long, or somebody else than `to` is in front by now; what was asked about it before that goes on. Else `tell` is called (null: it was not read), unless a longer text of the same message takes its place, or it is dropped. Where it has to wait long, null comes after half a minute and what is read later comes after that (reread.ts `LEAST_MS`).
   * Danger found in less of it is told as well, before the longest is asked about; true: that is enough, it need not be. */
  read(id: string, text: string, tell: (level: JudgedDanger | null) => boolean | void, to?: string): boolean;
  /** Some message is being asked about, or is to be. */
  readonly busy?: boolean;
  /** The user deleted these messages: what waits is not sent, and nothing is told. */
  drop(ids: readonly string[]): void;
}

export interface ReactionHostOptions {
  /** I-205: the recent-chat block for this call (electron/wiring/proactive-chat-wiring.ts, audience 'judge'); '' or absent: none. Read when the prompt is built. `except`: without the turn of this message. */
  recentChat?(except?: string): string;
  /** haiku's one short call (electron/mood/reactions/wiring.ts: the warm process when there is one, else quickLineWithClaude; its text). */
  ask: ReactionAsk;
  /** One call in a process of its own, whether or not one is ready (absent: what needs one is not asked). */
  askAlone?: ReactionAsk;
  /** The last thing she said to the user in the chat that is open (electron/wiring/proactive-chat-wiring.ts herLastLineFor). Only for the question of more-ask.ts `elsewhere`. */
  herLine?(): HerLine | null;
  /**
   * A warm haiku is ready (electron/initiative/inner-loop/warm-line.ts WarmLine.ready): its call costs no process start, so with
   * knobs.warmParallel (the default) it is asked knobs.startDelayMs after the message, beside her reply. Absent or not ready, or the knob off: after her first character.
   */
  warm?(): boolean;
  store: ReactionSwitchStore;
  now(): ReactionNowSource | null;
  /** The first reason not to react at all now (asleep, 自动表现 off) or not to ask haiku (hidden, Claude down, a test mood); null: go. */
  quiet(): ReactionQuiet | null;
  /** The first reason not to ask even about danger (shared/behaviors/reactions/quiet.ts dangerQuiet); absent: as `quiet`. */
  dangerQuiet?(): ReactionQuiet | null;
  /** The performers by key (electron/mood/reactions/performers.ts; tests inject their own). */
  performers: Readonly<Record<string, ReactionPerformer>>;
  /** MoodHost.lift: the mood numbers from haiku's answer (its share), added now. */
  lift(lift: { id: string; delta: Partial<MoodValues>; reason: string; context?: MoodContext }, characterId: string): void;
  /** 体验记录 (only categories, ids and numbers). `message`: the user message it was decided for (never written; null: a touch or a snack). */
  journal?(entry: ReactionJournalInput, message: string | null): void;
  /** I-040: the senses question on the same call (absent: the call is exactly as before). */
  senses?: ReactionSensePort;
  /** I-117: the danger field on the same call (absent: the call is exactly as before). */
  safety?: ReactionSafetyPort;
  /** The answer about a message, as it came, whether or not a reaction comes of it (I-312: electron/mood/wants-host.ts UserLow). */
  heard?(id: string, raw: string): void;
  /** The developer panel's line changed (coalesced to a later tick). */
  changed?(): void;
  table?: ReactionTable;
  knobs?: Partial<ReactionKnobs>;
  clock?: () => number;
  timers?: ReactionTimers;
  random?: () => number;
  localDate?(ms: number): string;
  id?(): string;
}

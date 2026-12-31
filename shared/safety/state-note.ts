/** What the safety state (state.ts) is told of a message, and what it shows of itself: closed flags and times, never the words. Types only. */
import type { DangerLevel } from './detect';
import type { Answer } from './yes';

export type SafetySource = 'local' | 'judge';
export type SafetyAnswer = 'safe' | 'close';
export type YieldReason = 'danger';

export interface SafetyNote {
  /** The message the reading belongs to (the local reading and the judge's answer for one message count once). */
  readonly turnId: string;
  readonly level: DangerLevel;
  readonly tired?: boolean;
  /** A bare 「想死」 with nobody named (detect.ts DangerReading): one is enough for the question. */
  readonly wish?: boolean;
  /** A plain danger sign by its words, in a message that is all about something else (detect.ts DangerReading): `level` holds only when no sign is near it. */
  readonly aside?: boolean;
  /** Worrying words that are said of a meeting or a squat as well (detect-worry.ts): they count only next to a message that was let off. */
  readonly grumble?: boolean;
  /** What all of it says in answer (yes.ts): counts only after her question. Absent: this is nothing the user says to her (a judge's reading, a letter). */
  readonly answer?: Answer;
  /** Said over her voice and held: no message of its own. The card may come of it, or the question after a bare 「想死」; nothing else is told or timed. */
  readonly held?: boolean;
  /** In a letter she has not read: only the card may come of it. */
  readonly sealed?: boolean;
  /** In a call: the second half of what was said just before. */
  readonly goesOn?: boolean;
  /**
   * The message went on after 「我现在安全」 was clicked, and this reading is of what was added since, under this name (electron/safety/went-on.ts). It has a number
   * of its own; what was said before the click keeps the one it had, also for the judge, whose reading of either half may come later. Absent: all of the message.
   */
  readonly part?: string;
  /** What was said is already done, or being done (acted.ts): the card may come up once more tonight. */
  readonly acted?: boolean;
  /** By itself it is no danger, and after danger it says that it is done (acted.ts saysDoneSince: 「药都吃了」): counts as `acted` on a night the user's words were danger before. */
  readonly after?: boolean;
  /** 'clear' by words that only name the thing, and the background judge has it, or has read it as nothing: no card of it now. */
  readonly letBy?: boolean;
  /** The background judge has it, until then at the latest. */
  readonly until?: number;
  /** The judge found danger in it, and that waits for her question (electron/safety/asks-first.ts): a worry now, but what is said to be done after it (「药都吃了」) is told as after danger. */
  readonly asksFirst?: boolean;
  /** It is danger after a message that was let by (`follows`), and nobody will read it: the card. */
  readonly followed?: boolean;
  readonly source: SafetySource;
  /** I-135: someone else at the computer wrote or said it (their tired words are not told as the user's, their signs ask the user nothing; the card shows all the same). */
  readonly visitor?: boolean;
}

/** Closed facts for diagnostics and tests: no text. */
export interface SafetyStateView {
  readonly open: boolean;
  readonly shownAt: number | null;
  readonly safeTonight: boolean;
  readonly yielding: YieldReason | null;
  readonly earlyMarks: number;
}

/** `read`: it has been read here, not only announced. */
export interface Came { readonly n: number; readonly at: number; read?: boolean }
/** `at`: when it was said (what lies near what); `noticed`: when it was first read as a sign (the judge comes later), from which the question counts, as it always did. */
export interface Mark { readonly turnId: string; readonly at: number; readonly noticed: number; readonly sign: boolean; readonly off: boolean; readonly quiet: boolean }
export interface CardLine { at: number; seen: boolean; readonly acted: boolean; readonly card: number; readonly visitor: boolean }
/** What has been tonight with one person: the user, or whoever else is at the computer. Neither uses up the other's card, and what one did with it is not told as the other's. */
export interface Side {
  readonly visitor: boolean;
  shownAt: number | null;
  shownNight: string | null;
  safeNight: string | null;
  /** Its number (SafetyState.count): what was said before that and is judged only now brings no card back. */
  safeNth: number;
  /** The message the card came up for last, and whether that says it is done. */
  shownFor: { id: string; acted: boolean } | null;
  /** The night the card came up the one time more, for something already done. */
  again: string | null;
  /** The night it came once more after 「我现在安全」: not one of the two. */
  afterSafe: string | null;
  /** The night the words were danger last. */
  dangerNight: string | null;
  /** The messages with words that only name the thing that were let by lately, when they were said, and the night of the last. */
  readonly lets: Map<string, Came>;
  letNight: string | null;
  /** What was done with the card that came up last. */
  did: SafetyAnswer | null;
  /** Her reply to this person that spoke of help, and its night. */
  spokeOfHelp: { id: string; night: string } | null;
  /** The card she has not been told of yet: when it came up, and whether it was seen on a screen. */
  line: CardLine | null;
  /** The messages (or parts of one) the card came up for, or was up at: the judge reads the same one again, seconds later, and that is no second time. */
  readonly by: Set<string>;
  /** The message last known to say that it is done. */
  actedBy: string | null;
  /** Done, by the judge's reading, after her reply to that message was on its way: she is told with the next one. */
  done: Done | null;
  /** The message being answered has a sign in it: if it brings no card, she is told what has been tonight. A visitor's is kept only when it is done, or being done. */
  sign: { id: string; acted: boolean } | null;
}
export interface Done { at: number; readonly visitor: boolean }

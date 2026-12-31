// I-188: what the moments host (host.ts) reads from the rest of the app, and the one line it writes to the journal.
import type { PresenceView } from '../../../shared/senses';
import type { CancelCompareRow } from '../../../shared/behaviors/alarms/interface';
import { type MomentKind, type MomentOutcome, type MomentWhy, type PoseMomentCandidate, type ScreenEvent, type ScreenMomentEvent } from '../../../shared/behaviors/moments/interface';
import { type MomentKnobs } from '../../../shared/behaviors/moments/knobs';
import type { MomentStateStore } from './state-store';
import type { ReminderStore } from './reminder-store';
import type { RepeatReminders } from './reminder-repeats';
import type { HerAlarms } from './alarms';
import type { StageAlarms } from './stage-alarms';
import type { WaitForAnswer } from './wait-answer';

/** One closed journal line (shared/initiative/journal-entries.ts 'moment'). */
export interface MomentJournalRow { characterId: string; kind: MomentKind; outcome: MomentOutcome; why?: MomentWhy; screen?: ScreenMomentEvent }

export interface MomentHostPorts {
  clock?(): number;
  random?(): number;
  createId?(): string;
  knobs?: MomentKnobs;
  characterId(): string | null;
  /** The desktop companion's name (who says the user's reminders), for the line told to someone else on stage. */
  deskName?(): string | null;
  /** Any character's name by id (null: gone). */
  nameOf?(characterId: string): string | null;
  /** She is holding words for this character to say when the user can be spoken to (the opening host's held intent). */
  heldWaiting?(characterId: string): boolean;
  /**
   * Someone other than the user is clearly at the computer now (I-135, the face check that is already on; off or unsure: false). Nothing of her own is
   * raised then and none of the user's things; the user's reminder still rings, without its words, and is said again with them to the user.
   */
  visitor?(): boolean;
  localMinute(wallMs: number): number;
  /** The inner loop's switch and 自动表现 on. */
  enabled(): boolean;
  /** Whether the reminder the user set may be said (switches.ts); absent: as `enabled`. */
  remindersEnabled?(): boolean;
  /** I-313: she is frightened for somebody, or was a moment ago (../serious.ts): none of these moments is hers to raise. What the user set or did is answered all the same. */
  serious?(): boolean;
  /** The user is typing (userInputUntil) or a chat turn is under way. */
  typing(): boolean;
  /** A voice call with her, or the presence judgment's meeting (a call on the computer). */
  call(): boolean;
  /** She is asleep (the inner loop's own reading). */
  asleep(): boolean;
  /** Her window is on screen (or she is out in Unbound and not covered). */
  visible(): boolean;
  presence(): PresenceView | null;
  /** Seconds since the last key or mouse input (null: not known: the 「知道你是不是在忙」 switch off). */
  idleSeconds(): number | null;
  lastInteractionAt(): number | null;
  /** The inner loop's rest-reminder night (innerLoopNightKey) and whether its one reminder was already spent. */
  nightKey(wallMs: number): string;
  restUsed(night: string): boolean;
  state: MomentStateStore;
  reminders?: ReminderStore;
  /** I-317: the repeating reminders (their next occurrence stands in `reminders`). */
  repeats?: RepeatReminders;
  /** One speech opportunity now: 'capped' (the welcome rules) or 'promise' (a reminder: only the hard state). True: the cue was made. */
  askSpeech(mode: 'capped' | 'promise'): boolean;
  /** #9: 一起看 is on (screen sharing and the dialogue, no 别看). Only then is a screen event read at all. */
  watching?(): boolean;
  /** #9: the frame describer's last event word for this character (null unless watching together). */
  screen?(characterId: string): { event: ScreenEvent; at: number; describedAt: number } | null;
  /** A film goes on that they watch together (known on this computer, no model call): only then does the user's own reminder not take still keys for nobody there. */
  filmPlaying?(characterId: string): boolean;
  /** #18: Unbound's reading (null: not in Unbound). */
  unbound?(): { unbound: boolean; fullscreen: boolean; unsure?: boolean } | null;
  /** #11: her fatigue phase is drowsy or falling asleep (not asleep). */
  drowsy?(): boolean;
  /** I-189: a fact the local pose watchers noticed (slumped, staring, sitting long); taking it counts it. Null: nothing now or sensing off. */
  pose?(now: number): PoseMomentCandidate | null;
  /** I-195: her own alarms (the switch on the user profile page; the store is the same file as the reminders). */
  alarms?: HerAlarms;
  /** The alarms of those on stage beside the desktop companion (stage-alarms.ts); it runs on this host's tick, behind this host's gate. */
  stageAlarms?: StageAlarms;
  /** I-195: the mood moments that happened lately (a kiss, a hug: objects, newest last); each object is read once. */
  closeMoments?(): readonly { readonly kind: string; readonly characterId?: string }[];
  /**
   * I-203: a kiss or a hug from her reply was interrupted (electron/unbound/close-cut.ts): its facts wait for ONE immediate turn. Taken only
   * while this host's gate is open (nobody typing, no chat turn under way, ...); `settled` says whether that turn happened.
   */
  closeCut?: { readonly waiting: boolean; take(characterId?: string): { id: number; line: string } | null; live(id: number): boolean; settled(id: number, happened: boolean): void };
  /**
   * I-247 (electron/initiative/her-folder/own.ts): a folder of her own. `ask` is the fact for the ask moment when its own floor allows it now
   * (lowest priority); `reply` the fact of the user's tap on her card (first, once); `live` says before each try whether it is still worth
   * saying; `ended` hears how it ended and, when her line was delivered, the line (only to see whether she asked; never kept).
   */
  ownFolder?: {
    ask(characterId: string, now: number): string | null;
    reply(characterId: string): string | null;
    live(kind: 'own-folder' | 'own-folder-reply', characterId: string): boolean;
    ended(kind: 'own-folder' | 'own-folder-reply', characterId: string, outcome: MomentOutcome, why: MomentWhy | undefined, said: string | undefined): void;
  };
  /** I-309: the card she is on reads English (the reminder list of the side-by-side). */
  english?(): boolean;
  /** I-309: the old way of taking a reminder away and her marks, side by side (numbers only). */
  compare?(row: CancelCompareRow): void;
  /** I-304: she waits for the user's answer (the switch on the user profile page); it runs on this host's tick. */
  waits?: WaitForAnswer;
  journal?(row: MomentJournalRow): void;
}

// 她的一天 (I-287 step 1a, docs/claude/2026-12-10-i287-step1a-pure-core.md): the types every file of this folder shares.
// Pure: no disk, no model, no clock. Times are epoch milliseconds passed in from outside; "local" means the HerDayCalendar the host passes.
import type { CardLanguage } from '../../foundation/character-card';
import type { HerLifeActivity } from '../../stage';

export type HerDayLanguage = CardLanguage;

/** What a local day looks like to this folder. The host builds one from Date (DST-safe); tests build one from a fixed offset. */
export interface HerDayCalendar {
  /** 'YYYY-MM-DD' of the local day containing `ms`. */
  dateKey(ms: number): string;
  /** Start (ms) of the local day containing `ms`. */
  dayStart(ms: number): number;
  /** Start (ms) of the local day after the one containing `ms`. */
  nextDayStart(ms: number): number;
  /** Minutes since local midnight (0..1439). */
  minuteOfDay(ms: number): number;
}

/** Why nobody saw her: the app was closed, she was hidden, the screen was locked, or the computer slept. */
export const UNSEEN_REASONS = ['closed', 'hidden', 'locked', 'sleep'] as const;
export type UnseenReason = typeof UNSEEN_REASONS[number];
export const isUnseenReason = (value: unknown): value is UnseenReason => typeof value === 'string' && (UNSEEN_REASONS as readonly string[]).includes(value);

export type HerDayBlock =
  | { kind: 'seen'; id: string; from: number; to: number; activity: HerLifeActivity }
  | { kind: 'with-you'; id: string; from: number; to: number; chats: number; pats: number; feeds: number }
  | { kind: 'unseen'; id: string; from: number; to: number; reason: UnseenReason };

/** Where an entry came from: the inner loop writing as she goes, the first call after she was away, her own words in a chat, the evening wrap-up. */
export const ENTRY_SOURCES = ['inner-loop', 'return', 'chat', 'evening'] as const;
export type HerDayEntrySource = typeof ENTRY_SOURCES[number];
export const isEntrySource = (value: unknown): value is HerDayEntrySource => typeof value === 'string' && (ENTRY_SOURCES as readonly string[]).includes(value);

/** What she says becomes of it: kept to herself, to tell the user later, or let go. (Same three words as shared/initiative/own-time.ts.) */
export const ENTRY_TELLS = ['private', 'for-you', 'let-go'] as const;
export type HerDayTell = typeof ENTRY_TELLS[number];
export const isEntryTell = (value: unknown): value is HerDayTell => typeof value === 'string' && (ENTRY_TELLS as readonly string[]).includes(value);

/** A new person, animal or place that an entry brings into her world (at most one a day). */
export interface HerDayAdd { kind: 'place' | 'being'; name: string; note: string }

export interface HerDayEntry {
  /** 'e1', 'e2' ... in the order they were accepted that day. */
  id: string;
  /** The id of the block it hangs on ('' for her own words in a chat or the evening that name no block). */
  block: string;
  at: number;
  text: string;
  source: HerDayEntrySource;
  keep: boolean;
  tell: HerDayTell;
  /** World-page item ids it uses (only ids that exist when it is accepted). */
  uses: string[];
  /** The new item it added to her world, as it was added (the item id is in `uses`). */
  adds?: HerDayAdd;
  /** When the user changed its words on the page (step 1i): the text is the user's, and nothing of hers writes over it. Absent: her own words. */
  edited?: number;
}

/** What the model hands back for one entry (before the local filter). */
export interface HerDayEntryDraft {
  text: string;
  block?: string;
  keep?: boolean;
  tell?: HerDayTell;
  uses?: string[];
  adds?: HerDayAdd;
  /** Her words about time she was off the screen (said-now.ts): the user was not there, whether or not a stretch is left to hang them on. */
  away?: boolean;
}

export interface HerDayRecord {
  /** Local date 'YYYY-MM-DD'. */
  date: string;
  blocks: HerDayBlock[];
  entries: HerDayEntry[];
  /** "接下来想做的" written at the evening wrap-up. */
  next: string[];
  /**
   * Where entries the user deleted were (step 1i), without their words: the id is not given again, the block is not offered to her again (she is not
   * asked about the same stretch twice). The entry itself is in the recycle bin. Absent: none deleted (older files).
   */
  removed?: HerDayRemoved[];
}

/** One entry the user deleted: its id and the block it hung on ('' for none). Never its words. */
export interface HerDayRemoved { id: string; block: string }

export const WORLD_KINDS = ['home', 'place', 'being', 'habit', 'like'] as const;
export type HerWorldKind = typeof WORLD_KINDS[number];
export const isWorldKind = (value: unknown): value is HerWorldKind => typeof value === 'string' && (WORLD_KINDS as readonly string[]).includes(value);
/** Who put it on the page: the card (generated), her (one new thing a day), or the user (edited or added; she never overwrites these). */
export const WORLD_BY = ['card', 'her', 'you'] as const;
export type HerWorldBy = typeof WORLD_BY[number];
export const isWorldBy = (value: unknown): value is HerWorldBy => typeof value === 'string' && (WORLD_BY as readonly string[]).includes(value);

export interface HerWorldItem {
  /** 'w1', 'w2' ... never reused. */
  id: string;
  kind: HerWorldKind;
  name: string;
  note: string;
  /** The local date it was added. */
  added: string;
  by: HerWorldBy;
}
/** `top`: the highest id number ever given on this page, so the id of an item the user removed is not given to a new one (an old entry may still name it). */
/**
 * `banned`: the expressions her card says she does not use (a model's list from her card, or the user's own; each is a word or a short phrase). The host adds
 * it to the card's forbidden expressions for the filter. `bannedBy` says whose list it is: the user's own list is never replaced by a regenerated page.
 * Both are absent on a page written before this field existed (read as no list).
 */
export interface HerWorldPage { items: HerWorldItem[]; top?: number; banned?: string[]; bannedBy?: 'card' | 'you' }

/** A span of time (ms), `from` < `to`. */
export interface Span { from: number; to: number }
export interface UnseenSpan extends Span { reason: UnseenReason }

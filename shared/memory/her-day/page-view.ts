// 她的一天 (I-287 step 1, the page): what the page for one character holds and what the control window may ask of the host. The read itself is
// electron/memory/her-day/page.ts (herDayPage: it writes nothing, calls no model); the page's own buttons go through electron/memory/her-day/page-actions.ts.
// Pure types and closed lists: no path, no key, no file name leaves the host (a file is named by its kind). The window gets what the page shows and nothing else.
import type { HerLifeActivity } from '../../stage';
import type { HerDayBlock, HerDayEntry, HerWorldItem, HerWorldKind, Span } from './types';

/** Her four files, by kind (the host's names for them never leave the host). */
export const HER_DAY_PAGE_FILE_KINDS = ['days', 'world', 'ledger', 'settings'] as const;
export type HerDayPageFileKind = typeof HER_DAY_PAGE_FILE_KINDS[number];
export type HerDayPageFileProblem = 'damaged' | 'too-large' | 'newer' | 'unreadable';

/**
 * Why her day is not being recorded for this character now, outermost first:
 * 'master-off' (the build's master switch), 'recording-off' / 'recording-unknown' (「允许记录」 off, or not readable now),
 * 'character-off' (her own switch, or her switch file cannot be read), 'files' (one of her days, ledger or switch files cannot be written).
 */
export type HerDayNotRecording = 'master-off' | 'recording-off' | 'recording-unknown' | 'character-off' | 'files';
export const HER_DAY_NOT_RECORDING: readonly HerDayNotRecording[] = ['master-off', 'recording-off', 'recording-unknown', 'character-off', 'files'];

export interface HerDayPageFile {
  kind: HerDayPageFileKind;
  /** Relative to the profile folder, '/'-separated (as the data map and the bin name it). The window never shows or uses it. */
  file: string;
  present: boolean;
  /** Null: nothing wrong. 'newer': written by a newer app (update the app; nothing is offered here). */
  problem: HerDayPageFileProblem | null;
  /** The file is not written to (her day stops for it). A damaged ledger is not: it is read as empty and written over (time it knew is a hole). */
  blocked: boolean;
  /** "重新开始" is offered: blocked, and not a newer app's. */
  startOver: boolean;
}

export interface HerDayPageBar {
  date: string;
  /** seen / with-you / unseen (with its reason), in time order, up to now. */
  blocks: HerDayBlock[];
  /** Time nobody knows about, within the day and up to now. */
  holes: Span[];
}

export interface HerDayPageStretch extends Span { id: string; kind: HerDayBlock['kind']; activity?: HerLifeActivity }

export interface HerDayPageDay {
  date: string;
  /** In the order they were accepted. `tell: 'private'` is one she keeps to herself; `edited` (when there) is when the user changed its words. */
  entries: HerDayEntry[];
  /** The stretches its entries hang on, so an entry is shown with the hours it is about (not the hour it was written) and with where she was then (`kind`, and on the screen what she was doing). */
  stretches: HerDayPageStretch[];
  /** "接下来想做的" from that evening. */
  next: string[];
}

export interface HerDayPageWorld {
  /** Each with `by`: 'card' (generated from her card), 'her' (one new thing of a day), 'you' (the user wrote or changed it). */
  items: HerWorldItem[];
  /** The expressions she does not say, and whose list it is (null: none yet). */
  banned: string[];
  bannedBy: 'card' | 'you' | null;
}

export interface HerDayPageWorldStatus {
  hasPage: boolean;
  /** Automatic calls today (counted on the disk) and the bound a day. The user's own "regenerate" is not counted. */
  triesToday: number;
  triesPerDay: number;
  /** Being written right now. */
  generating: boolean;
}

export interface HerDayPageSwitch { on: boolean; since: number | null }

export interface HerDayPage {
  characterId: string;
  switch: HerDayPageSwitch;
  recording: boolean;
  /** Empty when `recording`. */
  notRecording: HerDayNotRecording[];
  files: HerDayPageFile[];
  today: HerDayPageBar;
  /** Newest first. The ones she reads; the earlier ones too while `earlier.shown`. */
  days: HerDayPageDay[];
  /** The days she no longer reads (kept, never deleted by age): how many, whether they are among `days` now, and whether their file is near full or unreadable. */
  earlier: { count: number; shown: boolean; nearlyFull: boolean; unreadable: boolean };
  /** Null: no page yet, or her world file cannot be read (see `files`). */
  world: HerDayPageWorld | null;
  worldStatus: HerDayPageWorldStatus;
}

/** The longest words the page may send (characters): an entry's edit longer than `entry` is refused, never cut; a world item's name and note are cut to `name` and `note`. */
export interface HerDayPageLimits { entry: number; name: number; note: number }

/**
 * What the window gets: `shown` is false while the page is not for this build (then `page` is null and every change is refused). `rev` is the order in which the
 * host looked (one count for every view it makes, a higher one is newer; 0: before her day has started): a view can reach the window by three ways (an answer to a read,
 * the answer to a change, a push), and one that arrives after a newer one must not be drawn over it.
 */
export interface HerDayPageView { rev: number; shown: boolean; page: HerDayPage | null; limits: HerDayPageLimits }

/** What the user's own buttons ask for. Every one names the character, and the host checks every field before it does anything. */
export type HerDayChange =
  | { kind: 'switch'; characterId: string; on: boolean }
  | { kind: 'edit-entry'; characterId: string; date: string; entryId: string; text: string; expected: HerDayEntry }
  | { kind: 'delete-entry'; characterId: string; date: string; entryId: string; expected: HerDayEntry }
  | { kind: 'start-over'; characterId: string; file: HerDayPageFileKind }
  /** Show or fold away the days she no longer reads. Changes nothing of hers. */
  | { kind: 'earlier'; characterId: string; show: boolean }
  | { kind: 'world-set'; characterId: string; id?: string; item: HerWorldKind; name: string; note: string }
  | { kind: 'world-remove'; characterId: string; itemId: string }
  | { kind: 'banned'; characterId: string; list: string[] }
  | { kind: 'regenerate'; characterId: string };

export const HER_DAY_CHANGE_KINDS = ['switch', 'edit-entry', 'delete-entry', 'start-over', 'world-set', 'world-remove', 'banned', 'regenerate', 'earlier'] as const;

/** Why a change was not made: the host's closed words for her entries and files, the world writer's for "regenerate", and the page's own ('hidden', 'bad-request'). */
export type HerDayChangeWhy = 'off' | 'no-card' | 'no-day' | 'blocked' | 'unchanged' | 'too-long' | 'newer'
  | 'no-model' | 'busy' | 'bad-answer' | 'failed' | 'changed' | 'already' | 'refused'
  | 'hidden' | 'bad-request' | 'not-ready';

/**
 * The answer to a change: whether it was made, and the page as it is now (so the window shows the host's truth, not its own guess). `stored` is false when
 * the change is held in memory and the disk has not taken it yet (the next write carries it); the window then does not say "saved".
 */
export interface HerDayChangeResult {
  ok: boolean;
  why?: HerDayChangeWhy;
  stored?: boolean;
  view: HerDayPageView;
}

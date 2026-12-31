/**
 * What of her worry reaches the disk (I-313): with 「允许记录」 off nothing, not a word and not an id, in her mood's file or in the 体验记录 (`quietJournal`). She felt it all the same: in memory it stays as it was, and her numbers
 * go on (they are saved as ever and say nothing of why). mood-state.json did not ask that switch before; these four moments alone say that a night was a hard one.
 *   on           written like any moment, in words for how her heart is, never for what was said (shared/foundation/mood-moments.ts)
 *   off          not written; one that was written while it was on is taken out with the next write, and does not come back when it is on again
 *   not known    (the app is just starting) not written yet
 * Why she is jealous or curious (I-312), why she is hurt (I-263) and what her mood last came from are in her own words, but about what you said: with 「允许记录」 not on they stay in memory, and are not written
 * later either. That she is, how much, of what kind and since when goes into the file as ever; so does a reason that is one of the app's own fixed ones (`isFixedMoodReason`). Any other text counts as said by you.
 * Read back, the cause is '': whoever tells her why (mood-numbers-text, mood-situation, moodLightLine) leaves that half-sentence out. Tests: tests/wants-kept.test.ts, tests/hurt-kept.test.ts.
 * The 体验记录 has a switch of its own, and it writes how her mood moved, line by line: with 「允许记录」 not on, no line about her mood is made for as long as somebody is on her heart
 * (a lift with no reason, a label that turns to 「担心」, a jump in her numbers would tell it as well). Those lines are let go, not put by: turned on later, they are not made up for.
 * The marks are the ids of her moments, so whoever writes a mood asks here (MoodHost.saveMoodFile, the only one). Tests: tests/worry-review.test.ts, tests/worry-disk.test.ts.
 */
import { WORRY_MOMENTS } from '../../shared/foundation/mood-moments';
import type { MoodState } from '../../shared/foundation/mood';
import { isFixedMoodReason } from '../../shared/mood';
import type { MoodProfile } from './mood-file';

const OFF = 'unkept-', MARK = new RegExp(`^(moment-(?:${WORRY_MOMENTS.join('|')})-)(${OFF})?`, 'u');
const written = (id: string, on: boolean): boolean => { const mark = MARK.exec(id); return !mark || (on && !mark[2]); };

/** The mood as it may be written. The same object when there is nothing to leave out. */
function forDisk(state: MoodState, on: boolean): MoodState {
  const last = state.reason && !written(state.reason.eventId, on) ? null : state.reason, ids = state.recentEventIds.filter(id => written(id, on));
  const wants = state.wants && causeless(state.wants, on), hurt = state.hurt && causeless(state.hurt, on), reason = last && textless(last, on);
  if (reason === state.reason && ids.length === state.recentEventIds.length && wants === state.wants && hurt === state.hurt) return state;
  return { ...state, reason, recentEventIds: ids, ...(wants ? { wants } : {}), ...(hurt ? { hurt } : {}) };
}
/** Without why; the same object when that may be written. */
function causeless<T extends { cause: string; causeUnkept?: true }>(one: T, on: boolean): T {
  if (on && !one.causeUnkept) return one;
  const { causeUnkept: _mark, ...rest } = one;
  return { ...rest, cause: isFixedMoodReason(one.cause) ? one.cause : '' } as T;
}
type Reason = NonNullable<MoodState['reason']>;
function textless(reason: Reason, on: boolean): Reason {
  if (on && !reason.textUnkept) return reason;
  const { textUnkept: _mark, ...rest } = reason;
  return { ...rest, text: isFixedMoodReason(reason.text) ? reason.text : '' };
}
/** Not to be written any more, whatever the switch says later. */
function forget(state: MoodState): void {
  const id = (was: string) => was.replace(MARK, `$1${OFF}`);
  state.recentEventIds = state.recentEventIds.map(id);
  for (const sample of state.trend) sample.id = id(sample.id);
  if (state.reason) state.reason = { ...state.reason, eventId: id(state.reason.eventId), textUnkept: true };
  if (state.hurt) state.hurt = { ...state.hurt, causeUnkept: true };
  if (state.wants) state.wants = { ...state.wants, causeUnkept: true };
}

export class WorryKept {
  private read: () => boolean | null = () => null;
  private count = 0;
  /** `read`: 「允许记录」 now; null: not known yet. */
  from(read: () => boolean | null): void { this.read = read; }
  private now(): boolean | null { try { return this.read(); } catch { return null; } }
  /** May a line be written now that would tell of it? */
  get open(): boolean { return this.now() === true; }
  /** The end of the id of a moment that begins now (absent: the usual one). */
  key(at: number): string | undefined { return this.now() === true ? undefined : `${OFF}${at}-${++this.count}`; }
  /** The profiles as the file may have them. */
  file(profiles: ReadonlyMap<string, MoodProfile>): ReadonlyMap<string, MoodProfile> {
    const on = this.now();
    if (on === false) for (const { state } of profiles.values()) forget(state);
    return new Map([...profiles].map(([id, profile]) => [id, { ...profile, state: forDisk(profile.state, on === true) }]));
  }
}

/** The lines of the 体验记录 that say how her mood is, or moved. */
const OF_HER_MOOD: ReadonlySet<string> = new Set(['mood-event', 'mood-label', 'mood-snapshot', 'mood-book', 'mood-judge']);
interface Sink { record(input: { readonly type: string }): unknown; accepting?(): boolean }
/**
 * The journal as her mood's side writes to it: closed while `hushed`. `mood`: for whoever only writes of her mood (MoodJournal: it puts nothing by meanwhile,
 * and is shown no view of her, or a later line would say from what her mood came back); `all`: for the rest, where only the lines of her mood are left out.
 */
export function quietJournal<T extends Sink>(journal: T, hushed: () => boolean): { readonly mood: T; readonly all: T } {
  const quiet = () => { try { return hushed(); } catch { return true; } };
  const over = (more: Partial<Sink>): T => Object.assign(Object.create(journal) as T, more);
  const record = (input: { readonly type: string }) => OF_HER_MOOD.has(input.type) && quiet() ? undefined : journal.record(input);
  return { all: over({ record }), mood: over({ record, accepting: () => !quiet() && (journal.accepting?.() ?? true) }) };
}

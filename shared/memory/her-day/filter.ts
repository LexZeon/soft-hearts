// 她的一天: the local filter every entry she writes goes through (I-287 step 1a). No model. What does not pass is dropped, never repaired or
// filled in: one entry fewer is fine, one entry that breaks her is not (plan section 三).
//
// Rules this file holds (each has a test in tests/her-day-filter.test.ts and a mutation in scripts/dev/mutations/memory.json):
//  - empty, too long, a copy of one already there: dropped;
//  - wrong language for the card, a phrase the card forbids, a way of addressing the user the card does not use: dropped;
//  - it reads like a note to herself (the host passes the chat's own draft detector in, `looksLikeNote`): dropped;
//  - it is about a stretch nobody saw and has the user in it as somebody there, or says what the user did (user-presence.ts);
//  - it is about her time on the user's screen and puts her in her own world then (screen-place.ts): dropped;
//  - it names a world item id that is not on her page: dropped;
//  - more than knobs.day.worldAddsPerDay new people or places a day, or a new one that is not valid or clashes with a name on the page: dropped;
//  - an entry about the screen that hangs on no real block of that day, or an away entry on no real unseen block: dropped.
// Known gap, said plainly: a proper name that is not on her page ("遇到了小林") cannot be recognised at run time; only ids are checked.
// The names are judged by the script-day scoring (scripts/her-day), not here.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../behaviors/her-day/knobs';
import { cleanLine, fitsLine, inLanguage, squashText } from './text';
import { elsewhere } from './screen-place';
import { userPresent } from './user-presence';
import type { HerDayAdd, HerDayEntry, HerDayEntryDraft, HerDayEntrySource, HerDayLanguage, HerDayRecord, HerWorldPage } from './types';
import { isEntryTell } from './types';
import { addWorldItem } from './world';

export const DROP_REASONS = ['empty', 'too-long', 'duplicate', 'wrong-language', 'note-like', 'banned-phrase', 'bad-address', 'unknown-world-ref',
  'no-real-block', 'user-present', 'not-on-screen', 'bad-add', 'too-many-adds', 'too-many', 'over-limit',
  // Her words in a chat (said-now.ts, step 1g), before they reach this filter: not in her shown reply, the user's own words, over the day's count.
  'not-in-reply', 'echoes-user', 'over-day'] as const;
export type DropReason = typeof DROP_REASONS[number];

/**
 * Words people call the one they serve or love, which an entry about her own day has no use for unless the card calls the user that.
 * It is a net, not a list of what is allowed: a card that calls the user something else is judged by the scoring script. A word that is
 * the name of an item on her page (an animal called 宝宝) is not counted.
 */
export const ADDRESS_WORDS: Readonly<Record<HerDayLanguage, readonly string[]>> = {
  'zh-CN': ['主人', '亲爱的', '宝贝', '宝宝', '老公', '老婆', '夫君', '主上', '殿下', '小可爱'],
  en: ['darling', 'sweetheart', 'babe', 'my lord', 'my lady', 'my love', 'sweetie'],
};

export interface EntryFilterContext {
  language: HerDayLanguage;
  /** The card's forbidden expressions. */
  bannedPhrases: readonly string[];
  /** What the card calls the user (nicknames, "你"): addressing words that are among these pass. */
  addressTerms: readonly string[];
  /** The name she calls the user, when the app knows one (user-presence.ts). */
  userNames?: readonly string[];
  /** The chat's own "this reads like a note to herself" judgement (electron/brain/reply-draft-guard.ts: isChineseChatNote / isEnglishNote), passed in because shared code does not import the host. */
  looksLikeNote: (text: string) => boolean;
  /** When the entries are written. */
  at: number;
}

export interface AcceptInput {
  /** The day records the entries may land in (a return after several days has one per date). */
  records: readonly HerDayRecord[];
  world: HerWorldPage;
  drafts: readonly HerDayEntryDraft[];
  source: HerDayEntrySource;
  context: EntryFilterContext;
  /** The record a draft goes to when its block names no date (the day she is writing in). */
  defaultDate: string;
  /** At most this many entries in this call (the return plan's count). */
  limit?: number;
}
export interface Dropped { reason: DropReason; text: string }
export interface AcceptResult { records: HerDayRecord[]; world: HerWorldPage; kept: Array<{ date: string; entry: HerDayEntry }>; dropped: Dropped[] }

/** 'YYYY-MM-DD/u2200' (also '#' or ':' between) names a block of another day; a bare id means the default day. */
export function splitBlockRef(ref: string | undefined, defaultDate: string): { date: string; id: string } {
  const text = cleanLine(ref);
  const match = /^(\d{4}-\d{2}-\d{2})[\/#:](.+)$/u.exec(text);
  return match ? { date: match[1], id: match[2].trim() } : { date: defaultDate, id: text };
}

const nextEntryId = (record: HerDayRecord): string => {
  let max = 0;
  // An id the user deleted is not given again (step 1i: finding it back puts it in its own place).
  for (const entry of [...record.entries, ...(record.removed ?? [])]) { const n = Number(/^e(\d+)$/u.exec(entry.id)?.[1]); if (n > max) max = n; }
  return `e${max + 1}`;
};

/**
 * The first reason a text cannot be one of her entries for this card, or null (the checks that need nothing but the text).
 * `options.skipLength`: for her words in a chat, which the entry length limit does not apply to; every other check is the same one
 * (the scoring script scripts/her-day reuses this function so that its mechanical check and the app's filter cannot drift apart).
 */
export function textProblem(text: string, context: EntryFilterContext, world: HerWorldPage, knobs: HerDayKnobs = HER_DAY_KNOBS, options: { skipLength?: boolean } = {}): DropReason | null {
  const line = cleanLine(text);
  if (!line) return 'empty';
  if (!options.skipLength && !fitsLine(line, knobs.entry.charsZh, knobs.entry.charsEn)) return 'too-long'; // by the text itself, not by the card's language (text.ts lineMax)
  if (!inLanguage(line, context.language, knobs.day.languageSlack)) return 'wrong-language';
  if (context.looksLikeNote(line)) return 'note-like';
  const squashed = squashText(line);
  if (context.bannedPhrases.some(phrase => { const key = squashText(phrase); return key !== '' && squashed.includes(key); })) return 'banned-phrase';
  const allowed = [...context.addressTerms, ...world.items.map(item => item.name)].map(squashText).filter(Boolean);
  for (const word of ADDRESS_WORDS[context.language]) {
    const key = squashText(word);
    if (squashed.includes(key) && !allowed.some(term => term.includes(key))) return 'bad-address';
  }
  return null;
}

/**
 * The name of a new place or someone new holds one of the card's forbidden expressions (compared squashed, like every text). acceptEntries drops the
 * draft; the scoring script (scripts/her-day/lib/app-filter.ts) asks this same function, so the two cannot come to disagree.
 */
export function addNameBanned(name: string, bannedPhrases: readonly string[]): boolean {
  const squashed = squashText(cleanLine(name));
  return bannedPhrases.some(phrase => { const key = squashText(phrase); return key !== '' && squashed.includes(key); });
}

export function acceptEntries(input: AcceptInput, knobs: HerDayKnobs = HER_DAY_KNOBS): AcceptResult {
  const { context, source } = input;
  const records = new Map(input.records.map(r => [r.date, { ...r, entries: r.entries.slice() }]));
  let world = input.world;
  const kept: AcceptResult['kept'] = [], dropped: Dropped[] = [];
  const limit = input.limit ?? Infinity;

  for (const draft of input.drafts) {
    const text = cleanLine(draft?.text);
    const drop = (reason: DropReason) => { dropped.push({ reason, text }); };
    const problem = textProblem(text, context, world, knobs);
    if (problem) { drop(problem); continue; }
    if (kept.length >= limit) { drop('over-limit'); continue; }

    const ref = splitBlockRef(draft.block, input.defaultDate);
    const record = records.get(ref.date);
    if (!record) { drop('no-real-block'); continue; }
    if (record.entries.some(e => squashText(e.text) === squashText(text))) { drop('duplicate'); continue; }
    const block = ref.id ? record.blocks.find(b => b.id === ref.id) : undefined;
    // A stretch whose entry the user deleted is not written about again (step 1i): what she wrote there is the user's to find back, not hers to redo.
    if (block && record.removed?.some(mark => mark.block === block.id)) { drop('duplicate'); continue; }
    // Screen entries hang on a real stretch of screen time; away entries on a real unseen stretch; her own words in a chat may hang on nothing.
    if (source === 'inner-loop' ? block?.kind !== 'seen' : source === 'return' ? block?.kind !== 'unseen' : (ref.id !== '' && !block)) { drop('no-real-block'); continue; }

    // The time she was off the screen is hers: the user was not in it (user-presence.ts).
    if ((draft.away || block?.kind === 'unseen') && userPresent(text, { language: context.language, userNames: [...ADDRESS_WORDS[context.language], ...(context.userNames ?? [])],
      worldNames: world.items.map(item => item.name) })) { drop('user-present'); continue; }

    const uses = [...new Set((draft.uses ?? []).filter((id): id is string => typeof id === 'string'))];
    if (uses.some(id => !world.items.some(item => item.id === id))) { drop('unknown-world-ref'); continue; }

    // The time she was on the screen the user could see her there: a line that has her in her own world then is not true (screen-place.ts).
    if (block?.kind === 'seen' && elsewhere(text, { language: context.language, uses, world })) { drop('not-on-screen'); continue; }

    if (record.entries.length >= knobs.day.entriesPerDay) { drop('too-many'); continue; }
    if (source === 'inner-loop' && record.entries.filter(e => e.source === 'inner-loop').length >= knobs.day.seenPerDay) { drop('too-many'); continue; }

    let adds: HerDayAdd | undefined, added = null as ReturnType<typeof addWorldItem>['item'];
    if (draft.adds) {
      if (source === 'inner-loop' || block?.kind === 'seen') { drop('bad-add'); continue; }
      if (record.entries.filter(e => e.adds).length >= knobs.day.worldAddsPerDay) { drop('too-many-adds'); continue; }
      if (addNameBanned(draft.adds.name, context.bannedPhrases)) { drop('banned-phrase'); continue; }
      const result = addWorldItem(world, draft.adds, record.date, knobs);
      if (!result.item) { drop('bad-add'); continue; }
      world = result.page; added = result.item; adds = { kind: result.item.kind as 'place' | 'being', name: result.item.name, note: result.item.note };
    }

    const keepWanted = draft.keep === true;
    const keepNow = keepWanted && record.entries.filter(e => e.keep).length < knobs.day.keepPerDay;
    const entry: HerDayEntry = {
      id: nextEntryId(record), block: block?.id ?? '', at: context.at, text, source, keep: keepNow,
      tell: isEntryTell(draft.tell) ? draft.tell : 'private',
      uses: added ? [...uses, added.id] : uses,
      ...(adds ? { adds } : {}),
    };
    record.entries.push(entry);
    kept.push({ date: record.date, entry });
  }
  return { records: input.records.map(r => records.get(r.date) as HerDayRecord), world, kept, dropped };
}

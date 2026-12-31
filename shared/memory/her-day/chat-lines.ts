// 她的一天: the few lines that go into a chat turn (I-287 step 1a). Local string matching only (the way shared/memory/memory-notes/recall.ts does it):
// nothing here calls a model. The total is capped by knobs.chat.totalChars (three times that for an English card), so the chat prompt grows by a bounded, small amount (first-character time).
// Facts only: what she wrote down, what she planned, what her world has that this turn mentions. Whether to bring any of it up is hers.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../behaviors/her-day/knobs';
import { squashText } from './text';
import type { HerDayCalendar, HerDayEntry, HerDayLanguage, HerDayRecord, HerDayTell, HerWorldPage } from './types';
import { dayWords, entryWords } from './words';
import { worldItemLine } from './prompts';

const pick = <T>(language: HerDayLanguage, zh: T, en: T): T => (language === 'en' ? en : zh);
const TELL_ZH: Readonly<Record<HerDayTell, string>> = { private: '（她自己留着）', 'for-you': '（她想跟用户说）', 'let-go': '' } as const;
const TELL_EN: Readonly<Record<HerDayTell, string>> = { private: ' (she is keeping it to herself)', 'for-you': ' (she wants to tell the user)', 'let-go': '' } as const;

/** Her own words from a chat (step 1g) carry no choice of hers about telling (stored as the default, private): they are labelled by where they came from. */
const SAID_IN_CHAT = { zh: '（她在聊天里跟用户说过）', en: ' (she told the user in a chat)' } as const;
const toldInChat = (entry: HerDayEntry): boolean => entry.source === 'chat' && entry.tell === 'private';

function entryLine(entry: HerDayEntry, record: HerDayRecord, calendar: HerDayCalendar, language: HerDayLanguage): string {
  const note = toldInChat(entry) ? pick(language, SAID_IN_CHAT.zh, SAID_IN_CHAT.en) : pick(language, TELL_ZH, TELL_EN)[entry.tell];
  return `${entryWords(entry, record.blocks, calendar, language)}${note}`;
}

const HAN_RUN = /\p{Script=Han}{3,}/gu;
/** Pieces of a text a user message can share with it: every three Han characters in a row, and every Latin word of four letters or more (matching form). */
function tokens(text: string): string[] {
  const out = new Set<string>();
  for (const run of squashText(text).match(HAN_RUN) ?? []) for (let i = 0; i + 3 <= run.length; i++) out.add(run.slice(i, i + 3));
  for (const word of text.normalize('NFKC').toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u)) if (word.length >= 4 && !/\p{Script=Han}/u.test(word)) out.add(word);
  return [...out];
}
const mentions = (squashedQuery: string, name: string): boolean => {
  const key = squashText(name);
  return key !== '' && (/\p{Script=Han}/u.test(key) ? Array.from(key).length >= 2 : key.length >= 3) && squashedQuery.includes(key);
};

export interface ChatLinesInput {
  language: HerDayLanguage;
  calendar: HerDayCalendar;
  now: number;
  today: HerDayRecord | null;
  yesterday: HerDayRecord | null;
  /** Earlier records that may match what the user says (yesterday and today may be in it too: they are not shown twice). */
  older: readonly HerDayRecord[];
  /** The first chat turn of the local day (the host knows). */
  firstTurnToday: boolean;
  userText: string;
  world: HerWorldPage;
  /** timelineFactsText(...) of facts.ts, if the host wants it in this turn ('' or absent: none). */
  factsText?: string;
  /**
   * A stretch she was not on the user's screen that she has not written about yet (the host knows: timeline.ts gapsToWrite). Then, right after the
   * facts, one line that she was in her own world, and one more: the names on her world page (home, places, the people and animals she knows), at most knobs.chat.awayNames of them.
   * Only material, like every line here: what she says about that stretch is hers.
   */
  awayNames?: boolean;
}

const NAME_KINDS = ['home', 'place', 'being'] as const;
/** The names of her world for a stretch she was away ('' when the page has none of these kinds, or the knob is 0). */
export function worldNamesLine(world: HerWorldPage, language: HerDayLanguage, max: number): string {
  if (!(max > 0)) return '';
  const groups: Array<{ kind: typeof NAME_KINDS[number]; names: string[] }> = [];
  let left = Math.floor(max);
  for (const kind of NAME_KINDS) {
    const names = world.items.filter(item => item.kind === kind).map(item => item.name.trim()).filter(Boolean).slice(0, left);
    left -= names.length;
    if (names.length) groups.push({ kind, names });
  }
  if (!groups.length) return '';
  const label = (kind: typeof NAME_KINDS[number]) => language === 'en'
    ? { home: 'home', place: 'places', being: 'people and animals she knows' }[kind]
    : { home: '住处', place: '常去的地方', being: '认识的人和小动物' }[kind];
  return language === 'en'
    ? `Names in her own world (only material): ${groups.map(g => `${label(g.kind)}: ${g.names.join(', ')}`).join('; ')}`
    : `她自己世界里的名字（只是资料）：${groups.map(g => `${label(g.kind)} ${g.names.join('、')}`).join('；')}`;
}

/** The "her day" part of one chat turn; '' when there is nothing to say. */
export function herDayChatLines(input: ChatLinesInput, knobs: HerDayKnobs = HER_DAY_KNOBS): string {
  const { language, calendar } = input;
  const lines: string[] = [];
  const shown = new Set<string>();
  const key = (date: string, entry: HerDayEntry) => `${date}/${entry.id}`;
  const todayKey = input.today?.date ?? calendar.dateKey(input.now);
  const yesterdayKey = calendar.dateKey(calendar.dayStart(input.now) - 1);

  // Her timeline goes first: when the total is over the cap, whole lines go from the end, and this one line of facts is the last to go
  // (she knows her own timeline).
  if (input.factsText) lines.push(input.factsText);
  // When she was away and has not written about it (I-287, 2026-12-21): the fact that she was in her own world then, so that "nothing" is not her
  // answer in the chat and a night somewhere in her record later. Then the names of her world, what her own story of it can use.
  if (input.awayNames) lines.push(pick(language, '她不在用户屏幕上的那段时间里，她在自己的世界里过着。', "While she was not on the user's screen, she was living in her own world."));
  if (input.awayNames) { const names = worldNamesLine(input.world, language, knobs.chat.awayNames); if (names) lines.push(names); }
  if (input.today) {
    // slice(-0) would be the whole list: a knob of 0 means none. What she let go of is not brought into a chat, today's either.
    const recent = knobs.chat.recentToday > 0
      ? input.today.entries.filter(e => e.tell !== 'let-go').sort((a, b) => a.at - b.at).slice(-knobs.chat.recentToday) : [];
    if (recent.length) {
      lines.push(pick(language, '她今天到现在记下的事（只是资料）：', 'What she has written down so far today (only material):'));
      for (const entry of recent) { lines.push(entryLine(entry, input.today, calendar, language)); shown.add(key(todayKey, entry)); }
    }
  }
  if (input.firstTurnToday && input.yesterday) {
    // Yesterday's line is what she wrote down and the user has not heard. What she told the user in a chat ("发呆！发了大概四分钟") is no news the next
    // morning, however late in the day she said it; when the user's words touch it, it still comes back below.
    const pool = input.yesterday.entries.filter(e => e.tell !== 'let-go' && !toldInChat(e));
    const rank = (e: HerDayEntry) => (e.tell === 'for-you' ? 2 : 0) + (e.keep ? 1 : 0);
    const wish = pool.slice().sort((a, b) => rank(b) - rank(a) || b.at - a.at).slice(0, knobs.chat.yesterdayWish);
    if (wish.length) {
      // The heading only says where the line is from: the entry may be one she keeps to herself (its own note says so).
      lines.push(pick(language, '昨天她记下的：', 'From what she wrote down yesterday:'));
      for (const entry of wish) { lines.push(entryLine(entry, input.yesterday, calendar, language)); shown.add(key(input.yesterday.date, entry)); }
    }
    if (input.yesterday.next.length) lines.push(pick(language, `昨天她说今天想做：${input.yesterday.next.join('；')}`, `What she said yesterday she wanted to do today: ${input.yesterday.next.join('; ')}`));
  }

  // What this turn's words touch: older entries that share a run of words with them or use a world item they name, and the world items named.
  const squashed = squashText(input.userText ?? '');
  if (squashed) {
    const query = new Set(tokens(input.userText));
    const namedItems = input.world.items.filter(item => mentions(squashed, item.name));
    const namedIds = new Set(namedItems.map(item => item.id));
    const found: Array<{ score: number; at: number; line: string }> = [];
    for (const record of input.older) {
      for (const entry of record.entries) {
        if (shown.has(key(record.date, entry)) || entry.tell === 'let-go') continue;
        const score = tokens(entry.text).filter(t => query.has(t)).length + entry.uses.filter(id => namedIds.has(id)).length;
        if (score > 0) found.push({ score, at: entry.at, line: `${dayWords(record.date, todayKey, yesterdayKey, language)} ${entryLine(entry, record, calendar, language)}` });
      }
    }
    const picked = found.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, knobs.chat.worldLines);
    const items = namedItems.slice(0, Math.max(0, knobs.chat.worldLines - picked.length));
    if (picked.length || items.length) {
      lines.push(pick(language, '这一轮的话碰到的、她自己世界里的事：', 'What this message touches in her own world:'));
      for (const item of items) lines.push(worldItemLine(item, language));
      for (const row of picked) lines.push(row.line);
    }
  }
  // The knob counts Chinese characters; an English card's lines say the same in about three times as many (the evening prompt's rule, prompts.ts).
  // By the card's language on purpose: this bounds how much goes into the prompt (the frame of the lines is in that language), it never decides
  // whether a text of hers is kept. What decides that is measured by the text itself (text.ts lineMax).
  return capLines(lines, language === 'en' ? knobs.chat.totalChars * 3 : knobs.chat.totalChars);
}

/** Whole lines from the end go until the text fits; a first line that is alone and still too long is cut. */
function capLines(lines: string[], max: number): string {
  const kept = lines.slice();
  const size = () => Array.from(kept.join('\n')).length;
  while (kept.length > 1 && size() > max) kept.pop();
  while (kept.length > 1 && /[：:]$/u.test(kept[kept.length - 1])) kept.pop(); // a heading whose lines were cut
  const text = kept.join('\n');
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return max >= 2 ? chars.slice(0, max - 1).join('') + '…' : chars.slice(0, Math.max(0, max)).join('');
}

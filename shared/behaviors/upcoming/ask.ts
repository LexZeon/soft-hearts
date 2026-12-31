// P-001 steps 2 and 3: when a remembered plan's time has come, the pure rules for "may she ask, and what does she get to read". Plan:
// docs/claude/2026-11-05-p001-plans-plan.md section 3; record: docs/claude/2026-11-12-p001-steps-2-3.md. No clock, no I/O.
//
//  - step 2 (the user comes to her): ONE private line in that turn's context (askLine); she decides whether and how to ask;
//  - step 3 (she speaks first): the same plan becomes one of the loosen plan's topics (topicText), through the impulse -> regulation path.
// I-309: what she is handed is what happened, with no way of doing it and no "don't"; the user's own words reach her as
// they are and nothing here reads them for "别问". Never a guilt lever: the lines never say the user did not tell her, and
// a plan that sounds tender (loss, hospital, court, a layoff...) gets no opening at all in step 3.

import type { UpcomingKnobs } from './knobs';
import { UPCOMING_KNOBS } from './knobs';

/** Plans that may be heavy to be asked about (the profile's own sensitive-word list already keeps health, ids and secrets out of the list). Closed list. */
export const TENDER_PLAN = /分手|离婚|葬礼|追悼|告别|去世|复查|体检|手术|医院|看病|门诊|治疗|心理|开庭|官司|调解|裁员|辞退|被开|谈崩|挂科|补考|重考|成绩|结果出来|宣判|\b(?:funeral|surgery|hospital|clinic|court|layoff|breakup|divorce)\b/iu;

export const isTenderPlan = (what: string, said = ''): boolean => TENDER_PLAN.test(`${what} ${said}`);

/** Why she does not ask right now (null: she may). Closed values. */
export type AskHold = 'night' | 'asleep' | 'user-low' | 'she-hurt';

export interface AskFloorInput {
  /** The user's local hour, 0-23. */
  readonly hour: number;
  readonly asleep: boolean;
  /** The user's state she read (shared/senses/user-state.ts), or null. */
  readonly userState: string | null;
  /** She is still hurt about something (I-263, mood snapshot's `hurt`; absent or false: as before). */
  readonly sheHurt?: boolean;
}

/**
 * The floor for asking about a plan (both steps): the dead of night, her being asleep, the user low or irritated, or she herself still hurt
 * (the plan stays; she asks once it has passed, the user's own questions are not touched). Not knobs: the user's
 * well-being and her sleep. The late-night range is the plan's "凌晨 0 点到 6 点" (knobs.ask.nightFrom / nightTo, so it can be moved).
 */
export function askFloor(input: AskFloorInput, knobs: UpcomingKnobs = UPCOMING_KNOBS): AskHold | null {
  if (input.asleep) return 'asleep';
  const { nightFrom, nightTo } = knobs.ask;
  const hour = Number.isFinite(input.hour) ? input.hour : 12;
  if (nightFrom < nightTo ? hour >= nightFrom && hour < nightTo : hour >= nightFrom || hour < nightTo) return 'night';
  if (input.userState === 'low' || input.userState === 'annoyed') return 'user-low';
  if (input.sheHurt === true) return 'she-hurt';
  return null;
}

// What the user says counts as bringing the plan up first when it shares a distinctive pair of characters with the plan's short form.
const TIME_WORDS = /大后天|后天|明天|今天|今晚|昨天|早上|上午|中午|下午|晚上|傍晚|下周[一二三四五六日天]?|这周[一二三四五六日天]?|周[一二三四五六日天末]|下个月|[0-9零一二两三四五六七八九十]+\s*[点号日月天周]半?|几点|几号|\d{1,2}:\d{2}/gu;
const FILLER = new Set(Array.from('去要的了在和是有个我你他她它这那把给让就也还想会能吗呢吧啊跟与及或先再'));
const grams = (text: string): Set<string> => {
  const out = new Set<string>();
  const clean = text.normalize('NFKC').toLocaleLowerCase().replace(TIME_WORDS, ' ');
  for (const piece of clean.split(/[\s\p{P}\p{S}]+/u)) {
    const chars = Array.from(piece);
    if (/^[a-z0-9]+$/u.test(piece)) { if (chars.length >= 3) out.add(piece); continue; }
    for (let i = 0; i + 1 < chars.length; i++) if (!FILLER.has(chars[i]) && !FILLER.has(chars[i + 1])) out.add(chars[i] + chars[i + 1]);
  }
  return out;
};

/** The user's message touches this plan (so she does not ask: they already brought it up). Leans toward "yes": a missed ask is the safe side. */
export function mentionsPlan(userText: string, what: string): boolean {
  const mine = grams(userText);
  if (!mine.size) return false;
  for (const gram of grams(what)) if (mine.has(gram)) return true;
  return false;
}

/** A plan's words as she may read them in a private line: no quotes, line breaks or tags, bounded. */
const plain = (value: string, max: number): string => Array.from(value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>`「」"]/gu, ' ').replace(/\s+/gu, ' ').trim()).slice(0, max).join('');

export interface PlanWords { readonly what: string; readonly said: string; /** When it was noted (ms); absent: no date is written. */ readonly createdAt?: number }

/** The facts both doors hand her (I-309): the words, the day it was noted (which can be later than the day it was said), that the time has passed. */
function planFacts(plan: PlanWords, language: string): string {
  const what = plain(plan.what, 24), said = plain(plan.said, 16);
  const at = typeof plan.createdAt === 'number' && Number.isFinite(plan.createdAt) ? new Date(plan.createdAt) : null;
  if (language === 'en')
    return `The user said they had "${what}" (their words for when: ${said}${at ? `; noted on ${at.getMonth() + 1}/${at.getDate()}` : ''}). That time has passed, and they have not brought it up`;
  return `用户说过${said}有「${what}」${at ? `（${at.getMonth() + 1} 月 ${at.getDate()} 日记下的）` : ''}。那个时间过了，用户还没提起`;
}

/** Step 2: the one line in the turn's private context. */
export const askLine = (plan: PlanWords, language = 'zh-CN'): string => `${planFacts(plan, language)}${language === 'en' ? '.' : '。'}`;

/** Step 3: the text a "plan" topic carries (never offered for a tender plan: nothing is pushed out of the blue about those). */
export const topicText = (plan: PlanWords, language = 'zh-CN'): string => planFacts(plan, language);

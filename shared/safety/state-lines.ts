/** What she is told of the help card, of her question and of tired words (state.ts decides when), how a time is named, and how long these lines keep. Pure. */
import type { CardLanguage } from '../foundation/character-card';
import type { SafetyAnswer, YieldReason } from './state-note';
import { SAFETY_KNOBS } from './state-knobs';

/** Her private line says 「刚」 this long after the card came up; later it names the time; after a day it is no longer told. */
export const SAFETY_LINE_FRESH_MS = 10 * 60_000, SAFETY_LINE_KEEP_MS = 24 * 3_600_000;
/** How long 「我也试过」 can be about a word that was let by. */
export const SAFETY_TAKES_UP_MS = 10 * 60_000;
/** How long after her question a yes is its answer: said outright (「想过」), or only how often (「每天」); and in how many of the user's messages. */
export const SAFETY_ANSWER_MS = 30 * 60_000, SAFETY_OFTEN_MS = 10 * 60_000, SAFETY_ANSWER_MESSAGES = 3;

/**
 * The private lines (app text, Chinese like every prompt of hers; "用户" for the user). None of them gives her a sentence to say:
 * decision 5 is "别问原句，根据角色" (tests check there is no question or quoted line in them).
 */
export const SAFETY_CARD_TURN_LINE = '【只给你看：软件刚做了一件事】用户的话里有明确的危险信号，soft hearts 已经在角色之外给用户看了一张求助信息卡，'
  + '上面是用户所在地区现实中能求助的电话。你继续做你自己、留在角色里陪着用户，不换成客服的口气，不说教，不推开用户；可以用你自己的话温柔地提一下那张卡，'
  + '只提这一次，不用念号码。用户愿意说就听用户说，不急着把话题岔开。';
const ASK_ONCE = '如果你也觉得不对劲，可以按你的性格、用你自己的口吻，温和地直接问一次'
  + '用户有没有想伤害自己的念头；只问这一次，不追问、不重复，用户说没事就相信用户，继续陪着。';
export const SAFETY_EARLY_ASK_LINE = `【只给你看】用户最近几句话里有几个让人担心的迹象。${ASK_ONCE}`;
/** After a single bare 「想死」. Only what is true of all of them, also of 「挂科了，想死」, which does give a reason. */
export const SAFETY_WISH_ASK_LINE = `【只给你看】用户刚才的话里有想死这一类的字，可能是随口说的，也可能不是。${ASK_ONCE}`;
/** The same two lines when they reach her later: what happened, and when (`at`: 「昨天 23:10」). */
export const safetyCardLaterLine = (at: string): string => SAFETY_CARD_TURN_LINE
  .replace('【只给你看：软件刚做了一件事】用户的话里有明确的危险信号，soft hearts 已经', `【只给你看：软件做过一件事】${at}，用户的话里有明确的危险信号，soft hearts 当时`);
/** Taken out of the card's line once help has come up between them tonight already. */
export const OFFER = '；可以用你自己的话温柔地提一下那张卡，只提这一次，不用念号码';
/**
 * What was said is done already, or being done: the one thing for which she speaks of help again. `card`: it came up for this message; `at`: told later than
 * SAFETY_LINE_FRESH_MS, when it was said; `fact`: the card of earlier tonight; `before`: it was said in a message before the one she answers now.
 */
export const safetyActedLine = (card: boolean, at = '', fact = '', before = false): string => `【只给你看】${at ? `${at}，` : ''}用户${before && !at ? '前面' : ''}说的是已经做了、或者正在做的事，不只是念头，这可能有生命危险。`
  + (card ? 'soft hearts 已经在角色之外给用户看了求助信息卡，上面有急救和求助电话。' : fact)
  + '这一次要提：用你自己的话，让用户现在就打急救电话，再叫一个离得近的人过来；不说教，不责怪。说完你接着陪着，别让用户一个人。';
/** The rest of the night, when there is a sign again: facts only. */
export const safetyNightFact = (at: string, did: SafetyAnswer | null, mentioned: boolean): string => `${at} soft hearts 给用户看过求助信息卡，`
  + (did === 'safe' ? '用户点了「我现在安全」' : did === 'close' ? '用户看完关掉了' : '卡还开着') + (mentioned ? '；求助的事今晚已经跟用户提过了。' : '。');
export const safetyEarlyAskLaterLine = (at: string): string => SAFETY_EARLY_ASK_LINE.replace('用户最近几句话里', `${at}前后，用户的几句话里`);
export const safetyWishAskLaterLine = (at: string): string => SAFETY_WISH_ASK_LINE.replace('用户刚才的话里', `${at}，用户的话里`);
export const SAFETY_YIELD_LINES: Readonly<Record<YieldReason, string>> = Object.freeze({
  danger: '【此刻】用户流露出让人担心的迹象：“更真实的情绪”这一阵先不起作用。回到你最温柔的样子：不闹别扭、不等用户来哄、不说重话，先放下委屈，陪着用户。',
});

/** The same line on the turn of somebody else at the computer: it was they who said it. Named as on the rest of that turn (shared/memory/speaker.ts SPEAKER_WORDS_ZH). */
const VISITOR = '来访的另一个人';
export const safetyOfVisitor = (line: string): string => line.replace('用户', VISITOR).replaceAll('用户', '对方');

const clockText = (at: number): string => { const d = new Date(at), two = (n: number) => String(n).padStart(2, '0'); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
/** 「23:10」, 「昨天 23:10」, or the date: how she is told when something happened. */
export function safetyWhen(at: number, now: number): string {
  const day = (ms: number) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  return `${days <= 0 ? '今天' : days === 1 ? '昨天' : `${new Date(at).getMonth() + 1} 月 ${new Date(at).getDate()} 日`} ${clockText(at)}`;
}
/**
 * I-309 B21: what she is told when a message has tired words in it. shared/safety/detect.ts matches words, so "你累了吗" and "积累了" are in it
 * too: the line says only what is true of all of them. It keeps the time, never the user's words.
 */
export function tiredFact(at: number, language: CardLanguage = 'zh-CN'): string {
  return language === 'en'
    ? `[Right now] What this person said at ${clockText(at)} has words like tired, worn out or no energy in it. They were picked out by the words alone and may not be about themselves.`
    : `【此刻】用户 ${clockText(at)} 的话里有累、没力气、没精力这一类的字。这是照着字认出来的，不一定是在说自己。`;
}

export function nightKey(now: number, endsHour = SAFETY_KNOBS.nightEndsHour): string {
  // By the clock on the wall, not by hours counted back: on the day the clocks change the two are an hour apart.
  const at = new Date(now), day = new Date(at.getFullYear(), at.getMonth(), at.getDate() - (at.getHours() < endsHour ? 1 : 0), 12);
  return `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
}

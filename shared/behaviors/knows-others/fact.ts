/**
 * The one sentence: with whom, which part of which day, roughly how long. A fact and nothing else: not what was said, not how it was, not what
 * to make of it. Pure: it gets names and times, there is nothing else it could say.
 */
import { cardTextLanguage } from '../../foundation/card-language';
import { cardLanguageOf } from '../../foundation/character-card';
import { nameInPrompt } from '../../foundation/name-in-prompt';
import { KNOWS_OTHERS_KNOBS as K } from './knobs';

export type FactLanguage = 'zh-CN' | 'en' | 'ja';
/** What she reads it in: her card's language, or the language a card that names none is written in. */
export function factLanguage(card: object | null | undefined): FactLanguage {
  if (cardLanguageOf(card) === 'en') return 'en';
  return (card as { language?: unknown } | null | undefined)?.language !== 'zh-CN' && cardTextLanguage(card) === 'ja' ? 'ja' : 'zh-CN';
}

/** One line of the user's to the other one. `known` false: it must not be told of (a guest's, said while recording or this was off, she heard it): it is no part of a stretch, and ends one. */
export interface OtherLine { readonly at: number; readonly until: number; readonly known: boolean }
export interface OtherTalk { readonly name: string; readonly lines: readonly OtherLine[]; readonly elsewhere?: readonly number[] }
/** `spent`: of that time, what was with this one. */
export interface Stretch { readonly from: number; readonly until: number; readonly spent: number }

/**
 * The last stretch worth telling of (enough lines, not over for too long); null: none. `lines`: in order. `elsewhere`: when the user said something to anyone
 * else, in order: going there and back again does not end the stretch (on the stage they take turns), but that time is not this one's.
 */
export function lastStretch(lines: readonly OtherLine[], now: number, elsewhere: readonly number[] = []): Stretch | null {
  let best: Stretch | null = null, from = 0, until = 0, count = 0, last = 0, spent = 0;
  const close = () => { if (count >= K.lines && now - until <= K.oldMs) best = { from, until, spent: spent + until - last }; count = 0; };
  for (const line of lines) {
    if (!line.known || line.at > now) { close(); continue; }
    if (count && line.at - until > K.pauseMs) close();
    if (!count) { from = last = until = line.at; spent = 0; }
    const left = elsewhere.find(at => at > last && at < line.at);
    spent += (left === undefined ? line.at : Math.min(left, until + K.turnMs)) - last;
    last = line.at;
    until = Math.min(now, Math.max(until, line.until)); count++;
  }
  close();
  return best;
}

/** [until this hour, zh, en today, en yesterday, ja] by the wall clock. */
const PARTS: readonly (readonly [number, string, string, string, string])[] = [
  [5, '凌晨', 'In the small hours today', 'In the small hours of yesterday', '未明'], [9, '早上', 'This morning', 'Yesterday morning', '朝'], [12, '上午', 'This morning', 'Yesterday morning', '午前'],
  [13, '中午', 'Around noon today', 'Around noon yesterday', '昼'], [18, '下午', 'This afternoon', 'Yesterday afternoon', '午後'], [24, '晚上', 'This evening', 'Yesterday evening', '夜'],
];
const dayOf = (at: number) => { const d = new Date(at); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000; };
function when({ from, until }: Stretch, now: number, language: FactLanguage): string {
  const at = dayOf(now) - dayOf(from) > 1 ? until : from, today = dayOf(at) === dayOf(now), part = PARTS.find(([before]) => new Date(at).getHours() < before)!;
  return language === 'en' ? part[today ? 2 : 3] : language === 'ja' ? `${today ? '今日' : '昨日'}の${part[4]}` : (today ? '今天' : '昨天') + part[1];
}

const ZH = ['', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十'], EN = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** Roughly: tens of minutes up to an hour, half hours up to three, whole hours after. */
export function howLong(ms: number, language: FactLanguage): string {
  const zh = language === 'zh-CN', en = language === 'en';
  if (ms < K.fewMs) return zh ? '几分钟' : en ? 'a few minutes' : '数分';
  const minutes = Math.round(ms / 600_000) * 10;
  if (minutes < 60) return minutes === 30 ? zh ? '大约半小时' : en ? 'about half an hour' : '30分ほど'
    : zh ? `大约${minutes === 10 ? '' : ZH[minutes / 10].replace('两', '二')}十分钟` : en ? `about ${minutes} minutes` : `${minutes}分ほど`;
  const halves = Math.round(ms / 1_800_000), hours = halves <= 6 ? Math.floor(halves / 2) : Math.round(ms / 3_600_000), half = halves <= 6 && halves % 2 === 1;
  if (zh) return `大约${ZH[hours] ?? hours}个${half ? '半' : ''}小时`.replace(/^大约(.+)个小时$/u, '大约$1小时');
  if (!en) return `${hours}時間${half ? '半' : ''}ほど`;
  return hours === 1 ? half ? 'about an hour and a half' : 'about an hour' : `about ${EN[hours] ?? hours}${half ? ' and a half' : ''} hours`;
}

/** Latin letters keep a space from the Chinese or Japanese beside them. */
const spaced = (name: string) => (/^[\p{Script=Latin}\d]/u.test(name) ? ' ' : '') + name + (/[\p{Script=Latin}\d.]$/u.test(name) ? ' ' : '');

/** Of whom there is something to tell. */
export const worthTelling = <T extends OtherTalk>(others: readonly T[], now: number): T[] => others.filter(({ name, lines, elsewhere }) => nameInPrompt(name) && lastStretch(lines, now, elsewhere));
/** '' when there is nothing to tell. In the order it happened. */
export function othersFact(others: readonly OtherTalk[], now: number, language: FactLanguage): string {
  const told = worthTelling(others, now).map(({ name, lines, elsewhere }) => ({ name: nameInPrompt(name), stretch: lastStretch(lines, now, elsewhere)! }))
    .sort((a, b) => a.stretch.from - b.stretch.from).slice(-K.others);
  let before = '';
  const said = told.map(({ name, stretch }) => {
    const time = when(stretch, now, language), long = howLong(stretch.spent, language), again = time === before;
    before = time;
    if (language === 'en') return `${again ? 'The' : `${time}, the`} user talked with ${name} for ${long}.`;
    return (again ? '' : time + (language === 'ja' ? '、' : '，')) + (language === 'ja' ? `ユーザーは${spaced(name)}と${long}話していた` : `用户和${spaced(name)}聊了${long}`);
  });
  return !said.length ? '' : language === 'en' ? said.join(' ') : language === 'ja' ? said.join('。') + '。' : said.join('；') + '。';
}

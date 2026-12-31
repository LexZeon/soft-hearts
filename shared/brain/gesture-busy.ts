// 体验记录 her-gesture: why the stage answered `busy` (2026-11-26, docs/claude/2026-11-26-preview-does-not-act.md). The stage's note is a plain
// sentence (HER_ACTION_DETAILS); the journal keeps only a word from this closed list, never the sentence's free text and never a word of chat.
import { HER_ACTION_DETAILS, type HerActionHow } from '../actions';

/** 2026-11-26: how her action went when it met a running show (shared/foundation/her-action-how.ts): the word and, when it waited, how long. Absent: direct. */
export interface GestureHow { how: HerActionHow; waitedMs?: number }
/** The journal's plain words for each. */
export const GESTURE_HOW_WORDS: Readonly<Record<HerActionHow, string>> = {
  'with-show': '和演出同时开始的', waited: '等演出结束后开始的', timeout: '等了最久也没轮到，没做', dropped: '等的时候被顶替或作废了，没做',
  'after-hand': '等手从前一个动作里放下后开始的', 'after-words': '等她这句话出来后开始的',
};

export const GESTURE_BUSY_WHYS = ['hidden', 'touched', 'adjusting', 'game', 'music', 'manual', 'show', 'previous', 'speaking', 'face', 'held', 'hand', 'words', 'next', 'other'] as const;
export type GestureBusyWhy = (typeof GESTURE_BUSY_WHYS)[number];

/** The journal's plain words for each (the describe line). */
export const GESTURE_BUSY_WHY_WORDS: Readonly<Record<GestureBusyWhy, string>> = {
  hidden: '她不在画面里', touched: '你正在摸她或喂她', adjusting: '正在调整窗口或镜头', game: '她正在和你猜拳', music: '她正在听音乐',
  manual: '手选的动作或表情优先', show: '她正在做一段演出（害羞、惊喜）', previous: '她还在做上一个动作', speaking: '她正在说话', face: '她的脸正被别的表情占着', held: '你正牵着她的手', hand: '她的手还没从前一个动作里放下来', words: '她这句话还没说出来', next: '她已经在回下一句话了', other: '别的原因',
};

const BY_DETAIL: ReadonlyMap<string, GestureBusyWhy> = new Map([
  [HER_ACTION_DETAILS.hidden, 'hidden'], [HER_ACTION_DETAILS.contact, 'touched'], [HER_ACTION_DETAILS.adjusting, 'adjusting'], [HER_ACTION_DETAILS.game, 'game'],
  [HER_ACTION_DETAILS.music, 'music'], [HER_ACTION_DETAILS.manual, 'manual'], [HER_ACTION_DETAILS.manualFace, 'manual'], [HER_ACTION_DETAILS.preview, 'show'],
  [HER_ACTION_DETAILS.previous, 'previous'], [HER_ACTION_DETAILS.previousFace, 'previous'], [HER_ACTION_DETAILS.speaking, 'speaking'],
  [HER_ACTION_DETAILS.hands, 'held'], [HER_ACTION_DETAILS.turnHand, 'hand'], [HER_ACTION_DETAILS.turnWords, 'words'], [HER_ACTION_DETAILS.turnGone, 'next'], [HER_ACTION_DETAILS.reaction, 'face'], [HER_ACTION_DETAILS.eyesClosed, 'face'], [HER_ACTION_DETAILS.blinking, 'face'],
]);

/** The closed word for the stage's busy note (a sentence from HER_ACTION_DETAILS); anything else, or no note, is 'other'. */
export function gestureBusyWhyOf(detail: string | null | undefined): GestureBusyWhy {
  return (typeof detail === 'string' && BY_DETAIL.get(detail)) || 'other';
}

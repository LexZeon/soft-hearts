/**
 * I-309 A5: is a message nothing but "let's not talk about it"? Sitting beside you, such a message is not a switch: she keeps what is on
 * and reads your words herself. An allow list over the WHOLE message: every clause is a bare stop of the talk or one of a few words
 * that say nothing else ("好", "我今天好累", "聊点别的"). Anything more (the screen, recording, a secret, quoting, hearing, seeing) and the
 * unclear ones stay a privacy refusal, as before. Pure.
 */
import { listenRefusingClauses } from './listen-ask';

const CLAUSES = /[，,。.！!？?；;：:、\n~～…]+/u;
const WHAT = '(?:片子|视频|剧|电影|番|节目|歌)';
const STOP_ZH = new RegExp(`^(?:那|好|嗯|行|算了)?(?:我们|咱们|咱)?(?:现在|这会儿|今天)?(?:先|还是)?(?:(?:这个|这些)${WHAT}?)?(?:就|先)?(?:别|不要|不)(?:再)?(?:聊|说|谈|讲)(?:这个|这些|它)?${WHAT}?了?(?:吧|啦|好吗|行吗)?$`, 'u');
const STOP_EN = /^(?:(?:ok|okay) )?(?:let'?s )?(?:please )?(?:not|don'?t|do not|stop|no need to) (?:talk(?:ing)? about|mention(?:ing)?|discuss(?:ing)?) (?:it|this|that|(?:this|that|the) (?:song|video|show|episode|movie))(?: (?:anymore|now|please))?$/u;
const NOTHING_ELSE = /^(?:(?:好|好的|好吧|嗯|行|算了|唉|哎|换个话题|聊点别的|聊别的|说点别的|(?:我)?(?:今天)?(?:好|有点|很|太)累)(?:了)?(?:吧|啊|呀|啦)?|ok|okay|i'?m (?:so )?tired)$/u;

export function listenOnlyStopsTalk(text: unknown): boolean {
  if (!listenRefusingClauses(text).length) return false;
  const said = String(text).slice(0, 500).normalize('NFKC').toLowerCase().replaceAll('’', "'");
  const clauses = said.split(CLAUSES).map(clause => clause.trim().replace(/\s+/gu, ' ')).filter(Boolean);
  const stop = (clause: string) => STOP_ZH.test(clause) || STOP_EN.test(clause);
  return clauses.some(stop) && clauses.every(clause => stop(clause) || NOTHING_ELSE.test(clause));
}

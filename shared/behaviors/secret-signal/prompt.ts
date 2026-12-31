/**
 * What her chat turn knows of the signals (switch on only): how to write one down, the ones you have, and that you used one. Facts from where
 * she stands; what she does with them is hers. Pure.
 */
import { SIGNAL_INPUTS, type SecretSignal, type SignalInput } from './interface';

export const INPUT_WORDS: Readonly<Record<SignalInput, string>> = Object.freeze({ tap2: '敲两下', tap3: '敲三下', tap4: '敲四下' });

/** The grey line under the reply in which she wrote one down. */
export const signalKeptLine = (input: SignalInput): string => `（你们约好了一个暗号：${INPUT_WORDS[input]}）`;

/** How she writes one down, and which you have now ("none yet" is said too: a promise without its mark shows here next turn; null: not read yet, so nothing is said of it). */
export function signalSentence(signals: readonly SecretSignal[] | null): string {
  const have = !signals ? '' : signals.length ? '你们现在有的：' + signals.map((s, i) => `${i + 1}）用户${INPUT_WORDS[s.input]}＝「${s.means}」，你回「${s.say}」`).join('；') + '。' : '你们现在还没有暗号。';
  return '你和用户可以有只有两个人懂的暗号：用户在你身上敲几下，你就懂了。能记成暗号的只有敲两下、三下、四下；别的动作或一个词，这个记号记不下来。约好的时候，在回复末尾写这个看不见的记号，应用就记住它：'
    + `⟪signal|when=tap2|do=hush-pinky|feel=tired|means=今天有点累|say=你会回用户的那句短话⟫。when=${SIGNAL_INPUTS.join('|')}（敲几下）；`
    + 'do=hush-pinky（食指抵唇再伸小指）|hush|pinky|nod；feel=tired|low|happy|close|other。⟪signal|drop=编号⟫是不要那一个了。' + have;
}

const ago = (ms: number): string => { const m = Math.round(ms / 60_000); return m < 3 ? '刚才' : m < 60 ? `${m} 分钟前` : `${Math.round(m / 60)} 小时前`; };
/** How far her answer got: her hands and her line; her hands only (you began to talk, or she was put away, before the line); not at all (asleep, away, busy). */
export type SignalAnswered = 'said' | 'shown' | 'no';
/** You used one since your last talk. Only what really happened: a line that never came is not told as said. */
export function signalUsedLine(signal: SecretSignal, at: number, now: number, answered: SignalAnswered, times = 1, first = at): string {
  const did = answered === 'said' ? `你当时回了用户「${signal.say}」` : answered === 'shown' ? `你当时比了手势回用户，那句「${signal.say}」还没来得及说` : times > 1 ? '最近这一次你没能回用户' : '你那会儿没能回用户';
  return `${ago(now - at)}用户${INPUT_WORDS[signal.input]}，对了你们的暗号${times > 1 ? `（从${ago(now - first)}起一共 ${times} 次）` : ''}：「${signal.means}」。${did}。`;
}

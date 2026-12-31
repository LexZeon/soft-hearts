/**
 * I-309: asking her whether she wants to do something, without saying for her that she wants to speak
 * (docs/claude/2026-12-25-asked-whether-she-speaks.md; exam: scripts/dev/i309-own-words, wording C). Facts only: who is asking, what each
 * choice leads to. The options and the examples start at a different one each time, so none of them is always first.
 * The inner loop prompt is Chinese for every card (an English card gets its one language line after it), so there is one copy.
 */
import type { AwayStretch } from '../../senses';
import { saidWhen } from '../said-words/words';

export interface AskedPlain {
  /** Which option goes first this time (any non-negative integer). */
  readonly turn: number;
  /** Would a line of hers be read aloud now (read-aloud on, volume up, not in a meeting)? */
  readonly readAloud: boolean;
  /** When the user left and came back since you two last had to do with each other (awayLine); '' or absent: not known, nothing is written. */
  readonly away?: string;
}
/** `shown`: her window is on screen. The app only asks then; the exam also asks with it hidden. */
export interface Surroundings { readonly readAloud: boolean; readonly shown: boolean }

/** The fact the speak choice states about sound: the same test as the readout of her bubble line (read-aloud on, volume up, not in a meeting). */
export const lineWouldBeRead = (voice: { enabled: boolean; volume: number }, presence: string | undefined): boolean => voice.enabled && voice.volume > 0 && presence !== 'meeting';

export const WHY_ASKED = '【此刻】这不是用户在和你说话，是应用在问你现在要不要做点什么；应用隔一阵会这样问一次。';

/**
 * When the user left and came back, on the clock (docs/claude/2026-12-25-the-next-morning.md): only a stretch that ended after the two of you last had to do with each other
 * (before that she knew). Hands off the keyboard and mouse is all that is known of a computer that was neither locked nor asleep: a film or a game pad looks the same.
 */
export function awayLine(away: AwayStretch | null | undefined, lastInteractionAt: number | null, now: number): string {
  if (!away || !(away.from < away.to && away.to <= now) || (lastInteractionAt !== null && away.to <= lastInteractionAt)) return '';
  const from = saidWhen(away.from, now), to = saidWhen(away.to, now);
  return away.shut ? `用户${from} 离开电脑，${to} 回来。` : `用户从${from} 起没有碰过键盘和鼠标，${to} 又碰了。`;
}

export const ASKED_OPTIONS = [
  { action: 'speak', words: 'speak（说一句话）', example: '{"action":"speak","text":"一句话"}' },
  { action: 'look', words: 'look（看用户一眼）', example: '{"action":"look"}' },
  { action: 'motion', words: 'motion（一个小动作）', example: '{"action":"motion"}' },
  { action: 'none', words: 'none（这次不做）', example: '{"action":"none"}' },
] as const;
export type AskedOption = (typeof ASKED_OPTIONS)[number];

export function turned(turn: number): AskedOption[] {
  const from = Number.isFinite(turn) ? Math.abs(Math.trunc(turn)) : 0;
  return ASKED_OPTIONS.map((_, i) => ASKED_OPTIONS[(i + from) % ASKED_OPTIONS.length]!);
}

/** What each choice leads to, as the app does it (electron/initiative/inner-loop: bubble, archive, readout; look and motion are body cues). */
export function consequences(order: readonly AskedOption[], around: Surroundings): string[] {
  const seen = around.shown ? '你照样在用户的桌面上显示着，用户看得见你' : '你现在没有显示在屏幕上，用户看不见你';
  const words: Record<AskedOption['action'], string> = {
    speak: `speak：这句话在你身边弹出一个气泡，记进你们的聊天；${around.readAloud ? '朗读开着，还会用你的声音念出声' : '这次不念出声，气泡只显示字'}。`,
    look: `look：不出气泡、不出声；${around.shown ? '用户在屏幕上看得到你看过去' : seen}。`,
    motion: `motion：不出气泡、不出声；${around.shown ? '用户在屏幕上看得到你动一下' : seen}。`,
    none: `none：不出气泡、不出声；${seen}。`,
  };
  return ['选了以后会发生什么：', ...order.map(option => `- ${words[option.action]}`)];
}

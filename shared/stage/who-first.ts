/**
 * 几样同时想要她时谁先（docs/claude/2026-12-24-twelve-together.md、2026-12-24-twelve-into-main.md）。一处规则，小窗和全屏都问这里。
 * 她的眼睛，从先到后：出事的（碰她、游戏、睡着、拖着：各自本来就挡着别的）> 坐在你旁边（quiet-look 的"偶尔看你"独占）>
 * 偷看你（caught-looking，开着时"偷看"只归它）> 真的看过去（real-looking：你点名的地方、弹出的窗口、鼠标）> 心情自己的眼神（mood-show）。
 * 已经开始看别处的那几秒里，偷看不插进来。什么都没开时，每个回答都和没有这个文件时一样。
 *
 * 心情看得见（mood-show）是底色：别的都在它上面，它不等谁，也不挡谁，只按下面的顺序让出几成（MOOD_SHOW_KNOBS.yields），那件事完了再慢慢回来。
 * 委屈的样子（hurt-look）和睡着时它整层没有。通话歪头、站姿、待着的小动作是加在它上面的，不用它让。
 */
/** 真的看过去最多能做到哪一步：坐在你旁边时只听你点名的。 */
export function realLookMay<T extends 'all' | 'said' | 'none'>(may: T, beside: boolean): T | 'said' { return beside && may === 'all' ? 'said' : may; }
/** 这会儿偷看不能开始（或得收起来）：坐在你旁边，或她正看着别处。 */
export const stolenLookHeld = (beside: boolean, lookingAt: string | null | undefined): boolean => beside || (lookingAt ?? null) !== null;

/** 她的脸自己不知道的、此刻正有她的事（window-liveliness.ts 和 out-face.ts 告诉它）。 */
export interface OverHerMood {
  /** 一局游戏、她伸手来牵、对你姿势的反应。 */
  readonly game?: boolean;
  /** 贴近：凑近看你、抵额头、亲亲、抱抱。 */
  readonly close?: boolean;
  /** 偷看你，或刚被你抓到（caught-looking）。 */
  readonly stolen?: boolean;
  /** 她的脸在歌里（music-body；没开时听歌和以前一样，不算）。 */
  readonly song?: boolean;
  /** 她停下来听你（你的头几个键、电话里停住听你说）。 */
  readonly listening?: boolean;
  /** 她正看着屏幕上哪里（real-looking 的那一种），没有就是 null。 */
  readonly lookingAt?: string | null;
}
/** 加上她的脸自己知道的。 */
export interface MoodNeighbours { readonly touched: boolean; readonly showing: boolean; readonly speaking: boolean; readonly walking: boolean; readonly attending: boolean; readonly over?: OverHerMood }
/** 全屏的 real-looking 自己也会偷看你一眼、躲开一下。 */
const STOLEN: ReadonlySet<string> = new Set(['peek', 'aside']);
/** 心情的样子现在排在谁下面（MOOD_SHOW_KNOBS.yields 的一行），从先到后：碰她 > 她正演着、玩着、贴着你、偷看你、在歌里 > 说话 > 走路 > 听你 > 没有别的。 */
export function moodRoom(now: MoodNeighbours): 'touched' | 'shown' | 'speaking' | 'walking' | 'listening' | 'none' {
  const over = now.over;
  if (now.touched) return 'touched';
  if (now.showing || over?.game || over?.close || over?.stolen || over?.song || STOLEN.has(over?.lookingAt ?? '')) return 'shown';
  return now.speaking ? 'speaking' : now.walking ? 'walking' : now.attending || over?.listening ? 'listening' : 'none';
}
/** 心情自己要不要看别处（难过看地上、想念望远处）：她的眼睛正有别的去处，或坐在你旁边，就不。 */
export const moodLooksAway = (beside: boolean, over: OverHerMood | undefined): boolean => !beside && !over?.stolen && (over?.lookingAt ?? null) === null;

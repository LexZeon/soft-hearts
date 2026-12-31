/**
 * 功能：她说话时的手（talk-moves，docs/claude/2026-12-30-talk-moves.md）
 *
 * 一句话说完时那一个手势：摊开手掌、两手比个大小、竖一根手指、托下巴、合掌……都是手写的关键姿势，不是动作捕捉。
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。姿势本身在 moves.ts。
 */
export const TALK_MOVES_KNOBS = Object.freeze({
  // 用户可能怎么说：她说话时的手还是以前那样好／新的手势我不喜欢
  // 怎么调：总开关，出厂开；关掉就放以前那两段动作捕捉
  enabled: true,

  // 用户可能怎么说：她的手举得太高太大／手势小得看不出来
  // 怎么调：大小的上下限（1 = 写好的样子）；joy、tense、sleepy＝开心时大多少、紧张时收多少、困时收多少
  size: Object.freeze({ low: 0.72, high: 1.18, joy: 0.14, tense: 0.2, sleepy: 0.2 }),

  // 用户可能怎么说：手势太赶／太慢了，话都说完了手还在
  // 怎么调：快慢的上下限（1 = 写好的样子）；awake、low、sleepy＝有精神时快多少、低落时慢多少、困时慢多少
  pace: Object.freeze({ low: 0.9, high: 1.14, awake: 0.12, down: 0.1, sleepy: 0.14 }),

  // 用户可能怎么说：她紧张的时候手也摊得很开／亲近时手离我好远
  // 怎么调：close＝紧张时手往身前收多少（1/100 臂长），near＝亲近时往你这边多伸多少
  closeness: Object.freeze({ close: 5, near: 3 }),

  // 用户可能怎么说：手举着一动不动，像定格／手老在晃
  // 怎么调：手停着的时候慢慢飘多少：place＝位置（1/100 臂长），turn＝手掌朝向（1/100）
  alive: Object.freeze({ place: 2.2, turn: 10 }),

  // 用户可能怎么说：她的手跟她说的话对不上／每个字都在点，太碎
  // 怎么调：breathS＝停顿多久以后再开口算新的一句；rise＝比前一秒响多少才算重音；gapS＝两下之间至少隔几秒；size＝点的大小
  voice: Object.freeze({ breathS: 0.28, rise: 0.22, gapS: 0.85, size: 1 }),
});

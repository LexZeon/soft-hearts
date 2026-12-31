/**
 * 功能：她眨眼的节奏（I-301）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 小窗和全屏共用这一套（shared/behaviors/blink-rhythm/blink-rhythm.ts）：心情定快慢（困了慢而长，紧张、兴奋时多），说话时更勤，
 * 说到停顿、一句说完、声音停下的那一刻容易眨（只是把下一次挪到那一刻，总数不变），偶尔眨两下，两下都画出来。
 * 数字是按真人的大致范围定的初值（安静时每分钟 15 次上下，说话时 20 上下），在测试和对照页里量过，没在用户电脑上看过。
 */
export interface BlinkRhythmKnobs {
  readonly restIntervalS: number;
  readonly speakingFactor: number;
  readonly moodSpread: number;
  readonly fastestS: number;
  readonly slowestS: number;
  readonly minIntervalS: number;
  readonly spread: number;
  readonly blinkS: number;
  readonly doubleChance: number;
  readonly pause: { readonly chance: number; readonly quietS: number; readonly voicedS: number; readonly windowS: number; readonly minGapS: number; readonly latencyS: number };
  readonly user: { readonly chance: number };
  readonly gaze: { readonly chance: number; readonly minGapS: number; readonly windowS: number };
  readonly afterHeldS: number;
  readonly afterPerformedS: number;
  readonly afterShutS: number;
  readonly shutAbove: number;
  readonly slow: { readonly close: number; readonly hold: number; readonly open: number; readonly soft: number; readonly rise: number; readonly fall: number; readonly waitS: number };
  readonly styles: { readonly [style in 'calm' | 'lively' | 'sleepy']: { readonly interval: number; readonly length: number } };
}

export const BLINK_RHYTHM_KNOBS: BlinkRhythmKnobs = Object.freeze<BlinkRhythmKnobs>({
  // 用户可能怎么说：她平时眨眼太少了，眼睛像定住／她眨得太勤了，像在抽
  // 怎么调：心情平静、不说话时，平均隔几秒眨一次（4.3 ≈ 每分钟 15 次；越大越少）
  restIntervalS: 4.3,
  // 用户可能怎么说：她说话的时候眨得太少／说话时眨个不停
  // 怎么调：说话时的间隔是安静时的几倍（0.66 ≈ 每分钟 20 次；1 = 和安静时一样）
  speakingFactor: 0.66,
  // 用户可能怎么说：她兴奋的时候眨得太猛了／困了和精神时眨眼看不出区别
  // 怎么调：心情改快慢的力度（1 = 照心情表全量；0 = 心情不影响快慢）
  moodSpread: 0.55,
  // 用户可能怎么说：再激动也不该眨成那样
  // 怎么调：平均间隔最短几秒（说话的加快也算在内）
  fastestS: 2.3,
  // 用户可能怎么说：她困的时候好久才眨一下
  // 怎么调：平均间隔最长几秒
  slowestS: 7.5,
  // 用户可能怎么说：刚眨完又眨了，像抽筋
  // 怎么调：两次之间至少隔几秒（眨两下那种不算）
  minIntervalS: 1.1,
  // 用户可能怎么说：她眨眼像节拍器一样准／忽快忽慢太乱
  // 怎么调：间隔忽长忽短的程度（0 = 每次一样长；0.5 = 像人那样大多几秒、偶尔隔很久）
  spread: 0.5,
  // 用户可能怎么说：她眨眼太快了，一闪就没／眨得太慢，像在打瞌睡
  // 怎么调：平静时一次眨眼合上再睁开用几秒（困了会自动更长）
  blinkS: 0.24,
  // 用户可能怎么说：她老是连眨两下／从来不连眨两下
  // 怎么调：平静时一次眨眼变成眨两下的机会（0.04 = 百分之四；紧张、兴奋时自动多一点）
  doubleChance: 0.04,
  pause: {
    // 用户可能怎么说：她说完一句话停下来的时候，眨眼不跟着停顿，看着像机器
    // 怎么调：她说话停顿的那一刻，把下一次眨眼挪到这里的机会（0 = 不挪；不会多眨，只是换个时候）
    chance: 0.8,
    // 怎么调：声音停了多少秒才算一个停顿（太短会把流式朗读的小卡顿也当停顿）
    quietS: 0.16,
    voicedS: 0.5,
    // 怎么调：下一次眨眼还要多久以内才挪过来（秒）
    windowS: 2.2,
    minGapS: 1,
    latencyS: 0.05,
  },
  user: {
    // 用户可能怎么说：打电话时我说完一句，她一点反应都没有
    // 怎么调：你说话停顿时，她把下一次眨眼挪到那一刻的机会
    chance: 0.5,
  },
  gaze: {
    // 用户可能怎么说：她大幅转眼看别处的时候不眨眼，不像人
    // 怎么调：大幅转眼时顺带眨一下的机会（不多眨，只是挪过来）
    chance: 0.9,
    minGapS: 0.5,
    windowS: 6,
  },
  afterHeldS: 1.6,
  // 用户可能怎么说：她慢慢眨完一下以后好久都不眨
  // 怎么调："慢慢眨眼"之后，下一次普通眨眼至少等几秒
  afterPerformedS: 1.9,
  afterShutS: 0.6,
  shutAbove: 0.85,
  slow: {
    // 用户可能怎么说："慢慢眨眼"不够慢／太慢了像睡着
    // 怎么调：慢慢眨眼合上、停住、睁开各用几秒
    close: 0.18, hold: 0.12, open: 0.34,
    soft: 0.15, rise: 0.4, fall: 0.9,
    waitS: 0.35,
  },
  styles: {
    calm: { interval: 1, length: 1 },
    lively: { interval: 0.8, length: 0.9 },
    sleepy: { interval: 1.45, length: 1.6 },
  },
});

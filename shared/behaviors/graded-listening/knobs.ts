/**
 * 功能：你跟她说话时她怎么听（分级倾听；Claude 版的 Codex T-790。2026-12-14 用户在对照板上选了它，默认开）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 三级（docs/claude/2026-12-13-t790-graded-listening.md）：
 *  1. 瞥一眼：你在她的聊天框里打字、麦克风听到像是有人说话、一个"嗯""啊"或噪声：只有眼睛（和随之而来的一点点头）转向你，别的照旧。
 *  2. 放下手里的事：确实是在跟她说（打字发出去了、打字一直在继续、语音识别出的话过了打断判定 I-204）：她手上正在做的动作原地放慢停住
 *     （不弹回、不重来），眼睛先到，上身晚半拍转过来、往前倾一点。
 *  3. 说完以后：她回答完，手上很快从停下的地方接着做（接着，不是重来），眼睛再在你这边留一两秒。
 * 她有多投入看她正在做什么（跟着音乐跳、演出、一起看），越投入，放下得越晚、接回去越慢；闲着晃、待机小动作马上停。
 * 中途打断（你不说了、回复被停、换角色或模型、窗口藏起来）都干净地结束：动作接着走或收掉，绝不把她定在那里。
 * 接回去的快慢（pickUp、resume）是 2026-12-14 在三款随包模型的真实帧循环里量过定的；其余仍是原型的初值，没在真机上看过。
 */

export interface GradedListeningKnobs {
  readonly enabled: boolean;
  readonly glance: { readonly holdS: number; readonly fillerHoldS: number; readonly inS: number; readonly outS: number };
  readonly typing: { readonly keepsGoingS: number; readonly gapS: number };
  readonly attend: { readonly bodyDelayS: number; readonly bodyInS: number; readonly leanRad: number; readonly absorbedDelayS: number };
  readonly stop: { readonly calmS: number; readonly absorbedS: number };
  readonly after: { readonly calmS: number; readonly absorbedS: number };
  readonly pickUp: { readonly calmS: number; readonly absorbedS: number };
  readonly resume: { readonly calmS: number; readonly absorbedS: number };
  /** How absorbed each thing she does is (keys: ListenActivity's flags and her-life activities; anything else 0). */
  readonly absorbed: Readonly<Record<string, number>>;
  readonly limits: { readonly waitReplyS: number; readonly answerMaxS: number; readonly hardCapS: number; readonly quickReleaseS: number };
}

export const GRADED_LISTENING_KNOBS: GradedListeningKnobs = Object.freeze<GradedListeningKnobs>({
  // 用户可能怎么说：我不想她听我说话时停下手里的事／把分级倾听关掉
  // 怎么调：true = 打开（默认，2026-12-14 用户选定；只在桌宠窗口）；false = 和没有它时完全一样
  enabled: true,

  glance: {
    // 用户可能怎么说：我打字的时候她看我一眼就转开了，太快／她一直盯着我，我还没打字
    // 怎么调：最后一次按键或听到声音以后，眼睛在你这边留多少秒
    holdS: 1.6,
    // 用户可能怎么说：我"嗯"了一声，她看我看太久了
    // 怎么调："嗯""啊"、噪声、她自己的回声以后，眼睛在你这边留多少秒（只到第一级）
    fillerHoldS: 1.0,
    // 用户可能怎么说：她的眼睛转过来太慢／太突然
    // 怎么调：眼睛转过来要多少秒（身体的弹簧还会再柔一点）
    inS: 0.22,
    // 用户可能怎么说：她看完我转回去太快了，像躲开／转回去太慢
    // 怎么调：眼睛从你这边转回去要多少秒
    outS: 0.6,
  },

  typing: {
    // 用户可能怎么说：我才打了两个字她就停下来了／我打了很久她都不理我
    // 怎么调：连续打字多少秒，算"确实在跟她说"（升到第二级）
    keepsGoingS: 2.4,
    // 用户可能怎么说：我打字停一下想想，她就当我不说了
    // 怎么调：两次按键隔多少秒以内，算同一段连续打字
    gapS: 1.8,
  },

  attend: {
    // 用户可能怎么说：她身体转过来得太快了，像被吓到／太慢了
    // 怎么调：眼睛先到，上身晚多少秒（半拍）再转过来
    bodyDelayS: 0.28,
    // 用户可能怎么说：她上身转过来像一下子扭过来的／慢吞吞的
    // 怎么调：上身转过来、前倾用多少秒
    bodyInS: 0.5,
    // 用户可能怎么说：她往前倾太多了／看不出她在认真听
    // 怎么调：听你说时上身往前倾多少（弧度，0.05 ≈ 3 度）
    leanRad: 0.05,
    // 用户可能怎么说：她跳舞的时候我一说话她就停，太没有投入感了／她跳舞时根本不理我
    // 怎么调：最投入时（跟着音乐跳、演出）晚多少秒才放下手里的事；闲着时不晚
    absorbedDelayS: 0.9,
  },

  // 用户可能怎么说：她停下来太急了／停得太拖了
  // 怎么调：手上的动作从正常速度慢到停住用多少秒；calm 是闲着（待机、小动作），absorbed 是最投入（跳舞）
  stop: { calmS: 0.32, absorbedS: 0.95 },

  // 用户可能怎么说：她说完眼睛马上就转走了，像没在听／说完一直盯着我
  // 怎么调：她回答完以后眼睛再在你这边留多少秒（手上的事已经接着做了，只是眼睛还在你这边）
  after: { calmS: 1.2, absorbedS: 2.0 },

  // 用户可能怎么说：她答完了还愣着不接着做／她一答完手上马上就动，像急着走
  // 怎么调：她回答完以后隔多少秒手上开始接着做（2026-12-14 由量得的数定：见 docs/claude/2026-12-13-t790-graded-listening.md）
  pickUp: { calmS: 0.15, absorbedS: 0.2 },

  // 用户可能怎么说：她接着跳的时候太猛了／接回去太慢
  // 怎么调：从停住回到正常速度用多少秒（接着停下的地方，不是重来）
  resume: { calmS: 0.5, absorbedS: 0.6 },

  // 用户可能怎么说：她发呆的时候我叫她，她反应太快了，不像在发呆／她看剧的时候我叫她都不理
  // 怎么调：她正在做的事算多投入（0 = 闲着，马上放下；1 = 最投入，放下得最晚、接回去最慢）；同时做几件取最投入的那件
  absorbed: { dancing: 1, showing: 0.8, watching: 0.8, humming: 0.6, nodding: 0.5, acting: 0.5, daydream: 0.35, thinking: 0.35, drowsy: 0.3 },

  limits: {
    // 用户可能怎么说：我跟她说完她一直停着不动，等太久了
    // 怎么调：说完话或发出去以后，等她开口最多等多少秒；等不到就接着做自己的事（绝不定住）
    waitReplyS: 12,
    // 用户可能怎么说：她说了很长一段，手一直停着
    // 怎么调：她一段回答最长按多少秒算；超过就先接着做自己的事
    answerMaxS: 120,
    // 用户可能怎么说：她怎么一直停着听，停了好几分钟
    // 怎么调：无论如何，一次倾听最长多少秒
    hardCapS: 180,
    // 用户可能怎么说：我拉她一下，她过了一会儿才动起来
    // 怎么调：拉她、睡着、游戏、换角色这类中途打断时，动作多少秒内接回正常速度
    quickReleaseS: 0.3,
  },
});

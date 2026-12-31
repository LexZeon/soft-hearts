/**
 * 功能：全屏里她闭上眼、把额头抵过来（I-278，docs/claude/2026-12-23-forehead.md；默认关，用户过的那一版经 shared/foundation/early-features.ts 打开）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 */
export const FOREHEAD_KNOBS = Object.freeze({
  enabled: false,
  // 用户可能怎么说：我把鼠标停在她额头上，要等很久她才来／我只是路过，她就凑过来了
  // 怎么调：指针移到她额头上以后停稳多少秒，才算你在等她
  waitS: 1.3,
  // 用户可能怎么说：手稍微一抖就不算了
  // 怎么调：停着的时候最多能动多少（她头大小的几成）
  waitMove: 0.3,
  // 用户可能怎么说：我把手贴过去等她，她老是不来／她明明不高兴还是贴过来
  // 怎么调：你等她时，她心里至少有多想（0～1，她平常约 0.45；越小越容易来）
  invitedFrom: 0.3,
  // 用户可能怎么说：她自己从来不来抵额头／动不动就来
  // 怎么调：她自己想来，心里至少有多想（0～1；平常的好心情约 0.67，不来；比平常亲近不少或很想你约 0.8 以上，才来）
  ownFrom: 0.74,
  // 用户可能怎么说：她想亲近的时候总是抵额头，不亲也不抱
  // 怎么调：想到那个份上以后，凑过来的那一次里最多几成是抵额头（一天几次、隔多久，跟亲亲抱抱合在一起算）
  ownShare: 0.3,
  // 用户可能怎么说：她靠过来太快／太慢
  // 怎么调：从身子开始往前，到额头抵住，平常要几秒（按她的心情和性格再快慢一点）
  approachS: 2.6,
  // 用户可能怎么说：刚抵上就走了／抵得太久
  // 怎么调：平常抵住多少秒（想你、困的时候更久，紧张时短一些；最多见 arrival/knobs.ts 的 holdCapS）
  holdS: 5,
  // 用户可能怎么说：头低得不够，看着像要亲过来／低得只看得见头顶
  // 怎么调：抵住时头往下低多少度
  bowDeg: 24,
  // 用户可能怎么说：额头太靠上／太靠下
  // 怎么调：她自己来时，额头停在画面里多高（-1 底边，0 正中，1 顶边）；你在等她时，额头去你指针停着的地方
  foreheadV: 0.58,
  // 用户可能怎么说：抵过来时脸太远／太近
  // 怎么调：抵住时眼睛在画面里多高（按眼珠算，闭着的眼皮看起来还要低不少）；和上一个差得越多，她离得越近
  eyesV: -0.1,
  // 用户可能怎么说：她脸跑到屏幕边上去了
  // 怎么调：迎着你的指针时，额头最多偏离正中多少（横着，0～1）
  spotSide: 0.25,
});
export const FOREHEAD_KNOB_RANGES = Object.freeze({
  waitS: Object.freeze([0.5, 5] as const), waitMove: Object.freeze([0.05, 1] as const), invitedFrom: Object.freeze([0, 1] as const), ownFrom: Object.freeze([0, 1] as const),
  ownShare: Object.freeze([0, 1] as const), approachS: Object.freeze([1.4, 3] as const), holdS: Object.freeze([2, 12] as const), bowDeg: Object.freeze([5, 35] as const),
  foreheadV: Object.freeze([0, 0.7] as const), eyesV: Object.freeze([-0.7, 0] as const), spotSide: Object.freeze([0, 0.5] as const),
});

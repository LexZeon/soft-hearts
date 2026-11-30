/**
 * 功能：她自己的时间（I-247 第 2 步：自主额度、账本、她在额度里自己写信）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 额度花的是用户的 Claude 用量：默认关，打开和调大要用户确认（shared/initiative/own-time.ts 的 quotaRaises）。
 * 两次之间隔多久沿用「给你留点东西」的 occasionalGapHours（shared/behaviors/keepsake/knobs.ts），第 3 步会换成"积够了才做"。
 * 这些都只是试用值，没在真机上看过；"一封信"的价钱只量过一次（docs/claude/2026-11-27-i247-step0-measure.md）。
 */
export interface OwnTimeTier { readonly perWeek: number; readonly perPiece: number }
export interface OwnTimeKnobs {
  readonly letterUsd: number;
  readonly tiers: { readonly small: OwnTimeTier; readonly medium: OwnTimeTier; readonly large: OwnTimeTier };
  readonly carryWeeks: number;
  readonly subscriptionStop: number;
  readonly lookEveryMs: number;
  readonly charsPerLetter: number;
  readonly rowsKept: number;
  readonly recentInChat: number;
}

export const OWN_TIME_KNOBS: OwnTimeKnobs = Object.freeze<OwnTimeKnobs>({
  // 用户可能怎么说：一封信算得太贵了／太便宜了
  // 怎么调：一封信折合多少美元的等价用量（账里记词元和费用两样，给你看的"几封信"按这个折）
  letterUsd: 0.05,
  // 用户可能怎么说：小额度一周写不了几封／大额度太多了
  // 怎么调：三档各自每周几封信（perWeek）、单件最多几封（perPiece）；开工前按单件上限预留，不够就不做
  tiers: { small: { perWeek: 5, perPiece: 2 }, medium: { perWeek: 30, perPiece: 10 }, large: { perWeek: 150, perPiece: 100 } },
  // 用户可能怎么说：上周没用完的这周怎么没了／攒得太多了
  // 怎么调：用不完的最多带几周（只带上一周，最多一周的量；不抬高单件上限）
  carryWeeks: 1,
  // 用户可能怎么说：我的订阅快用完了她还在写／订阅还多着她却停了
  // 怎么调：订阅这一周已用的比例到了这个数，她自己起头的事先停（聊天不受影响）
  subscriptionStop: 0.75,
  // 用户可能怎么说：我走开好久她才动笔
  // 怎么调：软件开着时多久看一眼要不要做（毫秒；看一眼只在本机，不花钱）
  lookEveryMs: 10 * 60_000,
  // 用户可能怎么说：写着写着被掐断了
  // 怎么调：一封信折合多少字；写出的字超过"单件上限 × 这个数"就掐断，那一件记"没做完"
  charsPerLetter: 6_000,
  // 用户可能怎么说：清单太长了／早先的看不到了
  // 怎么调：每个角色的账本最多留多少行（更早的删掉）
  rowsKept: 200,
  // 用户可能怎么说：她说起自己做过的事说得太多了
  // 怎么调：聊天时告诉她最近几件事（只是事实，怎么说由她）
  recentInChat: 3,
});

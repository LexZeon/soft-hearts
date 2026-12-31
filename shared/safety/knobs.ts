/**
 * 功能：换了角色以后说的「我也试过」，单独问一次有没有危险（I-117，docs/claude/2026-12-27-asks-first.md「换了角色再说」）
 *
 * 旋钮文件：单独那一问带多少前面的话。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 带的话只进那个答完就没的进程（electron/safety/let-elsewhere.ts），不进任何一位角色的提示词、心情、日志和存档。
 */
export interface ElsewhereKnobs {
  readonly betweenLines: number;
  readonly lineChars: number;
  readonly herChars: number;
}

export const ELSEWHERE_KNOBS: ElsewhereKnobs = Object.freeze<ElsewhereKnobs>({
  // 用户可能怎么说：换了个角色，我聊别的事说一句「我也试过」，求助卡就弹了
  // 怎么调：割腕那句以后、刚说的这句以前，你说过的话最多带最近几句；少了就看不出你接的是哪件事
  betweenLines: 6,

  // 用户可能怎么说：我前面说了一大段，后面它像没看到
  // 怎么调：你前面说的每一句最多带多少个字（长的留开头和结尾）；刚说的这句不受这个限制
  lineChars: 200,

  // 用户可能怎么说：她问我吃没吃过榴莲，我说「我也试过」，求助卡弹了
  // 怎么调：她刚说的那一句最多带多少个字（长的留开头和结尾，她的问题多半在结尾）
  herChars: 200,
});

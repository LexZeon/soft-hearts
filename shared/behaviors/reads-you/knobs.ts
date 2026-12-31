/**
 * 功能：她读得懂你——她的笔记里多写"你心里没底的时候"（I-132、I-295，docs/claude/2026-12-22-i132-reads-you.md）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 */
import { earlyOn } from '../../foundation/early-features';

export interface ReadsYouKnobs {
  readonly enabled: boolean;
}

export const READS_YOU_KNOBS: ReadsYouKnobs = Object.freeze({
  // 用户可能怎么说：她看不出我其实心里没底 / 她老把我的玩笑当回事
  // 怎么调：开着时，她每天重写"我对你的了解"会多写一块"你心里没底的时候"和"让你安心的"，不再列"别……"。默认关，环境变量 SOFT_HEARTS_READS_YOU=1 打开
  enabled: false,
});

/** The knob or the early-features register (I-307), or SOFT_HEARTS_READS_YOU = 0 / 1 over both. */
export function readsYouEnabled(env: Record<string, string | undefined> = {}): boolean {
  const forced = env.SOFT_HEARTS_READS_YOU;
  if (forced === '0') return false;
  if (forced === '1') return true;
  return READS_YOU_KNOBS.enabled || earlyOn('reads-you');
}

/**
 * 不说话时的撅嘴按这个模型自己的嘴唇定上限（2026-12-01，docs/claude/2026-12-01-pout-talk.md 末节；Gene 不说话撅嘴时上下唇叠在一起，嘴成了小小的「8」字）。
 *
 * 撅嘴写几份形状：窄而圆的「う」、撅（mouthPucker）、漏斗（mouthFunnel）。一份份都对，加起来在 Gene 身上把上下唇推过了对方（う 0.77 时嘴唇分开 0.27，
 * 漏斗和撅又把嘴角收进去）。这里按模型自己量出的嘴唇（mouth-gap.ts：う、撅、お各自让上下唇分开多少，眼到嘴算 1）定两件事：
 *  - 「う」和（若撅就是う 的模型）撅，加起来让嘴唇分开的不超过 poutNarrowGap：多出来的缩回去；撅自己和漏斗只收嘴角，不动；
 *  - 嘴唇分得不够 poutGapMin（嘴成了一个点）时，补一小份「お」（模型没有就不补）把嘴撑成一张圆的小嘴，最多 poutOpenMost。
 * 说话时不用这条（说话的撅嘴是 mouth.ts 那一套）；调用方按 (1 − 说话) 淡入，所以从不说话到说话嘴是连续变的。
 * 纯的：数字进数字出，不碰 three.js。
 */
import { PART_MIX_KNOBS, type PartMixKnobs } from './knobs';
import type { PoutLips } from './interface';

const clamp01 = (value: number) => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

export interface PoutFit {
  /** 撅嘴自己那份「う」（撅就是う 的模型，连撅一起）该乘多少（0..1）。 */
  readonly uScale: number;
  /** 另补的「お」权重（0 = 不补）。 */
  readonly open: number;
  /** 这样撅嘴时上下唇分开多少（眼到嘴算 1）。 */
  readonly gap: number;
}
export const NO_POUT_FIT: PoutFit = Object.freeze({ uScale: 1, open: 0, gap: 0 });

/**
 * `asked`：撅嘴这一刻要的う 和 撅（0..1，已是撅嘴自己的那一份）。没量过嘴唇（lips 为空）：照旧，什么都不改。
 */
export function poutFit(asked: { readonly u: number; readonly pucker: number }, lips: PoutLips | null | undefined, knobs: PartMixKnobs = PART_MIX_KNOBS): PoutFit {
  if (!lips) return NO_POUT_FIT;
  const u = clamp01(asked.u), pucker = clamp01(asked.pucker), most = Math.max(0, knobs.poutNarrowGap), least = Math.max(0, knobs.poutGapMin);
  const roundWeight = lips.puckerIsU ? Math.min(1, u + pucker) : u, roundGap = roundWeight * lips.u, otherGap = lips.puckerIsU ? 0 : pucker * lips.pucker;
  const allowed = Math.max(0, most - otherGap);
  const uScale = roundGap > allowed && roundGap > 1e-9 ? allowed / roundGap : 1;
  const gap = roundGap * uScale + otherGap;
  const open = gap < least && lips.open > 1e-6 ? Math.min(clamp01(knobs.poutOpenMost), (least - gap) / lips.open) : 0;
  return { uScale, open, gap: gap + open * lips.open };
}

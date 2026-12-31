/**
 * 功能：寄放她这——写几行封上，先放她那儿（默认关，只在「实验功能」里开）
 *
 * 能调的值都在这里，全是试用值，要用户试过才算数。
 */
import { earlyOn } from '../../foundation/early-features';

export const LEFT_WITH_HER_KNOBS = Object.freeze({
  // 用户可能怎么说：放不下了
  // 说明：一个角色最多收几封；满了不让再封，不挤掉旧的
  perCharacter: 20,

  // 用户可能怎么说：写长了封不上
  // 说明：一封最多多少个字；「让她也看」时整封放进那一轮
  chars: 4000,

  // 说明：一轮最多给她看几封；剩下的下一轮再给
  shownPerTurn: 1,
});

/** The one question "is it open". Read each time. */
export const leftWithHerOn = (): boolean => earlyOn('left-with-her');

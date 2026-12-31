/** 「她知道你和别的角色聊过」 (I-312 第二步，早开登记 'knows-others'，出厂关). */
import { earlyOn } from '../../foundation/early-features';

/** 出厂关；用户自己的版本里由早开名单打开（I-307）。 */
export const KNOWS_OTHERS_SHIPPED: boolean = false;
let override: boolean | null = null;
/** Tests, the trial scripts; null: as this edition has it. */
export function setKnowsOthers(on: boolean | null): void { override = on; }
export const knowsOthersOn = (): boolean => override ?? (KNOWS_OTHERS_SHIPPED || earlyOn('knows-others'));

const MINUTE = 60_000, HOUR = 60 * MINUTE;
export const KNOWS_OTHERS_KNOBS = Object.freeze({
  /** 用户可能怎么说：我只和她说了一句话，别人也知道了。怎么调：那一段里用户自己的话至少这么多句才说。 */
  lines: 3,
  /** 用户可能怎么说：明明聊了一下午，她只说几分钟。怎么调：两句之间隔得比这个久，就算两段（只说最近的那一段）。 */
  pauseMs: 30 * MINUTE,
  /** 用户可能怎么说：我和两位轮着聊，时长怎么算到一位头上了。怎么调：转去和别人说话时，她答完以后最多再算这么久，其余不算她的。 */
  turnMs: 2 * MINUTE,
  /** 用户可能怎么说：前天的事她现在才问。怎么调：那一段结束多久以后就不说了。 */
  oldMs: 24 * HOUR,
  /** 聊不到这么久，说「几分钟」。 */
  fewMs: 10 * MINUTE,
  /** 一次最多说几位（最近的几位）。 */
  others: 3,
});

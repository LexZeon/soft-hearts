/**
 * 功能：想不想开口，由她自己定（I-309，默认关）
 *
 * 能调的值都在这里，全是试用值，要用户试过才算数。
 */
import { earlyOn } from '../../foundation/early-features';

export const ASKED_PLAIN_KNOBS = Object.freeze({
  // 总开关（开发版在「实验功能」里开）。关着：问她的那段话一个字不变
  enabled: false as boolean,
});

/** The one question "is it open": the knob, or the row 'asked-plain' of 实验功能. Read each time. */
export const askedPlainOn = (): boolean => ASKED_PLAIN_KNOBS.enabled || earlyOn('asked-plain');

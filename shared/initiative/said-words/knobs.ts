/**
 * 功能：状态原话——你说过、她留着的话（I-309，默认关）
 *
 * 能调的值都在这里，全是试用值，要用户试过才算数。
 */
import { earlyOn } from '../../foundation/early-features';

export const SAID_WORDS_KNOBS = Object.freeze({
  // 总开关（开发版在「实验功能」里开）。关着：提示里一个字不多，记号不读，什么都不留、不显示
  enabled: false as boolean,

  // 用户可能怎么说：我说过的话她只记得最近几句／留得太多了
  // 说明：一个角色最多留几句；只为提示别太长，满了最早那句让位
  perCharacter: 5,

  // 用户可能怎么说：我那段话很长，她只看到开头和结尾
  // 说明：一句最多给她看这么多字；更长的只给开头 head 个和末尾 tail 个
  shownChars: 160,
  head: 80,
  tail: 80,

  // 说明：一条回复里最多划掉几句（留最多一句）
  donePerReply: 3,

  // 用户可能怎么说：她说晚点再来找我，结果隔了好久
  // 说明：她自己定的“到那时之前别来问我”，最远几小时
  askHours: 24,
});

/** The one question "is it open": the knob, or the row 'said-words' of 实验功能. Read each time. */
export const saidWordsOn = (): boolean => SAID_WORDS_KNOBS.enabled || earlyOn('said-words');

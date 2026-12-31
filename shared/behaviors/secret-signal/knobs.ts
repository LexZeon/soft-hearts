/**
 * 功能：只有你们懂的暗号（I-308 原型，默认关）
 *
 * 能调的值都在这里，全是试用值，要用户试过才算数。
 */
import { earlyOn } from '../../foundation/early-features';

export const SECRET_SIGNAL_KNOBS = Object.freeze({
  // 总开关（开发版在「实验功能」里开）
  enabled: false,

  // 用户可能怎么说：我敲了两下她没认出来／我随手点两下她就当成暗号了
  // 说明：松开后到下一下按下去，最多隔这么多毫秒，算同一串；安静得比这久就算敲完（多敲一下就不是那个暗号了）。
  // 大一点认得宽，她回得晚一点。
  gapMs: 450,

  // 说明：一个角色最多记几个暗号
  max: 3,
  sayChars: 24,
  meansChars: 20,
  markersPerReply: 2,

  answer: Object.freeze({
    // 用户可能怎么说：她回得太慢／太急
    // 说明：开头停多久（秒）：平时、委屈或压力大时
    beginS: 0.12,
    heldS: 1.1,
    // 说明：食指抵唇、小指各留多久（秒）
    hushS: 2.9,
    pinkyS: 2.8,
    // 说明：害羞的角色先移开眼多久
    awayS: 1.0,
    // 用户可能怎么说：她高兴的时候回得也没什么不一样
    // 说明：亲近 O、想念 M 各能让动作大多少、快多少
    sizeO: 0.35, sizeM: 0.2, paceO: 0.25, paceM: 0.15,
    // 说明：压力 C 比平时高到多少（0–1）算收着；困到多少（0–1）只眨眼；想念多少算想你了
    heldC: 0.35, sleepy: 0.6, missed: 45,
    // 说明：性格离 50 多远才看得出（0–100）
    shy: 62, lively: 62, restrained: 64,
    // 说明：每次时间上带多少随机（±）
    vary: 0.12,
  }),
});

/** On now: the knob, or opened early in the edition the user lives with. The one reader of the switch. */
export const secretSignalOn = (): boolean => SECRET_SIGNAL_KNOBS.enabled || earlyOn('secret-signal');

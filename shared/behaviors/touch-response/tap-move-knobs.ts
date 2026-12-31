/**
 * 功能：小窗口点她一下，她的眼睛、头、上身怎么答（2026-12-22）
 *
 * 能调的值都在这里，全是试用值。大小按「在屏幕上看得见多少」写：她的头在屏幕上高 1，写 0.12 就是移动头高的 12%。
 */
import type { TouchFaceId } from './interface';

/** 每张脸配的头：turn 朝被点那边转多少（乘 turn）、tilt 歪多少（乘 tilt）、nod 低头（正）抬头（负），头高的份额。 */
export interface TapPoseRow { readonly turn: number; readonly tilt: number; readonly nod: number; readonly slots: Readonly<Record<string, number>> }

export const TAP_MOVE_KNOBS = Object.freeze({
  // 用户可能怎么说：戳她一下她几乎没动／动得太大
  // 说明：转头、歪头、上身让一下、往后让，看得见多少（头高的份额）
  turn: 0.11, tilt: 0.1, give: 0.09, givePitch: 0.03,
  // 说明：肩膀被点时往后转多少（弧度）
  giveYaw: 0.1,
  // 说明：点头顶、脸正中时转头只有平时的多少（没有哪一边可看，主要是歪一下）
  middleTurn: 0.75,
  // 说明：转过去以后还留多少（看向你的时候）；点高处抬头、点低处低头多少
  turnKept: 0.65, nodToward: 0.05,
  // 说明：最多转、歪、倒多少（弧度），小脸长脖子的模型也不会扭过头
  maxTurn: 0.35, maxTilt: 0.26, maxLean: 0.12,
  // 用户可能怎么说：她眼睛没看我点的地方
  // 说明：眼睛往那边看多少（弧度）
  eyesYaw: 0.3, eyesUp: 0.16, eyesDown: 0.24, farY: 1.2, middle: 0.12,
  // 用户可能怎么说：点了她要过一会儿才动／回得太慢
  // 说明：头跟上以后眼睛只留 eyesKept（不然头会跟着眼睛再多转一截，成了扭头看别处）
  // 说明：眼睛多久到、看多久、多久转回来看你；头晚多少、多久到；什么时候开始回、多久回完（秒）
  eyesInS: 0.05, eyesFullS: 0.18, eyesEaseS: 0.27, eyesKept: 0.25, glanceS: 0.75, glanceBackS: 0.25, headDelayS: 0, headInS: 0.1, settleS: 0.6, backAtS: 1.95, backS: 0.65,
  // 说明：点脸颊时，松手的消息最多等多久（秒）
  waitS: 0.3,
  // 说明：头这几秒里走得快（之后用平时的弹簧慢慢回）
  quickS: 0.7,
  giveInS: 0.05, giveHoldS: 0.3, giveBackS: 0.6,
  // 用户可能怎么说：她老往我手上凑／老躲我
  // 说明：往手这边（正）还是躲开（负）：一般的人靠过来；害羞、克制的躲开
  towardBase: 0.7, towardClingy: 0.4, towardLively: 0.25, towardShy: 1.2, towardRestrained: 0.5, towardLeast: 0.7,
  sizeLively: 0.2, sizeRestrained: 0.25, sizeLow: 0.75, paceLively: 0.15, paceRestrained: 0.15, paceDrowsy: 0.75,
  // 用户可能怎么说：她很想我的时候被点一下和平常一样／心情好坏戳起来没分别
  // 怎么调：比平时更亲近（O，满格 nearO）或想你（M 从 nearMFrom 起到 100，满格 nearM）时，朝手（或躲开）得更明显；
  // E 比平时高低，动作大小乘 1 + spiritsSize × 偏离，夹在 spiritsLow～spiritsHigh
  nearO: 0.5, nearM: 0.5, nearMFrom: 25, spiritsSize: 0.3, spiritsLow: 0.85, spiritsHigh: 1.15,
  // 说明：连着点：每一下比上一下小多少，最小多少，隔多少秒又是完整的一下
  again: 0.8, againLeast: 0.5, freshS: 5,
  // 说明：她正在说话时动多少
  whileSpeaking: 0.55,
  // 说明：量不到脸时一般人的比例
  headOfHeight: 0.15, headOfMouthDrop: 4, waistOfHeight: 0.3,
  poses: Object.freeze({
    beam: { turn: 1, tilt: 1, nod: -0.02, slots: { mouthSmile: 0.6, browUp: 0.3 } },
    smile: { turn: 0.9, tilt: 0.8, nod: 0.03, slots: { mouthSmile: 0.5, browUp: 0.15 } },
    blank: { turn: 1, tilt: 0.35, nod: -0.05, slots: { surprise: 0.45, browUp: 0.5 } },
    wince: { turn: 1, tilt: 0.7, nod: 0.05, slots: { sad: 0.5 } },
    drowsy: { turn: 0.7, tilt: 0.9, nod: 0.06, slots: {} },
  } satisfies Record<TouchFaceId, TapPoseRow>) as Readonly<Record<TouchFaceId, TapPoseRow>>,
});

/**
 * 功能："看"是真的看（I-107、I-081；记录 docs/claude/2026-12-23-real-looking.md）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；handbook/knobs.md 由它们生成。
 */
import { earlyOn } from '../../foundation/early-features';

export const REAL_LOOKING = Object.freeze({
  /** 用户可能怎么说：她看的方向不对，鼠标在左边远处她却看着左下角 */
  /** 怎么调：整个功能的开关；关着和以前一模一样（早开登记 real-looking） */
  enabled: false,
  /** 用户可能怎么说：她看远处的东西头转得太多／太少 */
  /** 怎么调：glass 是东西离她多远（她的身高的倍数，越小头转得越多）；yaw、up、down 是最多转多少度，方向永远不变 */
  aim: Object.freeze({ glass: 0.9, yaw: 44, up: 25, down: 32 }),
  /** 用户可能怎么说：她只有脸在转，身子像钉住了／身子转得太多 */
  /** 怎么调：share 是身子跟多少（视线的几成），max 最多几度，fromDeg 以内身子不动，afterS 比眼睛晚多少秒 */
  body: Object.freeze({ share: 0.24, max: 11, fromDeg: 10, afterS: 0.3 }),
  /** 用户可能怎么说：我让她看右上角，她看一眼就走了 */
  /** 怎么调：react 多久后去看（秒），hold 看多久，back 看完回头看你多久 */
  said: Object.freeze({ react: [0.25, 0.45], hold: [2.4, 3.6], back: [1.2, 2], keepS: 12 }),
  /** 用户可能怎么说：我打开设置窗口她没反应／每次都要看，太闹 */
  /** 怎么调：chance 是平常会去看的机会，secondS 之内的才算刚弹出来，gapS 是两次之间至少隔多久 */
  opened: Object.freeze({ chance: 0.8, react: [0.35, 0.7], hold: [1.3, 2.4], back: [0.9, 1.6], secondS: 4, gapS: 6 }),
  /** 用户可能怎么说：她从来不看我在忙什么／她老盯着我的窗口 */
  /** 怎么调：everyS 是隔多久瞄一眼你正在用的窗口；moved 是窗口换了地方时会看的机会 */
  window: Object.freeze({ everyS: [35, 80], moved: 0.6, react: [0.3, 0.6], hold: [1.4, 2.8], back: [0.8, 1.5] }),
  /** 用户可能怎么说：我切到别的窗口她从来不看／我一切窗口她就跟着看，太闹 */
  /** 怎么调：只在「知道你别的程序的窗口在哪」开着时。settleS 是你在那扇窗里停多久才算切过去，chance 是平常会看一眼的机会，gapS 是两次之间至少隔多久（没看也算一次） */
  switched: Object.freeze({ settleS: 1.2, chance: 0.35, react: [0.6, 1.2], hold: [1.1, 2.2], back: [0.8, 1.5], gapS: [25, 60] }),
  /** 用户可能怎么说：鼠标从她面前飞过去她也不看（只在全屏；小窗里她本来就跟着鼠标） */
  /** 怎么调：far 是多短时间里挪多远才算飞过（她的身高的倍数，每 0.3 秒），chance 是会跟着看的机会，restS 停下后再看多久，gapS 隔多久 */
  pointer: Object.freeze({ far: 0.35, chance: 0.7, react: [0.12, 0.25], restS: [0.5, 1.2], most: 4, gapS: [9, 20] }),
  /** 用户可能怎么说：她们站在一起却谁也不看谁 */
  other: Object.freeze({ everyS: [16, 40], react: [0.2, 0.5], hold: [1.2, 2.6], back: [0.6, 1.2] }),
  /** 用户可能怎么说：她偷看我偷看得太勤／从来不偷看我 */
  /** 怎么调：everyS 隔多久偷看你一次，look 看多久；害羞的人只用眼睛看（recenter 是头跟过来多少，0 完全不跟） */
  peek: Object.freeze({ everyS: [55, 130], look: [1.1, 2.4], shyShorter: 0.45, recenter: 0.15 }),
  /** 用户可能怎么说：她被我发现了也不躲／她一被看就躲，太见外 */
  /** 怎么调：graceS 是看了你多久以后才算被发现，lateS 是她看完多久之内你凑过来还算被发现，flee 是平常会移开的机会（害羞、紧张时多，亲近时少），aside 移开多久，met 不躲时多看你多久 */
  caught: Object.freeze({ graceS: 0.35, lateS: 1.3, noticeS: 0.18, flee: 0.42, aside: [1.4, 2.6], met: [1.2, 2.4], yawDeg: 25, downDeg: 13 }),
  /** 用户可能怎么说：她心情好坏看东西都一个样 */
  /** 怎么调：每个数是离她平常满格时多几成（D 好奇、B 无聊、N 警觉、C 紧张、O 亲近、A 困）；hurt 是她在闹别扭时剩下几成 */
  mood: Object.freeze({ curiousD: 0.6, bored: 0.4, lively: 0.35, restrained: 0.25, sleepy: 0.6, quickN: 0.35, tenseShorter: 0.3, longing: 0.6, hurt: 0.5 }),
});
export type RealLookingKnobs = typeof REAL_LOOKING;
/** Read when a window starts: the knob, or the edition the user lives with opened it early. */
export const realLookingOn = (): boolean => REAL_LOOKING.enabled || earlyOn('real-looking');

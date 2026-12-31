/**
 * 功能：偷看你，被你抓到了（caught-looking，docs/claude/2026-12-23-caught-looking.md）
 *
 * 你在忙的时候，她头不动、只有眼睛慢慢挪过来看你；你忽然把鼠标停到她脸上，她被抓包。
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 * 角度是弧度：yaw 正 = 转向 side 那一边，pitch 正 = 低头，roll 正 = 往 side 那边歪。时间是秒。
 */
export const CAUGHT_LOOKING = Object.freeze({
  // 用户可能怎么说：她别偷看我了／我想让她会偷看我
  // 怎么调：总开关，出厂关；住着的开发版由「实验功能」打开
  enabled: false,

  // 用户可能怎么说：她老偷看我，分心／我从来没见过她偷看
  // 怎么调：focus＝你专心到多少她才会偷看（0～1）；every＝平时隔多少分钟想偷看一次（想你、和你亲近时更短，困时更长）；first＝开始忙以后头一次等 every 的几成；jitter＝每次差多少
  often: Object.freeze({ focus: 0.5, everyMin: 42, first: 0.3, jitter: 0.3, longing: 0.4, close: 0.25, sleepy: 0.6 }),

  // 用户可能怎么说：她看得太久／我一转头她就不看了
  // 怎么调：own＝先做自己的事几秒；creep＝眼睛挪过来要几秒；look＝看着你多少秒（想你时更久、害羞时更短）
  peek: Object.freeze({ own: [2.2, 4.2], creep: 1.5, look: [9, 17], longing: 0.6, close: 0.35, shy: 0.35, leave: 1.4 } as const),

  // 用户可能怎么说：我鼠标只是路过，她就慌了／我都指着她了她没反应
  // 怎么调：still＝光标慢到每秒几个头高以内算停住；holdS＝停住多久算抓到；halfX、halfY、centreY＝脸的范围（头高的几成，从两眼中间算）；stays＝抓到以后，光标还在脸的几倍范围内就算你还在（她别开脸时头会挪开）；passInS＝在她脸上不到这么久又走了才算路过，passOutS＝走开这么久没回来才算（甩过头再回来停住，还是抓到）
  caught: Object.freeze({ still: 1, holdS: 0.1, halfX: 0.5, halfY: 0.5, centreY: -0.12, stays: 1.8, passInS: 1, passOutS: 0.5 }),

  // 用户可能怎么说：她躲得太慢，不像被吓到／她装得太久
  // 怎么调：每一拍多少秒；freeze＝顿住，flee＝别开，pretend＝装作在忙，second＝再瞄一眼，met＝认了看着你，relieved＝发现你没在看、松口气
  beats: Object.freeze({ freeze: 0.32, flee: 0.5, coolFlee: 0.85, pretend: [2.1, 3.1], second: 0.95, met: [1.7, 2.6], boldMet: [3, 4.6], relieved: 1.2, ease: 1.2, waitTouch: 6 } as const),

  // 用户可能怎么说：她脸红太多了／她被抓到怎么脸都不红
  // 怎么调：每种反应脸红多少（0～1，再乘她卡上的脸红强度）；shy＝越害羞越红
  blush: Object.freeze({ flustered: 0.55, cool: 0.4, bold: 0.12, shy: 0.4, tense: 0.2 }),

  // 用户可能怎么说：她动作太大／看不出来她在偷看
  // 怎么调：整体大小；活泼的大一点、克制的小一点
  size: Object.freeze({ all: 1, lively: 0.2, restrained: 0.25, low: 0.7, high: 1.25 }),
});

/** What one moment asks of her. `onYou`: how much of her look is on you; `press`: lips pressed together; `slide`: the hand's way behind her ear. */
export const CAUGHT_CHANNELS = ['yaw', 'pitch', 'roll', 'torsoYaw', 'torsoPitch', 'eyeYaw', 'eyePitch', 'onYou', 'smile', 'smileEyes', 'press', 'wide', 'lids', 'hand', 'slide'] as const;
export type CaughtChannel = typeof CAUGHT_CHANNELS[number];
export type CaughtPose = Record<CaughtChannel, number>;
type Part = Readonly<Partial<CaughtPose>>;

/** What she pretends to be busy with: each from her own small things (her hair, a tune, a thought, staring into space, dozing). */
export const PRETENDS = ['hair', 'hum', 'think', 'space', 'doze'] as const;
export type Pretend = typeof PRETENDS[number];
export type PretendHand = 'tuck' | 'chin' | 'cheek';

/** Her poses. The head stays aside in `own` and `peek`: only her eyes come to you. */
export const CAUGHT_POSES = Object.freeze({
  own: { yaw: 0.2, pitch: 0.07, roll: -0.035, torsoYaw: 0.03, eyeYaw: 0.1, eyePitch: 0.1 },
  peek: { yaw: 0.19, pitch: 0.06, roll: -0.05, torsoYaw: 0.03, onYou: 1, smile: 0.12 },
  freeze: { yaw: 0.17, pitch: 0.03, roll: -0.03, torsoYaw: 0.03, onYou: 1, wide: 1 },
  flee: { yaw: 0.44, pitch: -0.05, roll: 0.02, torsoYaw: 0.13, eyeYaw: 0.2, eyePitch: -0.03, wide: 0.35, press: 0.5 },
  coolFlee: { yaw: 0.3, pitch: -0.07, roll: 0, torsoYaw: 0.08, eyeYaw: 0.14, eyePitch: -0.02, lids: 0.16 },
  second: { yaw: 0.27, pitch: 0.09, roll: -0.03, torsoYaw: 0.07, onYou: 1, press: 0.6 },
  coolSecond: { yaw: 0.2, pitch: -0.04, roll: 0, torsoYaw: 0.05, onYou: 1, lids: 0.2 },
  met: { yaw: 0.05, pitch: 0.1, roll: -0.09, torsoYaw: 0.02, onYou: 1, smile: 0.8, smileEyes: 0.42, press: 0.5 },
  coolMet: { yaw: 0.1, pitch: -0.05, roll: 0.05, torsoYaw: 0.03, onYou: 1, lids: 0.18, smile: 0.16 },
  boldMet: { yaw: -0.02, pitch: 0.04, roll: 0.15, torsoYaw: 0, torsoPitch: 0.05, onYou: 1, smile: 0.85, smileEyes: 0.3, hand: 1 },
  relieved: { yaw: 0.12, pitch: 0.08, roll: -0.02, torsoPitch: 0.02, eyeYaw: 0.06, eyePitch: 0.12, smile: 0.3, lids: 0.15 },
} satisfies Record<string, Part>);

export const PRETEND_POSES: Readonly<Record<Pretend, { readonly pose: Part; readonly hand: PretendHand | null }>> = Object.freeze({
  hair: { pose: { yaw: 0.34, pitch: 0.17, roll: 0.09, torsoYaw: 0.1, eyeYaw: 0.1, eyePitch: 0.14, hand: 1, press: 0.35 }, hand: 'tuck' },
  hum: { pose: { yaw: 0.31, pitch: -0.08, roll: 0, torsoYaw: 0.08, eyeYaw: 0.12, eyePitch: -0.09, smile: 0.3 }, hand: null },
  think: { pose: { yaw: 0.27, pitch: -0.09, roll: 0.09, torsoYaw: 0.07, eyeYaw: 0.11, eyePitch: -0.11, hand: 1 }, hand: 'chin' },
  space: { pose: { yaw: 0.4, pitch: -0.03, roll: 0.02, torsoYaw: 0.12, eyeYaw: 0.17, eyePitch: -0.02, press: 0.3 }, hand: null },
  doze: { pose: { yaw: 0.2, pitch: 0.2, roll: 0.1, torsoYaw: 0.05, torsoPitch: 0.04, eyePitch: 0.1, lids: 0.82 }, hand: null },
});

/** How quickly each part goes to its place (critically damped, 1/s): usually, creeping toward you, and startled. */
export const CAUGHT_OMEGA = Object.freeze({
  usual: Object.freeze({ eyes: 7, body: 3.6, face: 5 }), creep: Object.freeze({ eyes: 2.6, body: 1.8, face: 2.5 }), startled: Object.freeze({ eyes: 22, body: 10, face: 16 }),
  cool: Object.freeze({ eyes: 9, body: 4.5, face: 6 }), given: Object.freeze({ eyes: 9, body: 6, face: 9 }),
});
/** The tune's sway of her head (rad, beats a second), and how long until a third time in a while makes her laugh at herself (s). */
export const CAUGHT_HUM = Object.freeze({ roll: 0.05, hz: 0.9 });
export const CAUGHT_AGAIN = Object.freeze({ withinS: 3 * 3600, shorter: 0.35, smile: 0.25, bolder: 0.5 });

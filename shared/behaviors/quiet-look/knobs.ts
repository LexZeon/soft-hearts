/**
 * 功能：她坐在你旁边时的样子：侧过去做自己的事，隔一阵看看你（I-233、I-309，默认关；坐不坐下由她自己写 `beside`）
 * Angles in rad (pitch + = down, yaw + = her left, roll + = toward her left shoulder), face amounts 0–1, all as they are at her own baseline;
 * drive.ts scales them by her mood and her card.
 */
import type { HerLifeActivity } from '../../stage';

export const QUIET_CHANNELS = ['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw', 'eyeYaw', 'eyePitch', 'atUser', 'recenter', 'smile', 'lids'] as const;
export type QuietChannel = typeof QUIET_CHANNELS[number];
export type QuietPose = Record<QuietChannel, number>;

export const QUIET_LOOK_KNOBS = Object.freeze({
  // 用户可能怎么说：坐下来了还一直盯着我，不去做自己的事 / 我刚说完她就转过去了
  // 怎么调：你们说完话、你碰过她以后，过多少秒她就去做自己的事。
  settleSeconds: 25,
  // 用户可能怎么说：她老看我，分心 / 她一直不看我，像没在。
  // 怎么调：every 是她平常时两次看你之间的秒数，hold 是一次看多久；range 是最短和最长；jitter 是随机多少。switchSide 是看完你之后换一边待着的可能。
  look: Object.freeze({ every: 70, everyRange: [22, 240] as const, hold: 4.5, holdRange: [2.2, 9] as const, jitter: 0.35, first: 14, switchSide: 0.4 }),
  // 用户可能怎么说：看我那一下太快、太机械 / 太慢。
  // 怎么调：omega 越大越快（每秒）；eyes 是眼睛，head 是头，body 是上身，face 是嘴角和眼皮。眼睛比头快，所以先是眼睛过来。
  omega: Object.freeze({ eyes: 6.5, head: 2.1, body: 1.1, face: 1.8, yield: 5.5 }),
  // 用户可能怎么说：她看我时要不要笑、笑多少。
  // 怎么调：lookSmile 是看你时嘴角的量，lookTilt 是歪头（rad），lookTurn 是看你时头还留多少侧身、lookTorso 是上身留多少。
  lookSmile: 0.6, lookTilt: 0.07, lookTurn: 0.22, lookTorso: 0.7,
  /** What is left of it while you touch her, while she speaks, while an expression of hers shows. */
  yields: Object.freeze({ none: 1, shown: 0.6, speaking: 0.25, touched: 0.2 }),
  /** Her idle's own pace while she is settled. */
  idle: 0.82,
  /** What a held look leaves her head without this layer. */
  usualRecenter: 0.9,
  /** The furthest her face turns from you (rad). */
  furthest: 0.56,
});

type Part = Partial<QuietPose>;
/**
 * What she is at while you work, in the companion window. `company`: you two just spoke, or she has nothing of her own yet: only a little aside.
 * 用户可能怎么说：她待着的时候头太歪 / 看不出她在干什么。怎么调：每样事一行，yaw 是侧过去多少，pitch 是低头多少，eyeYaw 是眼睛再往旁边多少。
 */
export const QUIET_AT: Readonly<Record<HerLifeActivity, Part>> = Object.freeze({
  company: { yaw: 0.08, torsoYaw: 0.05, pitch: 0.02, eyeYaw: 0.05, atUser: 0.35, smile: 0.12 },
  daydream: { yaw: 0.2, neckYaw: 0.07, torsoYaw: 0.13, pitch: -0.05, roll: 0.03, eyeYaw: 0.17, eyePitch: -0.05, atUser: 0, recenter: 0, smile: 0.1 },
  humming: { yaw: 0.15, neckYaw: 0.05, torsoYaw: 0.1, pitch: 0.04, roll: 0.07, eyeYaw: 0.12, eyePitch: 0.04, atUser: 0, recenter: 0, smile: 0.3, lids: 0.2 },
  thinking: { yaw: 0.17, neckYaw: 0.05, neckPitch: 0.07, torsoYaw: 0.11, pitch: 0.12, eyeYaw: 0.1, eyePitch: 0.1, atUser: 0, recenter: 0, lids: 0.1 },
  drowsy: { yaw: 0.1, torsoYaw: 0.07, neckPitch: 0.08, pitch: 0.1, roll: 0.06, eyePitch: 0.08, atUser: 0, recenter: 0, lids: 0.26 },
  // She follows the screen with you: her eyes are the watching's own (her-life-stage.ts); only her body sits aside.
  watching: { torsoYaw: 0.08, yaw: 0.03 },
});

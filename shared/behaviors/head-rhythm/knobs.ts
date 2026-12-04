/**
 * 功能：待着时头的节奏（I-269，11-30 定下的："做，按推荐"）：没人理的时候隔几秒动一下、停一会儿；看着鼠标或看着你的时候只歪头，眼睛锁住
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 规则在 src/stage/head-rhythm.ts（纯计算）和 src/unbound/window-mode/window-head-rhythm.ts（接到身体目标上），方案
 * docs/claude/2026-11-30-i269-head-rhythm-plan.md。心情和性格只连续地改次数、快慢、大小和看哪里的比例（headTemper）。
 */
import type { HeadRhythmLevel } from '../../foundation/settings';

/** How far the head may go (degrees), and how often (times the usual). */
export interface HeadRhythmSize { readonly yaw: number; readonly roll: number; readonly pitch: number; readonly often: number }

export interface HeadRhythmKnobs {
  readonly sizes: Readonly<Record<Exclude<HeadRhythmLevel, 'off'>, HeadRhythmSize>>;
  readonly aloneS: number;
  readonly everyS: readonly [number, number];
  readonly holdS: readonly [number, number];
  readonly headAfterEyesS: number;
  readonly moveS: number;
  readonly tiltEveryS: readonly [number, number];
  readonly userShare: number;
  readonly userShareBusy: number;
  readonly yieldS: number;
  readonly backS: number;
  readonly releaseS: number;
  readonly letGoS: number;
  readonly idleHead: number;
  readonly neckShare: number;
  readonly bodyShare: number;
  readonly bodyFromDeg: number;
}

export const HEAD_RHYTHM_KNOBS: HeadRhythmKnobs = Object.freeze<HeadRhythmKnobs>({
  // 用户可能怎么说：她的头动得太大／太小，看不出来
  // 怎么调：三档各自最多转、歪、点多少度，和次数的倍数
  sizes: Object.freeze({
    low: Object.freeze({ yaw: 5, roll: 4, pitch: 3, often: 0.75 }),
    mid: Object.freeze({ yaw: 8, roll: 6, pitch: 5, often: 1 }),
    high: Object.freeze({ yaw: 12, roll: 9, pitch: 7, often: 1.25 }),
  }),
  // 用户可能怎么说：我停一下鼠标她就走神了／我走开好久她还盯着那里
  // 怎么调：鼠标停、也没别的事多少秒算没人理
  aloneS: 8,
  // 用户可能怎么说：没人理时她东张西望太勤／半天才动一下
  // 怎么调：两次动之间隔几秒（最短、最长），心情会再乘上去
  everyS: Object.freeze([3, 7] as const),
  // 用户可能怎么说：看一眼就回来，太急／看着一个地方太久
  // 怎么调：一次看一个地方停几秒（最短、最长）
  holdS: Object.freeze([1.5, 4] as const),
  // 用户可能怎么说：眼睛和头一起动，太机械
  // 怎么调：眼睛先到，头晚多少秒才动
  headAfterEyesS: 0.15,
  // 用户可能怎么说：她的头动得太慢／太快
  // 怎么调：一次动的目标走多少秒（再经过头的弹簧，看到的大约是它的两倍，0.6～0.9 秒）
  moveS: 0.36,
  // 用户可能怎么说：看着鼠标时她老歪头／从来不歪头
  // 怎么调：看着鼠标或看着你时，两次歪头之间隔几秒（最短、最长）
  tiltEveryS: Object.freeze([7, 16] as const),
  // 用户可能怎么说：没人理的时候她老盯着我／从来不看我
  // 怎么调：知道你在哪时，几成时间看你
  userShare: 0.5,
  // 用户可能怎么说：我在专心做事，她还老看我
  // 怎么调：你在专心做事时，几成时间看你
  userShareBusy: 0.12,
  // 用户可能怎么说：我一摸她，她的头停得太突然／还在自己转
  // 怎么调：让位时多少秒退干净（和程序小动作同一个规矩）
  yieldS: 0.3,
  // 用户可能怎么说：摸完她马上又东张西望
  // 怎么调：别人不用头了以后多少秒回来（和程序小动作同一个规矩）
  backS: 0.8,
  // 用户可能怎么说：我一动鼠标她过一会儿才看过来
  // 怎么调：鼠标一动，自己看的地方多少秒让完
  releaseS: 0.12,
  // 用户可能怎么说：她松开鼠标时太突然
  // 怎么调：没人理以后，多少秒慢慢松开
  letGoS: 0.8,
  // 用户可能怎么说：头有了小动作以后还是慢慢晃
  // 怎么调：节奏开着时，待机的头慢漂留几成（聊天时不动它）
  idleHead: 0.6,
  // 用户可能怎么说：只有头在动，脖子僵着
  // 怎么调：转和点里脖子分几成
  neckShare: 0.3,
  // 用户可能怎么说：看很偏的地方时上半身跟得太多／身子一动不动，像只会转脖子
  // 怎么调：看大角度的目标时，上半身跟几成（0 = 不跟，和以前一样）
  bodyShare: 0.1,
  // 用户可能怎么说：看得稍微偏一点身子就跟着转
  // 怎么调：看的地方偏多少度以上上半身才开始跟（再多 6 度才跟满）
  bodyFromDeg: 12,
});

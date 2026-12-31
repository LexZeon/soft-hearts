/**
 * 功能：她睡下去、睡着、醒来的细处：头一点一点、找个舒服的姿势、慢慢合眼、呼吸变长、迷糊一下再认出你（I-078 第 4 步）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 读法：什么时候困、什么时候睡着照旧由 shared/mood/fatigue.ts 决定，躺哪儿、用不用枕头照旧由 shared/behaviors/sleep-body 决定；
 * 这里只管"怎么睡过去、怎么醒过来"。每个数都是她平常的样子，再按她此刻的心情（相对她自己的平常）和性格上下浮动（temper.ts）。
 */
import { earlyOn } from '../../foundation/early-features';

type Range = readonly [number, number];
export interface FallingAsleepKnobs {
  readonly enabled: boolean;
  readonly nod: { readonly depth: number; readonly dips: Range; readonly dwellS: number };
  readonly nestle: { readonly times: Range; readonly size: number };
  readonly lids: { readonly heavy: number; readonly lastLookS: number; readonly closeS: number; readonly popChance: number };
  readonly breath: { readonly rateHz: number; readonly deeper: number; readonly settleS: number };
  readonly wake: { readonly groggyS: number; readonly lookS: number; readonly frown: number; readonly smile: number; readonly turn: number };
  readonly back: { readonly awayMinutes: number; readonly chance: number; readonly cooldownMinutes: number };
}

export const FALLING_ASLEEP_KNOBS: FallingAsleepKnobs = Object.freeze<FallingAsleepKnobs>({
  // 用户可能怎么说：她睡着像关灯，一下就闭眼了 / 叫她一声她马上就清醒，不像刚睡醒
  // 怎么调：总开关。开着时她慢慢睡过去、迷糊一下才认出你；关着和以前一模一样
  enabled: false,
  // 犯困时头一点一点：一下比一下低，每次惊一下又没完全抬回来。
  nod: {
    // 用户可能怎么说：她点头点得太夸张／看不出她在打瞌睡
    // 怎么调：点得最低那一下，头和脖子一共低多少（弧度，0.36 ≈ 21 度）
    depth: 0.36,
    // 用户可能怎么说：她一困就点个没完／只点一下就没了
    // 怎么调：一回点几下（最少～最多）
    dips: [2, 4],
    // 用户可能怎么说：她坐下以后打瞌睡太久才躺／刚坐下就倒了
    // 怎么调：坐着打瞌睡大约多少秒才躺下或趴下（要装进"将睡未睡"那 30 秒里，太大会自己截短）
    dwellS: 8,
  },
  // 躺好、趴好以后找个舒服的姿势：挪几下，一下比一下小。
  nestle: {
    // 用户可能怎么说：她躺下以后挪来挪去没完／一躺下就不动了，像摆好的
    // 怎么调：一共挪几下（最少～最多）
    times: [1, 4],
    // 用户可能怎么说：她挪得太大／看不出她在挪
    // 怎么调：挪动的幅度（1 是平常）
    size: 1,
  },
  // 慢慢合眼。
  lids: {
    // 用户可能怎么说：她坐着打瞌睡时眼睛睁得太大／已经闭上了
    // 怎么调：坐着快睡着时眼皮垂到多少（0 全睁，1 全闭）
    heavy: 0.6,
    // 用户可能怎么说：想要她睡前多看我一会儿／睡前那一眼太久
    // 怎么调：合眼前最后看你一眼，大约多少秒（亲近时、想你时更久）
    lastLookS: 1.8,
    // 用户可能怎么说：她合眼太快／太慢
    // 怎么调：最后合上眼大约用多少秒
    closeS: 3.4,
    // 用户可能怎么说：她合上眼又睁一下，太常了
    // 怎么调：合上以后又睁开一下再合的机会（0～1；兴奋、紧张时更常）
    popChance: 0.15,
  },
  // 呼吸变长。
  breath: {
    // 用户可能怎么说：她睡着时呼吸还是太快／慢得不自然
    // 怎么调：睡沉以后每秒几次呼吸（0.17 ≈ 一次 6 秒）
    rateHz: 0.17,
    // 用户可能怎么说：看不出她睡沉了／呼吸起伏太大
    // 怎么调：睡沉以后胸口起伏是刚睡时的几倍
    deeper: 1.6,
    // 用户可能怎么说：她的呼吸一下子就变慢了
    // 怎么调：从平常的呼吸慢慢变长，用多少秒
    settleS: 90,
  },
  // 你回来或者轻声叫她：迷糊一下，再认出你。
  wake: {
    // 用户可能怎么说：她迷糊太久才认出我／一叫就清醒，不像在睡
    // 怎么调：从动一下到认出你，大约多少秒（越困越久，兴奋时更快）
    groggyS: 2.4,
    // 用户可能怎么说：想要她多看我一会儿再睡
    // 怎么调：认出你以后看着你大约多少秒
    lookS: 2.8,
    // 用户可能怎么说：她被叫醒时皱眉太凶／看不出她迷糊
    // 怎么调：刚被叫到时眉头皱多少（0～1）
    frown: 0.45,
    // 用户可能怎么说：她认出我时笑得太多／没反应
    // 怎么调：认出你时笑多少（0～1；亲近时更多，闹别扭时几乎没有）
    smile: 0.5,
    // 用户可能怎么说：她认出我时头转得太多／不看我
    // 怎么调：头最多往你这边转多少（弧度，0.12 ≈ 7 度）
    turn: 0.12,
  },
  // 你回到电脑前时她还睡着：有时会被你回来的动静弄得迷糊一下。用的是"知道你是不是在忙"本来就有的判断，没有新读任何东西。
  back: {
    // 用户可能怎么说：我就去倒杯水回来她也醒一下
    // 怎么调：你离开至少多少分钟，回来才可能弄得她动一下
    awayMinutes: 10,
    // 用户可能怎么说：我每次回来她都会醒／我回来她从来没反应
    // 怎么调：她平常时的机会（0～1；亲近、想你时更常，睡得沉时更少）
    chance: 0.6,
    // 用户可能怎么说：我进进出出，她老被弄醒
    // 怎么调：两次之间至少隔多少分钟
    cooldownMinutes: 45,
  },
});

let override: boolean | null = null;
/** The knob or the early-features register (I-307). */
export const fallingAsleepOn = (): boolean => override ?? (FALLING_ASLEEP_KNOBS.enabled || earlyOn('falling-asleep'));
/** Tests and the trial pages only; null: as shipped. */
export function setFallingAsleepOn(value: boolean | null): void { override = value; }

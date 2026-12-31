/**
 * 功能：她怎么去睡：面朝着你退过去（全屏）、每晚换一种睡姿（小窗和全屏），I-308 小样
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 读法：什么时候困、走去哪儿睡、怎么坐下照旧（shared/mood/fatigue.ts、src/unbound/her/out-sleep.ts、shared/behaviors/sleep-body）；
 * 这里只管"怎么走过去"和"今晚用哪种睡姿"。每个数是她平常的样子，再按她此刻的心情（相对她自己的平常）和性格上下浮动（way.ts、night.ts）。
 */
import { earlyOn } from '../../foundation/early-features';

export interface GoingToBedKnobs {
  readonly way: { readonly enabled: boolean; readonly backM: number; readonly lastM: number; readonly speedMps: number; readonly stepM: number };
  readonly sleepy: { readonly slump: number; readonly nod: number; readonly sinkS: number; readonly lids: number; readonly sway: number; readonly uneven: number; readonly lift: number; readonly kneesM: number; readonly over: number; readonly bobM: number; readonly wideM: number; readonly asideDeg: number };
  readonly down: { readonly wait: number; readonly sat: number; readonly satMinS: number; readonly satMaxS: number; readonly kneel: number; readonly slower: number; readonly rise: number; readonly riseOwn: number; readonly sitsUp: number; readonly elbowRests: number };
  readonly night: { readonly enabled: boolean; readonly turnsAtHour: number; readonly again: number; readonly ground: number };
}

export const GOING_TO_BED_KNOBS: GoingToBedKnobs = Object.freeze<GoingToBedKnobs>({
  // 全屏里她犯困、站的地方放不下桌子或枕头时，走过去的那一段。
  way: {
    // 用户可能怎么说：她一困就转过身去，背对着我走开
    // 怎么调：总开关。开着时短的一段面朝你退过去，长的最后几步转回来；关着和以前一样
    enabled: false,
    // 用户可能怎么说：她倒着走太远了／近近的一段也转身走
    // 怎么调：不超过多少米的一段整段退着走（亲近、想你时更长，难过时短得多）
    backM: 3.4,
    // 用户可能怎么说：她走到了才转回来／太早就转过来倒着走
    // 怎么调：长的一段，离到还有多少米时开始转回来面朝你
    lastM: 1.3,
    // 用户可能怎么说：她倒着走得太快／太慢
    // 怎么调：退着走的速度（米/秒；平常往前走是 0.7）
    speedMps: 0.38,
    // 用户可能怎么说：她倒着走步子太大／太碎
    // 怎么调：退着走一步多长（米）
    stepM: 0.24,
  },
  // 她走去睡的时候，困长在身上（同一个总开关）。每个数是平常困的样子，按她此刻的心情和性格上下浮动（sleepy.ts）。
  sleepy: {
    // 用户可能怎么说：她去睡的时候站得笔直／整个人垮得太厉害
    // 怎么调：背弯下去、肩垮下去多少（0 不垮，1 很垮）
    slump: 0.8,
    // 用户可能怎么说：她困了头也不往下沉／点头点得太夸张
    // 怎么调：头往下沉多深（0～1）
    nod: 0.8,
    // 用户可能怎么说：她点头太快，像在打瞌睡打摆子／太慢
    // 怎么调：头沉下去一次要几秒
    sinkS: 1.5,
    // 用户可能怎么说：她困了眼睛还睁得大大的／一路闭着眼
    // 怎么调：两次点头之间眼皮合多少（0 全睁，1 全合）
    lids: 0.62,
    // 用户可能怎么说：她去睡时摇摇晃晃的太厉害／不晃
    // 怎么调：重心从一只脚换到另一只脚时身子晃多少
    sway: 0.8,
    // 用户可能怎么说：她困了走路还是一步一步匀匀的
    // 怎么调：步子的快慢有多不匀（0 很匀）
    uneven: 0.7,
    // 用户可能怎么说：她困了脚还抬得高高的／拖得贴着地
    // 怎么调：脚抬多高（和平常走路比）
    lift: 1.15,
    // 用户可能怎么说：（一般不用调）
    // 怎么调：膝盖松下去多少（米）
    kneesM: 0.045,
    // 用户可能怎么说：她退着走像飘着，看不出在走路／左右摆得像只鸭子
    // 怎么调：每一步重心压到那只脚上几成（平常走路是 0.45，1 整个压上去）
    over: 0.95,
    // 用户可能怎么说：她退着走一点起伏都没有／一颠一颠的
    // 怎么调：每一步身子沉下去多少（米；平常走路 0.008）
    bobM: 0.026,
    // 用户可能怎么说：她退着走两条腿并着，看不出在迈步／两脚岔得太开
    // 怎么调：每一步脚比平常往外多落多少（米，一步一个样）
    wideM: 0.045,
    // 用户可能怎么说：她退着走一直正对着我，像贴在屏幕上往后飘／身子侧得太多
    // 怎么调：退着走时身子往一边侧多少度（脸还是朝你，快到了就转正）
    asideDeg: 26,
  },
  // 走到了以后：站一小会儿、坐下打盹、一段一段躺下去（和睡姿一晚一种同一个总开关）。
  down: {
    // 用户可能怎么说：她走到了还直直站着好久才坐下／刚站住就坐下
    // 怎么调：站着等的时间是平常的几成（平常 1.5～6 秒，看心情）
    wait: 0.04,
    // 用户可能怎么说：她坐在那儿半天不动，像卡住了／没坐稳就倒下去
    // 怎么调：跪坐下来以后，在下面那个最少秒数上再加平常的几成，加到最多秒数为止（看着大约多出一秒：坐下去和起身躺的头尾都慢）
    sat: 0.025,
    // 用户可能怎么说：（一般不用调）
    // 怎么调：跪坐着至少再等几秒（负数：坐下去的尾巴和躺下去的头叠在一起，中间不停）
    satMinS: -0.9,
    // 用户可能怎么说：（一般不用调）
    // 怎么调：跪坐着至多再等几秒
    satMaxS: -0.4,
    // 用户可能怎么说：她跪下去慢得像卡住了／扑通一下就跪下去
    // 怎么调：站着到坐在脚跟上用平常的几倍时间
    kneel: 1.7,
    // 用户可能怎么说：她躺下去像一块板子倒下／躺得太慢
    // 怎么调：躺下去用平常的几倍时间（先侧坐、手撑地，再到手肘，最后头落枕）
    slower: 1.8,
    // 用户可能怎么说：叫醒她，她一下子弹起来／起身太慢
    // 怎么调：从躺着到站起来用平常的几倍时间
    rise: 3.1,
    // 用户可能怎么说：她自己睡醒也像被叫起来一样快／自己醒来爬半天
    // 怎么调：没人叫、自己睡醒时，起身再慢到几倍（1 和被叫醒一样快）
    riseOwn: 1.35,
    // 用户可能怎么说：她坐起来一点没缓神就站起来了／坐着发愣太久
    // 怎么调：起身经过跪坐时，还差多少就算坐稳了再接着站起来（0～0.3，越小坐着缓得越久）
    sitsUp: 0.1,
    // 用户可能怎么说：她从枕头上一下子就撑起来了／趴在手肘上缓太久
    // 怎么调：侧睡起身时先撑到手肘上，还差多少就接着坐起来（0～0.2，越小在手肘上歇得越久）
    elbowRests: 0.03,
  },
  // 睡姿一晚一种。
  night: {
    // 用户可能怎么说：她每天睡觉都是一个样子
    // 怎么调：总开关。开着时一晚一种，同一晚不变（重开也不变）；关着每次按画面挑
    enabled: false,
    // 用户可能怎么说：（一般不用调）
    // 怎么调：几点起算新的一晚（中午 12 点：下午打盹和当晚是同一种）
    turnsAtHour: 12,
    // 用户可能怎么说：她连着两晚睡得一模一样
    // 怎么调：昨晚用过的那一种，今晚的分量剩多少（0 一定换；只有两种，全换就成了隔天轮流，和心情无关）
    again: 0.5,
    // 用户可能怎么说：她的睡姿一看就知道心情，太准了／完全看不出和心情有关
    // 怎么调：和心情无关的那一份分量（越大越随意，0 全看心情和性格）
    ground: 0.35,
  },
});

type Switch = 'way' | 'night';
const override: Record<Switch, boolean | null> = { way: null, night: null };
/** The knob or the early-features register (I-307). */
export const bedWayOn = (): boolean => override.way ?? (GOING_TO_BED_KNOBS.way.enabled || earlyOn('bed-way'));
export const bedNightOn = (): boolean => override.night ?? (GOING_TO_BED_KNOBS.night.enabled || earlyOn('bed-night'));
/** Tests and the picture pages only; null: as shipped. */
export function setGoingToBedOn(which: Switch, value: boolean | null): void { override[which] = value; }

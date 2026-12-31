/**
 * 功能：你有危险时，她自己也急（I-313）
 *
 * Angles in degrees (pitch + = down / forward, yaw + = her left, roll + = toward her left shoulder), shoulders and hips in thousandths of her height,
 * face amounts 0–1, all as they are on a middling card at its own baseline; drive.ts scales them by who she is and how she feels.
 * What it has to say: she is worried about you and comes to you. Never: afraid, crying, angry at you, drawing back, looking away.
 */
import type { WorryStage } from './worry';

export const WORRY_CHANNELS = ['pitch', 'yaw', 'roll', 'neckPitch', 'torsoPitch', 'torsoYaw', 'torsoRoll', 'shoulderUp', 'shoulderIn', 'forward', 'sad', 'knit', 'browUp', 'wide', 'down', 'open', 'o', 'smile', 'lids', 'hush',
  'eyeYaw', 'eyePitch', 'chest', 'reach', 'hold', 'lets', 'dip', 'breath', 'rate', 'worse'] as const;
export type WorryChannel = typeof WORRY_CHANNELS[number];
export type WorryPose = Record<WorryChannel, number>;
export type WorryPart = Readonly<Partial<WorryPose>>;
/** One stretch: what is added, for how long (s), how quickly she gets there (1: this stage's own pace). */
export interface WorryBeat { readonly add: WorryPart; readonly s: number; readonly quick?: number }
export interface WorryLook { /** Played once as it begins. */ readonly first: readonly WorryBeat[]; readonly hold: WorryPart; /** Then round and round, each a little longer or shorter. */ readonly beats: readonly WorryBeat[]; /** How quickly she moves (1/s: body, face). */ readonly omega: readonly [number, number] }

export const WORRIED_LOOK: Readonly<Record<WorryStage, WorryLook>> = Object.freeze({
  // 用户可能怎么说：我说了那种话她没什么反应／演得太过。
  // 先是心里一紧（吸一口气，眼睛睁开），然后身子靠过来，手按到胸口，眼睛在你脸上找。
  worried: { omega: [3.4, 7],
    first: [{ add: { wide: 0.4, sad: -0.12, browUp: 0.45, o: 0.22, shoulderUp: 7, torsoPitch: -3, pitch: -3 }, s: 0.55, quick: 1.9 }, { add: { shoulderUp: 3, wide: 0.25, o: 0.05 }, s: 0.9, quick: 1.2 }],
    hold: { torsoPitch: 7, neckPitch: 1, pitch: 1, roll: 3, forward: 18, shoulderUp: 3, shoulderIn: 3, sad: 0.88, browUp: 0.24, wide: 0.6, down: 0.12, open: 0.03, o: 0.27, hush: 1, chest: 1, breath: 0.45, rate: 0.6 },
    beats: [{ add: { eyeYaw: 2.2 }, s: 1.5 }, { add: { eyeYaw: -2.2, eyePitch: 0.6 }, s: 1.3 }, { add: { torsoPitch: 2, pitch: 2.5, roll: 2 }, s: 2.2, quick: 0.7 }, { add: { roll: -3, eyePitch: 1.2 }, s: 1.7, quick: 0.7 }, { add: { shoulderUp: -3, o: 0.08, pitch: 2 }, s: 1.6, quick: 0.8 }] },
  // 用户可能怎么说：我都说割了她还慢吞吞的／她慌成这样我更怕了。
  // 眉头紧、眼睛睁大，一步就到你跟前，一只手伸过来，呼吸又浅又快；没有乱晃，没有往后退。
  urgent: { omega: [6.6, 13],
    first: [{ add: { wide: 0.3, browUp: 0.5, o: 0.3, open: 0.1, shoulderUp: 12, torsoPitch: -9, forward: -34, reach: -1 }, s: 0.28, quick: 1.7 }, { add: { torsoPitch: 5, forward: 14, o: 0.1 }, s: 0.8, quick: 1.4 }],
    hold: { torsoPitch: 19, neckPitch: 0, pitch: 0.5, roll: 2, forward: 62, dip: 14, shoulderUp: 9, sad: 0.95, browUp: 0.38, wide: 1, down: 0.15, open: 0.24, o: 0.36, hush: 1, chest: 1, reach: 1, hold: 1, breath: 1.7, rate: 0.8, worse: 1 },
    beats: [{ add: { eyeYaw: 2.6 }, s: 0.7 }, { add: { eyeYaw: -2.6 }, s: 0.6 }, { add: { torsoPitch: 3, forward: 6, roll: 4, o: 0.12 }, s: 1.0, quick: 0.9 }, { add: { roll: -3, pitch: 2.5, eyePitch: 2, o: -0.1 }, s: 0.8, quick: 0.9 }, { add: { torsoPitch: -2, shoulderUp: 3, o: 0.12 }, s: 0.8 }] },
  // 用户可能怎么说：我说没事了她还绷着／她一下子就嘻嘻哈哈了。
  // 肩膀提起来（眼睛不闭、不垂，松下来也还睁着：闭着张嘴像大笑，半垂着像不耐烦、像在打量你），再整个落下去，长长吐一口气；然后看着你，嘴角只动一点。
  eased: { omega: [2.6, 5],
    first: [{ add: { shoulderUp: 13, torsoPitch: -3, pitch: -3, wide: 0.25, open: 0.08 }, s: 1.0, quick: 1 }, { add: { shoulderUp: -4, torsoPitch: 4, pitch: 8, neckPitch: 3, o: 0.3 }, s: 2.2, quick: 0.9 }, { add: { shoulderUp: -2, pitch: 4, o: 0.12, lets: 1 }, s: 1.6, quick: 0.8 }, { add: { lets: 1, smile: 0.12 }, s: 3.2, quick: 0.8 }],
    hold: { torsoPitch: 5, roll: 3, forward: 14, sad: 0.6, browUp: 0.1, wide: 0.4, smile: 0.2, hush: 0.95, chest: 0.9, breath: 0.1, rate: 0.6 },
    beats: [{ add: { pitch: 2, chest: -0.9, lets: 1, smile: 0.12 }, s: 2.4 }, { add: { roll: 2, smile: 0.16, chest: -0.9, lets: 1 }, s: 2.2, quick: 0.8 }] },
  // 用户可能怎么说：后来她老看我／一转头就当没事了。
  // 不演了，只是还守着：身子朝着你，眉心没有完全松开，笑得很轻。
  kept: { omega: [1.8, 3.4], first: [],
    hold: { torsoPitch: 4, roll: 4, forward: 9, sad: 0.42, browUp: 0.12, smile: 0.16, hush: 0.7, rate: 0.75 },
    beats: [{ add: {}, s: 5 }, { add: { roll: 3, pitch: 2, eyePitch: 0.8, sad: 0.12 }, s: 3.2, quick: 0.8 }, { add: { roll: -5, torsoPitch: 1.5 }, s: 4.4, quick: 0.7 }, { add: { shoulderUp: -3, pitch: 2.5, lids: 0.12 }, s: 2.4, quick: 0.7 }] },
});

export const WORRY_LOOK_KNOBS = Object.freeze({
  /** 她的呼吸：每秒几次（平常、急到头），肩膀起落多少（身高的千分之几）。 */
  breath: Object.freeze({ hz: [0.28, 0.62] as const, up: 2.6, most: 1.7, mouth: 0.14 }),
  /** 用户可能怎么说：我摸着她、她在说话，她还一直做那些动作。怎么调：碰她、说话、演着别的时，身体和脸各留几成。眼睛一直在你身上，不让。 */
  yields: Object.freeze({ none: { body: 1, face: 1 }, touched: { body: 0.55, face: 0.7 }, speaking: { body: 0.9, face: 0.85 }, shown: { body: 0.8, face: 0.55 } }),
  /** 用户可能怎么说：她凑过来时低着头翻眼看我，像在审我。怎么调：身子前倾多少，脸就抬回来几成。 */
  faceUp: 1.15,
  /** 用户可能怎么说：没事了，她的眼睛还盯着我不跟鼠标。怎么调：没事以后，鼠标多快又能牵动她的眼睛（每秒）。急着的时候，鼠标牵动得不会比我说那句话时更多。 */
  pullBack: 3,
  /** 用户可能怎么说：她正吃醋、脸偏着，我说了险话，她的眼睛先往外甩了一下。怎么调：多快改成按她脸真正转到了哪来留住眼睛（越大越快）。 */
  holdsBy: 7,
  /** 用户可能怎么说：她怎么不伸手／她伸着手像端东西。怎么调：伸手的劲头（drive.ts reach）到多少才把手伸向你；不到的，另一只手也按到胸口，叠在这只手上。 */
  reachesFrom: 0.95,
  /** 用户可能怎么说：已经做了她也只是按着胸口。怎么调：不马上伸手的，另一只手迟一点还是伸出来（lateS 秒）；害羞到 halfFrom 的，只敢伸到一半（half），停在那儿等你。两只手攥到领口试过：近处看手和脖子连成一片，像掐着自己。 */
  halfFrom: 0.4, half: 0.55, lateS: 1.1, /** 迟一点才伸的那只手有多高（0 低、掌心朝上；1 高，像要碰你的脸）。 */ lateHigh: 0,
  /** 叠上去的那只手在那只手外面多少（米：往下、往前）。 */
  over: Object.freeze({ down: 0.04, out: 0.04 }),
  /** 模型没有单独的「睁大眼」、只能用「惊讶」代替时，睁眼留几成：惊讶会把瞳孔缩小、眉毛抬平，看着像在审人。 */
  wideBySurprise: 0.2,
  /** 用户可能怎么说：我说了已经做了，她像在凶我。怎么调：VRoid 那种脸最急的时候，愁眉留几成、抬眉加多少、张嘴留几成。愁眉开满会压到睁大的眼皮上，嘴又张得宽，近处看是在指责人。 */
  frightFace: Object.freeze({ sad: 0.7, browUp: 0.24, open: 0.45, o: 1, down: 0.6 }),
  /** 你的鼠标还能带走她的目光几成：她看的是你，不是鼠标。 */
  cursor: 0.3,
  /** 旁边的人说的：她关心，不靠那么近、不伸手。 */
  visitor: Object.freeze({ body: 0.55, face: 0.75, hands: 0 }),
  /** 从别处换过来那一下，头最多偏开你多少度（她本来的站姿算在内）。 */
  furthestYaw: 8,
  /** 每一段的长短差几成。 */
  vary: 0.25,
});

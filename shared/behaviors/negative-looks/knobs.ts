/**
 * 功能：不高兴和惊讶一眼看得出（I-314，默认关，实验功能）
 *
 * Angles in degrees (pitch + = down / forward, yaw + = her left, roll + = toward her left shoulder), shoulders and hips in thousandths of her height, face and hands
 * 0–1. `first`: played once as it begins; then `hold`, with `beats` going round on it. Told apart by what she does with her whole body, since a fringe hides half a brow:
 *  - angry: all at once, her shoulders up, her hands shut or her arms folded, straight at you; then off with her head, and back;
 *  - sad: all of it goes down, slowly, with one long breath; her eyes on the floor; one look up at you, and down again;
 *  - hurt, one who shows it all: her head a little down and her eyes, open, up at you, her brows and mouth sorry for herself, her hands shut before her. One who will not
 *    say so read as cold in eight versions (docs/claude/2026-12-28-negative-looks.md), and a quiet one's was read right as it was: both keep theirs (../hurt-look/).
 */
export const NEGATIVE_CHANNELS = ['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw', 'torsoRoll', 'shoulderUp', 'shoulderIn', 'forward', 'dip', 'lateral',
  'angry', 'crossEyes', 'crossMouth', 'sad', 'sadEyes', 'sadMouth', 'down', 'pout', 'puff', 'narrow', 'lids', 'browUp', 'open', 'blush', 'hush',
  'atUser', 'eyeYaw', 'eyePitch', 'fists', 'limp', 'fold', 'hold', 'heel', 'shake', 'breath'] as const;
export type NegativeChannel = typeof NEGATIVE_CHANNELS[number];
export type NegativePose = Record<NegativeChannel, number>;
export type NegativePart = Readonly<Partial<NegativePose>>;
export const NEGATIVE_BODY: ReadonlySet<NegativeChannel> = new Set(['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw', 'torsoRoll', 'shoulderUp', 'shoulderIn', 'forward', 'dip', 'lateral', 'heel', 'shake', 'breath']);
export const NEGATIVE_HANDS: ReadonlySet<NegativeChannel> = new Set(['fists', 'limp', 'fold', 'hold']);
export const NEGATIVE_EYES: ReadonlySet<NegativeChannel> = new Set(['atUser', 'eyeYaw', 'eyePitch']);
export const NEGATIVE_SIDED: ReadonlySet<NegativeChannel> = new Set(['yaw', 'roll', 'neckYaw', 'torsoYaw', 'torsoRoll', 'lateral', 'eyeYaw']);

/** `quick`: how much quicker than this look's own pace she gets there. */
export interface NegativeBeat { readonly add: NegativePart; readonly s: number; readonly quick?: number }
export interface NegativeLook { readonly first: readonly NegativeBeat[]; readonly hold: NegativePart; readonly beats: readonly NegativeBeat[]; /** Body, face (critically damped, 1/s). */ readonly omega: readonly [number, number] }
export const NEGATIVE_KINDS = ['angry', 'sad', 'hurt'] as const;
export type NegativeKind = typeof NEGATIVE_KINDS[number];
/** Which way she is it, from her dispositions (../hurt-look/temper.ts): 嘴硬 / 安静下来 / 都写在身上. */
export type NegativeWay = 'stubborn' | 'quiet' | 'turned';

export const NEGATIVE_LOOK: Readonly<Record<NegativeKind, Partial<Readonly<Record<NegativeWay, NegativeLook>>>>> = Object.freeze({
  angry: {
    // 用户可能怎么说：活泼的她生气看不出来／太凶
    // 怎么调：first 是一下子绷起来（肩、拳头、往前一步），然后气鼓鼓地看着你，隔一阵「哼」地扭头，又忍不住看回来
    turned: { omega: [9, 15],
      first: [{ add: { torsoPitch: 6, forward: 10, shoulderUp: 8, pitch: -2 }, s: 0.5, quick: 1.4 }, { add: { dip: 9, shoulderUp: -4 }, s: 0.18, quick: 1.8 }, { add: { shoulderUp: 6 }, s: 0.2, quick: 1.8 }, { add: { dip: 7, shoulderUp: -3 }, s: 0.18, quick: 1.8 }],
      hold: { torsoPitch: 9, pitch: 3, neckPitch: -3, shoulderUp: 13, forward: 12, angry: 1, crossEyes: 1, crossMouth: 1, pout: 0.7, puff: 0.6, blush: 0.4, hush: 1, atUser: 1, fists: 1, breath: 1.6, shake: 0.5 },
      beats: [{ add: {}, s: 2.4 }, { add: { yaw: 26, torsoYaw: 14, pitch: -9, torsoPitch: -6, forward: -8, shoulderUp: 4, atUser: -1, eyeYaw: 8, lids: 0.75, puff: -0.6 }, s: 1.5, quick: 1.1 }, { add: { yaw: 22, torsoYaw: 13, pitch: -5, torsoPitch: -5, forward: -8, puff: -0.6 }, s: 1.3 }, { add: { roll: 4 }, s: 1.8, quick: 1 }, { add: { dip: 7, shoulderUp: -3 }, s: 0.2, quick: 1.6 }, { add: { shoulderUp: 4 }, s: 0.9, quick: 1.4 }] },
    // 用户可能怎么说：冷一点的她生气像不屑／像没事
    // 怎么调：抱起胳膊，重心压在一条腿上，眼睛从眉头底下直直看着你；一口气把肩提起来又重重放下、往前逼一点；再把脸转开、换条腿，眼角还瞪着你（闭眼或看别处会像冷淡；站着不动会像没事）
    stubborn: { omega: [7, 13],
      first: [{ add: { pitch: -9, shoulderUp: 9 }, s: 0.3, quick: 1.6 }],
      hold: { pitch: -2, roll: 6, torsoPitch: 8, torsoYaw: 17, torsoRoll: -4, lateral: 16, shoulderUp: 13, forward: 10, angry: 1, crossEyes: 1, crossMouth: 1, narrow: 0.12, blush: 0.4, hush: 1, atUser: 1, fold: 1, breath: 1.7, shake: 0.4 },
      beats: [{ add: { heel: 1 }, s: 1.5 }, { add: { pitch: -8, torsoPitch: -9, shoulderUp: 14 }, s: 0.6, quick: 1.4 }, { add: { pitch: -2, torsoPitch: 7, shoulderUp: -14, forward: 10 }, s: 1.3, quick: 1.6 }, { add: { yaw: 22, torsoYaw: 8, roll: -9, lateral: -26, torsoRoll: 7, shoulderUp: -3, pitch: -5, torsoPitch: -4 }, s: 1.6, quick: 1 }, { add: { yaw: -3, roll: 3, pitch: 2, forward: 5, heel: 1 }, s: 2.2, quick: 1.2 }] },
    // 用户可能怎么说：安静的她生气像难过
    // 怎么调：不说话，低一点头从刘海底下瞪你，肩缩着、手攥着，越忍越抖；然后把脸别开
    quiet: { omega: [7, 13],
      first: [{ add: { shoulderUp: 6, pitch: -4 }, s: 0.4, quick: 1.3 }],
      hold: { pitch: 9, neckPitch: 2, torsoPitch: 3, shoulderUp: 15, shoulderIn: 6, angry: 1, crossEyes: 1, crossMouth: 1, puff: 0.7, blush: 0.15, hush: 1, atUser: 1, fists: 1, breath: 1.3, shake: 1 },
      beats: [{ add: {}, s: 2.8 }, { add: { yaw: 24, torsoYaw: 8, pitch: -3, atUser: -1, eyeYaw: 9 }, s: 1.9, quick: 1 }, { add: { yaw: 15, torsoYaw: 7 }, s: 1.5, quick: 0.9 }, { add: { shoulderUp: 3 }, s: 2.2 }] },
  },
  sad: {
    // 用户可能怎么说：活泼的她难过像在闹别扭／看不出来
    // 怎么调：先吸一口气，然后整个人塌下去，两条胳膊垂着没力气，头直直垂着（再低脸就看不见了）；过好一阵才抬眼看你一下（老看你、歪着头会像委屈）
    turned: { omega: [3.4, 6],
      first: [{ add: { shoulderUp: 12, pitch: -10, neckPitch: -4 }, s: 0.5, quick: 1.5 }],
      hold: { pitch: 11, neckPitch: 6, roll: 3, torsoPitch: 6, shoulderUp: -6, shoulderIn: 4, dip: 7, sad: 1, sadEyes: 1, sadMouth: 1, down: 0.6, lids: 0.5, limp: 1, hush: 1, eyePitch: 20, breath: 0.8 },
      beats: [{ add: {}, s: 2.4 }, { add: { yaw: 9, pitch: 2, lids: 0.5 }, s: 1.6, quick: 0.8 }, { add: { pitch: -10, neckPitch: -6, lids: -0.2, atUser: 0.7, eyePitch: -16 }, s: 1.5, quick: 0.8 }, { add: { yaw: 7, shoulderUp: 7, pitch: -3 }, s: 1.1, quick: 0.9 }, { add: { yaw: 5, shoulderUp: -4, pitch: 3 }, s: 2, quick: 0.8 }] },
    // 用户可能怎么说：冷一点的她难过像不屑／像走神
    // 怎么调：头低下去、眼睛闭上一会儿，一只手抓着自己的胳膊；抬头时不看你，看上面忍一下，再看你一眼
    stubborn: { omega: [3, 6],
      first: [{ add: { shoulderUp: 8, pitch: -5 }, s: 0.5, quick: 1.3 }],
      hold: { pitch: 11, neckPitch: 6, roll: 6, torsoPitch: 6, shoulderUp: -7, shoulderIn: 9, dip: 4, sad: 1, sadEyes: 1, sadMouth: 1, down: 0.8, lids: 0.45, hush: 1, eyePitch: 18, hold: 1, breath: 0.8 },
      beats: [{ add: {}, s: 2.8 }, { add: { lids: 0.55, shoulderUp: 4 }, s: 1.7, quick: 0.8 }, { add: { pitch: -8, neckPitch: -5, lids: -0.4, browUp: 0.3, atUser: 1, eyePitch: -18 }, s: 2, quick: 0.8 }, { add: { yaw: 7, shoulderUp: -3 }, s: 2.8, quick: 0.8 }] },
    // 用户可能怎么说：安静的她难过像记仇
    // 怎么调：缩成小小的一团，低着头，闭一会儿眼；抬头时先抬脸再看你，不从眉毛底下看
    quiet: { omega: [3, 6],
      first: [{ add: { shoulderUp: 8, pitch: -5 }, s: 0.5, quick: 1.3 }],
      hold: { pitch: 10, neckPitch: 5, roll: 4, torsoPitch: 7, shoulderUp: -5, shoulderIn: 12, dip: 5, sad: 1, sadEyes: 0.5, sadMouth: 1, down: 0.8, lids: 0.4, hush: 1, eyePitch: 18, breath: 0.8 },
      beats: [{ add: {}, s: 2.8 }, { add: { yaw: -7, lids: 0.6, shoulderUp: 3 }, s: 2.2, quick: 0.8 }, { add: { pitch: -10, neckPitch: -5, lids: -0.3, atUser: 0.8, eyePitch: -18 }, s: 1.7, quick: 0.8 }, { add: { yaw: 6 }, s: 2.8, quick: 0.8 }] },
  },
  hurt: {
    // 用户可能怎么说：她委屈了看着像冷淡 / 委屈得太可怜了
    // 怎么调：头低一点、眼睛睁着从下面望着你（眼皮一垂就成了难过，脸一别开就成了冷淡），眉毛耷着、嘴角下撇，两只手攥着缩在身前；躲开一下又看回来
    turned: { omega: [6, 11],
      first: [{ add: { shoulderUp: 8, pitch: -8, browUp: 0.4, lids: -0.2 }, s: 0.5, quick: 1.4 }],
      hold: { pitch: 9, neckPitch: 5, roll: 5, torsoPitch: 4, shoulderUp: 14, shoulderIn: 13, dip: 6, sad: 1, sadEyes: 0.7, browUp: 0.5, sadMouth: 0.6, down: 1, pout: 0.5, puff: 0.35, blush: 0.3, hush: 1, atUser: 1, fists: 1, shake: 0.9, breath: 1.4 },
      beats: [{ add: {}, s: 2.3 }, { add: { yaw: -10, pitch: 4, atUser: -0.9, eyeYaw: -5, eyePitch: 14, lids: 0.45, shoulderUp: 4 }, s: 1.3, quick: 1.1 }, { add: { pitch: -2 }, s: 1.9 }, { add: { yaw: 6, atUser: -0.8, eyePitch: 16, lids: 0.6 }, s: 1.1, quick: 1 }] },
  },
});

export const NEGATIVE_LOOKS = Object.freeze({
  // 用户可能怎么说：把生气、难过、惊讶的新样子关掉，换回以前的
  // 怎么调：false（默认）= 和没有它时逐帧一样；你看过前后对照点头以后改成 true
  enabled: false,
  /** 强度到多少才算开始（那一下 first 从这里起）。 */
  begins: 0.25,
  /** 随角色：大小 = 1 + perPoint ×（表情强度和动作幅度的平均 − 50），夹在 low～high。 */
  character: { perPoint: 0.004, low: 0.88, high: 1.12 },
  /** 她的数（−1～1，和自己的基线比）：N 高更大更快；O 高更早看回来。 */
  lively: { size: 0.15, speed: 0.3 }, close: { looks: 0.35 },
  /** 困了小一点慢一点，眼皮沉。 */
  tired: { from: 0.5, full: 0.9, size: 0.35, speed: 0.35, lids: 0.18 },
  /** 不耐烦地点脚：脚跟抬多高（弧度）、一秒几下。 */
  tap: { up: 0.24, hz: 1.9 },
  /** 一直绷着会像摆拍：过了 afterS 秒，用 overS 秒收到 keep。 */
  settle: { afterS: 40, overS: 30, keep: 0.8 },
  /** 被哄过几次，收掉多少（1 − e^(−n·by)），最多收掉 most。 */
  coaxed: { by: 0.7, most: 0.55 },
  /** 用户可能怎么说：我摸她她还绷着／她说话时看不出在生气。怎么调：身体、脸、看别处、手，各留几成。 */
  yields: { none: { body: 1, face: 1, away: 1, hands: 1 }, touched: { body: 0.25, face: 0.1, away: 0, hands: 0.2 }, speaking: { body: 0.85, face: 0.9, away: 0.4, hands: 1 },
    shown: { body: 0.5, face: 0.2, away: 0.3, hands: 0.4 }, listening: { body: 0.85, face: 0.9, away: 0.3, hands: 1 }, walking: { body: 0.45, face: 1, away: 0.3, hands: 0 } },
  /** 句子之间的停顿不来回变（秒）。 */
  afterWordsS: 1.2,
  omega: { eyes: 11, hands: 5.5, touched: 10, leaves: 2.6 },
  /** 脸最多转开、低下多少度（连她本来的站姿算在内）；转身至少留 least 成。 */
  furthest: { yaw: 42, down: 38, least: 0.35 },
  /** 每一段的长短差几成。 */
  vary: 0.25,
  /** 系统要求「减少动态效果」时，一段段的动作留几成。 */
  lessMotion: 0.35,
});

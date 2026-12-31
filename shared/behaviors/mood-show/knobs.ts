/**
 * 功能：心情看得出来（难过、开心、不满、想念、困、无聊、害羞各有各的姿态）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 量法和方案：docs/claude/2026-12-23-mood-you-can-see.md，做法和前后对照：docs/claude/2026-12-23-mood-show.md。角度是度（pitch 正 = 低头 / 往前，
 * yaw 正 = 往她左边转，roll 正 = 往她左肩歪），肩和膝盖的起落是身高的千分之几，脸是 0～1。数都是「满强度、表情强度 50 的角色」的净值。
 */

/** 一个时刻要什么。身体、脸、眼神。`atUser`：看着你几成；`eyeYaw / eyePitch`：不看你时看哪（度）；`hush`：压住待机的笑几成；`openEyes`：平时那点眯眼收掉几成。 */
export const SHOW_CHANNELS = ['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw', 'torsoRoll', 'shoulderUp', 'shoulderIn', 'dip',
  'smile', 'smileEyes', 'open', 'o', 'pucker', 'down', 'sad', 'angry', 'narrow', 'lids', 'browUp', 'wide', 'blush',
  'atUser', 'eyeYaw', 'eyePitch', 'hush', 'openEyes'] as const;
export type ShowChannel = typeof SHOW_CHANNELS[number];
/** What her body does (the rest is her face and her look). */
export const SHOW_BODY: ReadonlySet<ShowChannel> = new Set(['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw', 'torsoRoll', 'shoulderUp', 'shoulderIn', 'dip']);
export type ShowPose = Record<ShowChannel, number>;
export type ShowPart = Readonly<Partial<ShowPose>>;
export const SHOW_MOODS = ['heavy', 'bright', 'tense', 'missing', 'sleepy', 'bored', 'shy'] as const;
export type ShowMood = typeof SHOW_MOODS[number];

/** 一段：样子、多久（秒）、眼睛和身体到位有多快（1 = 平常）。 */
export interface ShowBeat { readonly add: ShowPart; readonly s: number; readonly quick?: number }
export interface ShowLook { /** 一直在的样子。 */ readonly hold: ShowPart; /** 轮着来的几段，加在 hold 上。 */ readonly beats: readonly ShowBeat[] }

export const MOOD_SHOW_KNOBS = Object.freeze({
  // 用户可能怎么说：她难过和开心看着一个样／把心情的新样子关掉，换回以前的
  // 怎么调：false（默认）= 和没有它时逐字节一样；你看过前后对照图点头以后改成 true
  enabled: false,

  /** 哪个数到多少开始看得出来、多少是满（和她自己基线的差，点；B、M 是 0～100，困用 sleepyOf）。 */
  from: {
    // 用户可能怎么说：她动不动就一脸难过／她明明很想我，看不出来
    // 怎么调：[开始, 满]。难过：想念涨到这里，或 D 低这么多
    heavyM: [46, 70] as readonly [number, number], heavyD: [9, 34] as readonly [number, number],
    // 怎么调：开心：0.7×D 高多少 + 0.3×E 高多少
    brightDE: [5, 18] as readonly [number, number],
    // 怎么调：不满（没有委屈时）：C 高这么多，并且 D 或 O 低这么多
    tenseC: [6, 20] as readonly [number, number], tenseLow: [2, 12] as readonly [number, number],
    // 怎么调：想念：想念的数在这一段；再高就让给难过
    missingM: [16, 40] as readonly [number, number], missingGivesWay: [48, 70] as readonly [number, number],
    // 怎么调：害羞：C 高这么多，并且 O 高这么多
    shyC: [3, 12] as readonly [number, number], shyO: [3, 12] as readonly [number, number],
    // 怎么调：无聊：无聊的数
    boredB: [50, 86] as readonly [number, number],
  },

  /** 随角色：大小 = base + perPoint ×（表情强度和动作幅度的平均 − 50），夹在 low～high。克制的人小一点，但不会小到看不见。 */
  character: {
    // 用户可能怎么说：克制的角色演得太过／太平
    base: 1, perPoint: 0.0055, low: 0.8, high: 1.14,
  },

  /** 一直保持一个样子会像摆拍：满强度过了 afterS 秒，用 overS 秒收到这几成。 */
  settle: {
    // 用户可能怎么说：她怎么一直垂头丧气／她一无聊就歪着头叹气没完
    afterS: 180, overS: 60,
    keep: { heavy: 0.85, bright: 0.8, tense: 0.85, missing: 0.75, sleepy: 1, bored: 0.6, shy: 0.7 } as Readonly<Record<ShowMood, number>>,
  },

  /** 让开：身体、脸、看别处，各留几成。 */
  yields: {
    // 用户可能怎么说：我摸她她还在发愁／她说话时表情僵着
    none: { body: 1, face: 1, away: 1 }, touched: { body: 0.2, face: 0, away: 0 }, speaking: { body: 0.55, face: 0.5, away: 0.3 },
    // 怎么调：在演别的表情（shown）；你在打字、她在听或在想（listening）；她在走路（walking）
    shown: { body: 0.5, face: 0.15, away: 0.2 }, listening: { body: 0.7, face: 0.8, away: 0.25 }, walking: { body: 0.4, face: 1, away: 0.3 },
  },

  // 用户可能怎么说：她说话的时候，每停一下脸就变一次
  // 怎么调：她的话停了以后，再当她在说话这么久（秒）：句子之间的停顿不来回变
  afterWordsS: 1.4,
  /** 系统里打开了「减少动态效果」：样子还在，一段一段的动作只留这几成，也不突然快起来。 */
  // 用户可能怎么说：我关了系统动画，她还是点头颠来颠去
  lessMotion: 0.3,

  /** 到位有多快（临界阻尼，1/秒）：身体、脸、眼睛；手碰她时；心情本身进出。 */
  omega: {
    // 用户可能怎么说：她变脸太快／她半天才反应过来
    body: 2.6, face: 4.5, eyes: 8, touched: 10, mood: 1.5,
  },
  /** 头和身子加起来：最多低多少度、最多转开多少度（连她本来站的方向算在内），脸始终看得见；转身至少留 least 成。 */
  furthest: {
    // 用户可能怎么说：看不见她的脸了
    down: 21, yaw: 34, least: 0.35,
  },
  /** 待着时头的节奏、待机的晃动在这层满的时候留几成（不清零：不能像摆拍）。 */
  idle: { rhythm: 0.35, rate: { heavy: 0.6, bright: 1.12, tense: 0.6, missing: 0.75, sleepy: 0.7, bored: 0.75, shy: 1 } as Readonly<Record<ShowMood, number>> },

  /** 每种心情的样子。 */
  looks: {
    // 用户可能怎么说：她难过的时候看不出来／难过演得太过
    // 怎么调：头低着歪一点、肩垂下去往里收，眼睛往下看、快合上（半睁着斜看像在瞪人）；隔一阵睁开眼抬头看你一次，又低回去
    heavy: { hold: { pitch: 9, neckPitch: 6, roll: 6, torsoPitch: 1.5, shoulderUp: -9, shoulderIn: 8, sad: 1, down: 0.85, lids: 0.7, hush: 1, eyePitch: 22 },
      beats: [{ add: {}, s: 5 }, { add: { pitch: -5, neckPitch: -4, lids: -0.66, atUser: 1, eyePitch: -22 }, s: 2.4, quick: 0.8 }, { add: { yaw: 4, lids: 0.32 }, s: 1.9, quick: 0.7 }, { add: { yaw: 4 }, s: 2.6 }, { add: { pitch: -4, neckPitch: -3, lids: -0.64, atUser: 1, eyePitch: -22 }, s: 1.8, quick: 0.8 }] },
    // 用户可能怎么说：她开心的时候不像开心／笑得太夸张
    // 怎么调：下巴抬一点、头歪向一边再换边，轻快地颠两下；笑眼一阵一阵弯起来，不停在半闭
    bright: { hold: { pitch: -3, torsoPitch: -2.5, shoulderUp: 1, smile: 0.95, blush: 0.22, browUp: 0.3, atUser: 1, openEyes: 1 },
      beats: [{ add: { roll: 8, torsoRoll: 1.5, open: 0.12 }, s: 1.9, quick: 1.4 }, { add: { roll: 8, torsoRoll: 1.5, smileEyes: 1, dip: 5 }, s: 0.32, quick: 2.4 }, { add: { roll: 7, smileEyes: 1, open: 0.5 }, s: 0.32, quick: 2.4 },
        { add: { roll: 7, smileEyes: 1, dip: 5, open: 0.4 }, s: 0.32, quick: 2.4 }, { add: { roll: 6, open: 0.55 }, s: 1.3, quick: 1.4 }, { add: { roll: -7, torsoRoll: -1.5 }, s: 2.6, quick: 1.2 }, { add: { roll: -7, smileEyes: 1, open: 0.3 }, s: 1, quick: 1.4 }] },
    // 用户可能怎么说：她生气看不出来／她太凶
    // 怎么调：身子侧开、眼睛斜着看你，肩绷着，几乎不动
    tense: { hold: { torsoYaw: 13, yaw: 6, pitch: -3, roll: -3, shoulderUp: 4, angry: 0.75, down: 0.75, narrow: 0.45, hush: 1, atUser: 1 },
      beats: [{ add: {}, s: 3.4 }, { add: { atUser: -1, yaw: 9, eyeYaw: 16, lids: 0.2 }, s: 2.4, quick: 1.5 }, { add: {}, s: 4.2, quick: 1.5 }, { add: { atUser: -1, yaw: 7, eyeYaw: 14 }, s: 1.8, quick: 1.5 }] },
    // 用户可能怎么说：她想我的时候看不出来／想我的样子和难过一样
    // 怎么调：头歪着、身子往你这边来，低一点头、眼睛往上望着你；一会儿望向远处，再回来，看见你就笑一点
    missing: { hold: { roll: 9, torsoPitch: 4, torsoRoll: 2, pitch: 6, shoulderIn: 4, sad: 0.5, smile: 0.3, browUp: 0.25, blush: 0.25, hush: 0.9, atUser: 1, openEyes: 1 },
      beats: [{ add: {}, s: 3.4 }, { add: { atUser: -1, yaw: 14, pitch: -9, roll: -4, smile: -0.2, sad: 0.2, eyeYaw: 10, eyePitch: -7, lids: 0.14, shoulderUp: 4 }, s: 2.8, quick: 0.8 }, { add: { shoulderUp: -4, smile: 0.3, sad: -0.1 }, s: 2.4, quick: 1.1 }] },
    // 用户可能怎么说：她困了看不出来／老是点头像坏了
    // 怎么调：眼皮越来越沉、头慢慢栽下去，忽然惊醒；隔一阵打个哈欠
    sleepy: { hold: { roll: 4, shoulderUp: -4, shoulderIn: 4, lids: 0.54, hush: 1, sad: 0.15, down: 0.22, eyePitch: 8 },
      beats: [{ add: { pitch: 5, neckPitch: 2, lids: 0.12 }, s: 1.6, quick: 0.6 }, { add: { pitch: 15, neckPitch: 8, roll: 3, lids: 0.46 }, s: 3, quick: 0.5 }, { add: { pitch: -3, lids: -0.24, browUp: 0.6 }, s: 0.8, quick: 2.6 }, { add: { lids: 0.05 }, s: 1.5, quick: 1 }] },
    // 用户可能怎么说：她无聊的样子像不高兴／老叹气
    // 怎么调：头歪向一边、转开，眼睛到处看，没精打采；隔一阵叹口气，肩抬起来再垮下去
    bored: { hold: { roll: 10, yaw: 9, pitch: 1, torsoRoll: 2.5, torsoYaw: 3, narrow: 0.6, down: 0.22, lids: 0.12, hush: 1 },
      beats: [{ add: { eyeYaw: 14, eyePitch: -6 }, s: 2.3 }, { add: { yaw: -26, roll: -21, torsoYaw: -5, torsoRoll: -5, eyeYaw: -13, eyePitch: 2 }, s: 2.9, quick: 0.55 }, { add: { shoulderUp: 9, pitch: -4, eyePitch: -5, lids: 0.2 }, s: 1.4, quick: 0.7 },
        { add: { shoulderUp: -9, pitch: 6, eyePitch: 8, o: 0.2, lids: 0.45, down: -0.15 }, s: 1.5, quick: 1.1 }, { add: { atUser: 1, yaw: -6 }, s: 2 }] },
    // 用户可能怎么说：她害羞看不出来／害羞得太夸张
    // 怎么调：肩缩起来、头低着往旁边躲，脸红；偷看你一眼，马上又躲开
    shy: { hold: { pitch: 7, neckPitch: 3, yaw: 12, neckYaw: 3, roll: -5, torsoYaw: 5, shoulderUp: 10, shoulderIn: 7, sad: 0.4, smile: 0.42, pucker: 0.1, blush: 0.5, lids: 0.14, hush: 0.5, eyeYaw: 15, eyePitch: 9 },
      beats: [{ add: {}, s: 2.6 }, { add: { atUser: 1, yaw: -3, pitch: 1, lids: -0.14, browUp: 0.3 }, s: 1.0, quick: 1.7 }, { add: { pitch: 3, yaw: 3, lids: 0.12, blush: 0.15 }, s: 2.9, quick: 1.5 }, { add: { atUser: 1, yaw: -2, lids: -0.14, browUp: 0.3 }, s: 0.8, quick: 1.7 }] },
  } as Readonly<Record<ShowMood, ShowLook>>,

  /** 哈欠：困了以后第几秒打第一个；之后每次隔得更久（秒），从头排起，最后一个一直用。 */
  yawn: {
    // 用户可能怎么说：她老打哈欠／她困了怎么不打哈欠
    firstS: 9, everyS: [16, 30, 55, 90] as readonly number[],
    beats: [{ add: { pitch: -4, o: 0.4, open: 0.15, lids: 0.2, sad: 0.3, down: -0.22 }, s: 0.7, quick: 1 }, { add: { pitch: -7, neckPitch: -3, o: 0.8, open: 0.5, lids: 0.6, sad: 0.6, down: -0.22, shoulderUp: 8 }, s: 1.7, quick: 1 }, { add: { pitch: 2, o: 0.15, lids: 0.3, sad: 0.2, shoulderUp: -3 }, s: 0.8, quick: 1 }] as readonly ShowBeat[],
  },
  // 用户可能怎么说：她开心的时候眼睛半闭着像困了
  // 怎么调：笑眼只在这一段里过渡，两头是全睁和全弯，不停在半闭
  smileEyesBetween: [0.35, 0.62] as readonly [number, number],
  // 用户可能怎么说：她闭着眼，眼皮底下漏一条眼珠
  // 怎么调：眼皮过了前一个数就往全合上走，到后一个数全合；不停在只剩一条缝的地方
  lidsShutBetween: [0.72, 0.82] as readonly [number, number],
  /** 每一段的长短每次差几成（不然像循环播放）。 */
  vary: 0.22,
});
export type MoodShowKnobs = typeof MOOD_SHOW_KNOBS;

/**
 * 功能：她的动法（I-302 第一轮）：角色自己的数定她"爱做多大、多快、多常"
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 模型决定"能做多大"（每个模型自己的比例），角色决定"爱做多大、多快、多常"：这里的系数都乘在模型自己的量上，
 * 不读任何一个模型的数。倾向 50 = 系数 1 = 现在的样子。记录：docs/claude/2026-12-15-i302-motion-style.md。
 *  - 已经读卡的层（连续表情、程序化小动作、头部节奏、聊天手势、待机小动作）：公式照旧，只加上"你拖过的倾向减去从卡上推出的倾向"
 *    那一段差按下表换成的系数；没拖过、或拖回原值，这段差是 0，逐帧和现在一样。
 *  - 新补的三层（表演层弹簧的快慢和幅度、边说边演的拍子疏密、眨眼的底子）：按倾向本身（拖过的值，没拖过就是从卡上推的）查下表，
 *    放在 `enabled` 开关后面，默认关。
 */
/**
 * Her six dispositions by id: the same list as I-037's DISPOSITION_IDS (shared/mood; tests/motion-style.test.ts checks they stay the same).
 * Kept here, not imported: this folder sits under shared/stage, and shared/mood's page imports shared/stage (an import cycle at start-up).
 */
export const MOTION_DISPOSITIONS = ['shy', 'clingy', 'lively', 'soothable', 'volatile', 'restrained'] as const;
export type DispositionId = typeof MOTION_DISPOSITIONS[number];
export type Dispositions = Readonly<Record<DispositionId, number>>;

/** The axes a disposition moves: how big, how quick (springs, blinks), how often, and the approach-type moves (her head brought toward you). */
export type MotionAxis = 'size' | 'speed' | 'often' | 'approach';
export type MotionAxisSlopes = Readonly<Record<MotionAxis, number>>;

/**
 * What her card says about her body, as distances from the default card (-1..1; every one 0 on a default card): posture and playful
 * from intensity, vigour (D, E), quickness (D, N) and tension (C) from the mood baseline.
 */
export type CardTrait = 'posture' | 'playful' | 'vigour' | 'quickness' | 'tension';
export type CardSlopes = Readonly<Record<MotionAxis, Readonly<Partial<Record<CardTrait, number>>>>>;
export type AxisRange = Readonly<Record<MotionAxis, readonly [number, number]>>;

export interface MotionStyleKnobs {
  readonly enabled: boolean;
  readonly join: boolean;
  readonly low: number;
  readonly high: number;
  readonly map: Readonly<Record<DispositionId, MotionAxisSlopes>>;
  readonly card: CardSlopes;
  readonly shown: AxisRange;
}

const none: MotionAxisSlopes = Object.freeze({ size: 0, speed: 0, often: 0, approach: 0 });

export const MOTION_STYLE_KNOBS: MotionStyleKnobs = Object.freeze<MotionStyleKnobs>({
  // 用户可能怎么说：活泼的角色和安静的角色，说话时的身体、眨眼、拍子都一个样
  // 怎么调：true = 新补的三层（表演层的弹簧、说话拍子的疏密、眨眼的底子）跟着角色的倾向走；false（默认）= 这三层和以前一样
  enabled: false,
  // 用户可能怎么说：我在角色页拖了"活泼"，她的表情和小动作一点没变
  // 怎么调：true = 已经读卡的层也跟着你拖过的那一段差走（没拖过的角色不受影响）；false（默认）= 只看卡上的数，和以前一样
  // 默认关（12-19）：开发配置里有两个角色存过的倾向和卡上推出的不一样（含当前角色），打开会让她们今天的动作小约一成、慢、少
  join: false,
  // 用户可能怎么说：性格一拉到头，她的动作就怪了／拉到头也看不出区别
  // 怎么调：几项倾向叠在一起后，每样系数最小、最大是多少（1 = 现在的样子；方案定 0.8～1.2）
  low: 0.8, high: 1.2,
  map: {
    // 每一项写"这项倾向在 100 时，幅度、快慢、多少、靠近各改多少"（0.15 = 大 15%）；0 时反过来同样多；50 不改。
    // 用户可能怎么说：活泼的她动作不够多、不够快
    // 怎么调：活泼高时 幅度 size、快慢 speed、多少 often 各加多少（方案：大一点、快一点、多一点）
    lively: { size: 0.15, speed: 0.12, often: 0.2, approach: 0 },
    // 用户可能怎么说：克制的她动作还是很多、表情还是很满
    // 怎么调：克制高时 幅度、多少各减多少（方案：小一点、少一点，快慢不变）
    restrained: { size: -0.15, speed: 0, often: -0.2, approach: 0 },
    // 用户可能怎么说：情绪起伏大的她，表情动作来得慢、收得也慢
    // 怎么调：情绪起伏高时 快慢加多少（方案：来得快、收得也快；弹簧更快、眨眼更短）
    volatile: { size: 0, speed: 0.15, often: 0, approach: 0 },
    // 用户可能怎么说：黏人的她说话时也不往我这边凑
    // 怎么调：黏人高时 靠近类的动作（说话起句时头往你这边送）大多少
    clingy: { size: 0, speed: 0, often: 0, approach: 0.2 },
    // 害羞（先收后放）、好哄：第一轮不接（方案第二轮）
    shy: none,
    soothable: none,
  },
  // 用户可能怎么说：两个性格差很远的角色，动起来还是看不出区别
  // 怎么调：角色卡本身对动法的影响（和上面的倾向相乘）。每个数是那一样"离默认卡最远时改多少"：posture 动作幅度、playful 俏皮劲（卡上的
  // 表现强度）；vigour 劲头（D、E 基线）、quickness 快慢（D、N 基线）、tension 紧张（C 基线）。默认卡每一样都是 0，即和现在一样
  card: {
    size: { posture: 0.35, vigour: 0.3, tension: -0.2 },
    speed: { quickness: 0.5 },
    often: { posture: 0.2, playful: 0.2, quickness: 0.2 },
    approach: {},
  },
  // 用户可能怎么说：打开以后她动得太夸张／慢得像卡住
  // 怎么调：卡和倾向合在一起以后，每样最小、最大是多少。快慢收得窄：太慢像卡住，太快像抽
  shown: { size: [0.65, 1.35], speed: [0.8, 1.25], often: [0.65, 1.35], approach: [0.8, 1.2] },
});

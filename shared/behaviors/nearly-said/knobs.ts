/**
 * 功能：话到嘴边（nearly-said，docs/claude/2026-12-25-more-fresh.md）
 *
 * 你在她的输入框里写了一句，停了停，又全删掉，没发。她看见了：眼睛不马上挪开，等你一会儿；过一阵再看你一眼。她不出声，也不问模型。
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。时间是秒，角度是弧度（pitch 正 = 低头）。
 */
export const NEARLY_SAID = Object.freeze({
  // 用户可能怎么说：我删掉的话她别管／我想让她看出来我有话没说
  // 怎么调：总开关，出厂关；住着的开发版由「实验功能」打开
  enabled: false,

  // 用户可能怎么说：我只是打错字删掉，她就盯着我／我写了一整句又删了，她没反应
  // 怎么调：minChars＝最长时至少几个字；minS＝至少写了几秒；gapS＝停下来想，一次最多算几秒；settleS＝删完空着多久才算真的不说了（这之前接着写，只算改措辞）；againS＝多久以内后来发了话，算「还是说了」；longChars＝几个字以上算一大段
  counts: Object.freeze({ minChars: 4, minS: 3.5, gapS: 4, settleS: 8, againS: 600, longChars: 40 }),

  // 用户可能怎么说：她等我等得太久，有压力／她看一眼就走了，像没当回事
  // 怎么调：wait＝看着你等多少秒；lean、soft、lower＝三种接法各多少秒；ease＝收回去多少秒
  beats: Object.freeze({ wait: [2.4, 3.6], lean: [2.2, 3.2], soft: [1.9, 2.6], lower: [2.6, 3.4], ease: 1 } as const),

  // 用户可能怎么说：过了好一会儿她又看我，怪怪的／她删完就忘了
  // 怎么调：after＝隔多少秒再看你一眼（想你、亲近时更早）；look＝看几秒；chance＝平时有多大机会会有这一眼
  later: Object.freeze({ after: [16, 34], look: [1.8, 2.8], chance: 0.75 } as const),

  // 用户可能怎么说：她动作太大／看不出她在等我
  // 怎么调：整体大小；活泼的大一点、克制的小一点
  size: Object.freeze({ lively: 0.22, restrained: 0.25, low: 0.65, high: 1.25 }),
});

/** What one moment asks of her: `look` how much of her look is on you, `lower` her eyes lowered from you, `lean` toward you. */
export const NEARLY_CHANNELS = ['look', 'lean', 'roll', 'pitch', 'lower', 'smile', 'brow', 'press'] as const;
export type NearlyChannel = typeof NEARLY_CHANNELS[number];
export type NearlyPose = Record<NearlyChannel, number>;
export type NearlyPart = Readonly<Partial<NearlyPose>>;

export const NEARLY_POSES = Object.freeze({
  wait: { look: 1, roll: 0.1, lean: 0.02, brow: 0.45, smile: 0.08 },
  lean: { look: 1, roll: 0.17, lean: 0.075, brow: 0.5, smile: 0.5 },
  soft: { look: 1, roll: 0.05, lean: 0.02, pitch: 0.03, smile: 0.5 },
  lower: { look: 1, roll: -0.05, pitch: 0.13, lower: 0.24, press: 0.5 },
  lowerUp: { look: 1, roll: -0.07, pitch: 0.07, press: 0.3, smile: 0.18, brow: 0.2 },
  later: { look: 1, roll: 0.06, smile: 0.26 },
} satisfies Record<string, NearlyPart>);
/** The slow nod in 'soft' (rad) and how long it takes (s). */
export const NEARLY_NOD = Object.freeze({ pitch: 0.12, s: 1.1 });
/** How quickly each part goes to its place (critically damped, 1/s). */
export const NEARLY_OMEGA = Object.freeze({ look: 6, body: 3.6, face: 5 });

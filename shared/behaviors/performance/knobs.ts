/**
 * 功能：表演层（I-290 第一步，记录 docs/claude/2026-12-14-performance-layer-step1.md）：表情和身体一起"演一段"，不是"摆一张脸"
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 这一层是三层动作结构里的"编排"（docs/claude/2026-11-12-unbound-system-design.md「动作系统的结构」），再加上给"人感过滤"调参数：
 *  - 编排：一次表情或一次动作拆成几拍（预备的小反向、主动作、略冲过头再落回、落定），身上各处错开半拍（眼先、头后、胸再后、
 *    重心最后，手晚一点），笑容收的时候留个尾巴，重复做时每次差一点点；
 *  - 人感过滤：不另起一套弹簧。身体各组的弹簧仍是 src/unbound/dynamics.ts 的 MOTION_GROUPS（意图层 intent-layer.ts 用的那一套），
 *    这里只按心情给它们换频率和阻尼（docs/claude/2026-11-12-motion-functions-idea.md 那张激素表），并按需打开 style-filter.ts 的胸和脖子两组；
 *    眨眼、吓一跳、脚落地这些要"脆"的通道不动（吓一跳的 startle 节奏照旧用自己的弹簧）。
 * 初值取自那两份研究记录和桥上 研究成果/Claude/R-anime-feel/report.md（动画、动漫、三渲二的人感，下面注释里写的"R-anime 第 N 条"指它「结论」表的行，
 * "初值表"指它「建议初值」表）；Codex 之后会用参考视频（RTMPose）量出真人的先后和阻尼，换掉这里的数（只改这个文件）。
 * 以后可选的"阶梯化"（动画的 2 拍、3 拍，配件再慢一档，R-anime 第 1、2 条）不在第一步里做：留的接口是舞台把这层的输出交给身体之前那一处
 * （src/unbound/window-mode/window-performance.ts 的 frame 返回前），默认关，眨眼和受惊永远不阶梯化。
 */

export const PERFORMANCE_KNOBS = Object.freeze({
  // 用户可能怎么说：新的表情和身体（表演层）我不喜欢，先换回以前的样子
  // 怎么调：true = 打开表演层（默认）；false = 和加表演层之前逐字节一样
  enabled: true,

  /**
   * 先后（秒）：同一拍里各处晚多少才动（"眼先、头后、胸再后、重心最后，手晚一点"）。研究记录：头比眼晚几十到一百多毫秒，脖子、上身再晚。
   */
  chain: {
    // 用户可能怎么说：她转头的时候身子一起转，像一整块／身子跟得太慢，像拖着
    // 怎么调：数越大越晚；胸（chest）和重心（hips）最明显
    // 初值表"眼 → 头（15° 以内）头晚 25～40 ms"（Freedman 2008）取 35 ms；胸、胯、手没有文献值（R-anime 第 5、6 条，[荐]）
    eyes: 0, brows: 0, lids: 0.03, mouth: 0.08, head: 0.035, neck: 0.07, chest: 0.15, hips: 0.25, hands: 0.12,
  },
  /**
   * 谁先到（和上面"谁先起"分开，Codex T-919 12-14 对真片段核对的第 1 条）：每个通道起的那一段拉长几倍（1 = 表情自己的起）。
   * 看回观众时眼睛已经落在人身上、头还要 266～668 ms 才回正：头的收尾在视线定住之后（那是舞台的眼头协调，不在这层；这一层的拍子要同样的尾巴时调 head）。
   */
  arrive: {
    // 用户可能怎么说：她的头和眼睛同时停下，像一起被拉住／头到位太慢，像慢半拍
    // 怎么调：数越大越晚到（起的时间乘这个数）；先起后到、后起先到都靠它和 chain 两个一起调
    eyes: 1, brows: 1, lids: 1, mouth: 1, head: 1, neck: 1, chest: 1, hips: 1, hands: 1,
  },
  /**
   * 某个表情自己的先后（盖过 chain 和 smileOrder，单位秒）。"眼先于头"不是铁律（Codex T-919 第 2 条）：演出来的大笑里头先动，
   * 眼睛 400～567 ms 后才开始闭，所以大笑的眼和眼皮晚 0.45 s。
   */
  order: {
    // 用户可能怎么说：她大笑时眼睛一下就眯起来了，不像真笑／眯眼太晚
    // 怎么调：列出的部位（brows / eyes / lids / mouth）晚多少秒；没列的照 chain / smileOrder
    laugh: { eyes: 0.45, lids: 0.45 },
  } as Readonly<Record<string, Partial<Record<'brows' | 'eyes' | 'lids' | 'mouth', number>>>>,
  /** 笑类表情：嘴先起，眼睛后到（真笑的颧肌比嘴角晚一点，faceSlots 里也写了"眼睛跟着嘴"）；其他表情眉眼先、嘴后。 */
  smileOrder: { mouth: 0, eyes: 0.1, brows: 0.04 },

  envelope: {
    // 用户可能怎么说：她笑起来一下子就到位了，像开关／笑完又抖一下，太夸张
    // 怎么调：overshoot 是到位时冲过头的比例（0 = 不冲），settleS 是冲过头再落回用的秒数
    // R-anime 第 5 条、初值表：随动晚 40～120 ms，落定 150～400 ms（[荐]）
    overshoot: 0.08, settleS: 0.35,
    // 用户可能怎么说：她撅着嘴说话，嘴一下鼓过头又缩回来／撅嘴时强时弱，看不出她选的是哪一档
    // 怎么调：这里列出的表情，脸的强弱每次都正好是她选的那一档，也不冲过头（时间还是每次不同）；撅嘴整句都撅着、边说边看，
    // 冲过头或随机弱一成都会让它偏离她选的那一档（2026-12-14 pout-talk 回归）
    steady: ['pout'] as readonly string[],
    // 用户可能怎么说：她点头、仰头之前没有"预备"，像机器／预备动作太明显
    // 怎么调：anticipation 是身体通道先往反方向走的比例，anticipationS 是这一下用的秒数（脸上的形状不往反方向走）
    // R-anime 第 4 条、初值表：预备小动作 40～100 ms、主幅度的 5～15%（[荐]）
    anticipation: 0.12, anticipationS: 0.07,
    // 怎么调：收回时最后往反方向轻轻多走一点再停（落定），占主幅度的比例
    settle: 0.06,
  },

  smileTail: {
    // 用户可能怎么说：她笑完脸一下就收干净了，不自然／笑容留太久，像僵住
    // 怎么调：level 是收的时候先落到原来的几成，tailS 是剩下那点慢慢散掉用的秒数
    // R-anime 第 9 条：真笑收得慢，单独拉长"收"最影响真假感；初值表"微笑收 0.7～1.2 s，可单独调"。releaseScale 把笑的收再放慢
    level: 0.3, tailS: 1.8, releaseScale: 1.2,
  },

  variation: {
    // 用户可能怎么说：她每次笑都一模一样，像录好的／每次差太多，不像同一个人
    // 怎么调：时间和幅度每次随机差多少（0.08 = 上下 8%），种子固定，同一段戏重放一样
    // R-anime 第 10、11 条：时长和幅度 ±10～20%
    timing: 0.12, amplitude: 0.1,
  },

  /** 表情带出的一点身体（度）：头低抬（pitch，正 = 低头）、头歪（roll）、头转（yaw）、上身前后（chest，正 = 前倾）。 */
  expressionBody: {
    // 用户可能怎么说：她笑的时候只有脸在动，身子是死的／笑的时候身子晃太多
    // 怎么调：每种表情带出的头和上身的度数；全设 0 就只动脸
    'confirm-smile': { head: 2.2, roll: 0, yaw: 0, chest: 0.8 },
    'warm-smile': { head: 0.8, roll: 3.2, yaw: 0, chest: -1.0 },
    laugh: { head: -3.2, roll: 1.5, yaw: 0, chest: -2.4 },
    pout: { head: 1.0, roll: -2.0, yaw: 4.0, chest: 0 },
    shy: { head: 4.0, roll: 3.0, yaw: 2.0, chest: 1.4 },
    surprise: { head: -2.6, roll: 0, yaw: 0, chest: -2.0 },
    sly: { head: 2.0, roll: 2.4, yaw: 0, chest: 0 },
    content: { head: 2.0, roll: 2.0, yaw: 0, chest: -0.6 },
    yawn: { head: -4.0, roll: 1.0, yaw: 0, chest: -2.6 },
  } as Readonly<Record<string, { head: number; roll: number; yaw: number; chest: number }>>,

  follow: {
    // 用户可能怎么说：她转头、歪头时脖子以下纹丝不动
    // 怎么调：头的转动有几成由胸慢半拍接过去（yaw 转、roll 歪），头相应少转同样多，所以看的方向不变
    chestYaw: 0.3, chestRoll: 0.22,
    // 怎么调：胸的转动有几成再传到重心（左右压到一只脚上，米 / 弧度）
    hipsFromChestRoll: 0.025,
  },

  weightShift: {
    // 用户可能怎么说：她站着像钉在地上／她老在晃来晃去
    // 怎么调：重心从一只脚换到另一只脚隔多少秒（随机在这之间），换多远（米，按 1.6 米的身高，别的身高等比）
    // R-anime 第 11 条、初值表：重心转移间隔 8～25 s，站得越久越密（数值 [荐]）；standLongS 站这么久以后间隔缩到 denser 倍
    everyS: [8, 18] as readonly [number, number], amountM: 0.011, standLongS: 120, denser: 0.6,
    // 怎么调：换一次用多少秒（随机在这之间）
    // 怎么调：换一次用多少秒（随机在这之间）；胯先动、上身晚半拍跟（R-anime 第 11 条"转移时胯先动"）
    takesS: [1.1, 1.6] as readonly [number, number],
    // 怎么调：重心在哪只脚上，上身就往另一边轻轻歪一点（对位，弧度/米），头再往回找平一部分
    chestRollPerM: 1.6, headLevel: 0.6,
    // 说话时：每句说完有几成机会换一次重心
    sentenceChance: 0.55,
  },

  phrase: {
    // 用户可能怎么说：她说话时身子不跟着句子走，只有嘴在动／说话时身子点得太多
    // 怎么调：每句开头上身轻轻一提、头往前送一点（度），句尾落下；全设 0 就不跟
    chestLift: 1.1, headIn: 1.4, riseS: 0.35, holdS: 0.5, fallS: 0.9,
  },

  speech: {
    // 用户可能怎么说：她开口之前，笑着张开的嘴要么收得太早（还没说就闭上了），要么还没收就开始说
    // 怎么调：声音开始前多少秒开始把表情里张开的嘴收回去（知道声音什么时候开始时；云端语音和乐器声都会提前告诉）
    releaseS: 0.3,
    // 怎么调：不知道声音什么时候开始、只知道"快要说了"时，先留着表情多少秒再收（之前是马上收）
    unknownHoldS: 0.35,
    // 用户可能怎么说：说到一半，两句之间笑着张开的嘴又张开一下又闭上（DeepSeek C-578）
    // 怎么调：两段声音之间的空隙短于这么多秒，算同一段说话，嘴一直让给说话；更长的停顿，表情可以回来，下一段开口前再收
    joinS: 1.5,
    // 怎么调：声音说好的开始时刻到了、却还没听见（设备慢一点）时，嘴照样让着，最多等这么多秒；没来就不再等
    lateS: 1.0,
  },

  /**
   * 心情调动力学（研究记录那张表）：兴奋（D 期待、N 唤醒高）→ 快一点、阻尼略小带一点回弹、幅度大；舒适（E 高）→ 阻尼近 1，顺；
   * 压力（C 高）→ 幅度小、快、阻尼大（收着）；困（A）→ 慢、阻尼大、迟半拍。只换平时（calm 节奏）的弹簧；吓一跳等节奏不动。
   */
  mood: {
    // 用户可能怎么说：她开心的时候动作和难过的时候一样／心情一变动作就变得很怪
    // 怎么调：每一项是"满格时改变多少"（0.18 = 快 18%）；全设 0 就不随心情变
    excitedHz: 0.18, excitedZeta: -0.12, excitedAmp: 0.25,
    comfortZetaToOne: 0.5,
    stressHz: 0.1, stressZeta: 0.1, stressAmp: -0.3,
    sleepyHz: -0.25, sleepyZeta: 0.12, sleepyAmp: -0.1, sleepyLag: 0.5,
    zetaMin: 0.8, zetaMax: 1.3,
  },

  style: {
    // 用户可能怎么说：她的胸口和脖子跟动作一起硬硬地动／胸口软得像没骨头
    // 怎么调：她自己的动作片段（挥手等）播放时，胸和脖子两组过 style-filter 弹簧的比例（0 = 原样，用户在设置里拉的"人感"更大时用用户的）；跳舞时不用（保持干脆）
    // Codex T-918（12-14 量的"改之前"）：点头干脆，要保持；比心两手同起同落，要保持。所以脖子不过滤（neck 0），手臂、手指本来就不在这里
    chest: 0.35, neck: 0,
  },

  // 怎么调：有别的主人接管身体（拉她、游戏、给东西、牵手、睡着、调镜头、倾听停下动作）时，这一层多少秒内让开，放开后多少秒内回来
  yieldS: 0.45, returnS: 0.8,

  soft: {
    // 用户可能怎么说：她笑的时候脸颊不鼓起来、大笑前身子不先缩一下（要「软软的」也开着）
    // 怎么调：true = 拍子也驱动软软的（盒、鼓、眼、晃，规划见 ./soft.ts）。第一步还没做，开了也什么都不发；软软的本身默认关，这个也默认关
    enabled: false,
  },

  reaction: {
    // 用户可能怎么说：她笑着看向旁边，我把鼠标移回来，她的笑眼还是那样，像没看见我回来了（试验：回看时先松开一点笑眼，头和上身晚一点才跟上；Codex T-956、T-964）
    // 怎么调：enabled true = 打开（默认关；只在桌宠小窗，只对她自己的暖笑、轻笑、满足那一拍；用户在设置页「自然表现」里的「她回头看你时，笑眼先松一点」就是在运行时开关它，2026-12-19，不用改这里）；glanceAt 指针偏多远算瞥向旁边（0～1），backAt 回到离中心多近算回看，giveUpS 停在一侧多少秒就不等回看，openMost 回看时最多松掉这一拍笑眼的几成
    enabled: false, glanceAt: 0.42, backAt: 0.16, giveUpS: 1.85, openMost: 0.60,
    // 用户可能怎么说：她满足地笑的时候头歪得有点多／想让满足更安静一点（试验，要先打开上面的 enabled；Codex T-983）
    // 怎么调：quietContentRoll true = 她自己那一句的"满足"（content）拍少歪一点头（默认关；暖笑、轻笑不变）；quietContentRollScale 是保留原来歪头的几成（0.6 = 峰值约 -4.2° 变 -2.5°）
    quietContentRoll: false, quietContentRollScale: 0.6,
  },

  cheekPeek: {
    // 用户可能怎么说：我轻轻捏着她的脸，她选了眯眼笑，眯着的眼一直紧紧闭着到我松手／想让她在我松手前先松一点眼皮（试验，默认关；只在桌宠小窗，只对她自己选了眯眼笑的轻捏；Codex T-1004、T-1014、T-1018）
    // 怎么调：enabled true = 打开（默认关）；maxHead 捏的位置离按下点超过多少个头宽就算用力拉、这一按不再松眼；moveHead 手挪动超过多少个头宽就重新数"停稳"；stillS 手停稳多少秒后才开始松；easeS 松开用多少秒；relax 眼皮闭合目标最多松掉几成（0.82 = 只剩 18%）
    enabled: false, maxHead: 0.20, moveHead: 0.025, stillS: 0.36, easeS: 0.42, relax: 0.82,
  },
});

export type PerformanceKnobs = typeof PERFORMANCE_KNOBS;

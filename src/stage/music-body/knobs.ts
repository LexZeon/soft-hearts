/**
 * 功能：听歌时她的身体、表情、视线跟着歌走（music-body，默认关；记录 docs/claude/2026-12-23-music-body.md）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 分层（每层可以单独换）：拍子在哪（groove-clock.ts）→ 歌走到哪一段（song-shape.ts：劲头、安静、起来、一记重鼓、结束）
 * → 她现在的样子（temper.ts：激素和性格）→ 身体的目标和弹簧（moves.ts）、脸和视线（face.ts）→ music-body.ts 合起来。
 * 长度都是身高的比例，角度是弧度：任何模型都按自己的个子动。都是合成的歌上调的，没在真歌上看过。
 */
export const MUSIC_BODY_KNOBS = Object.freeze({
  beat: Object.freeze({
    // 用户可能怎么说：她总比鼓点慢一点点／快一点点
    // 怎么调：她提前多少秒动（补上声音分析的那一下延迟）。觉得她慢就调大
    leadS: 0.027,
    // 怎么调：找到拍子以后，画面上的拍子追上去最多多快（每秒多少拍）；越小越稳，越大越快对上
    slew: 0.45,
    // 怎么调：一拍短于这么多秒的快歌，两拍踩一下
    halfUnderS: 0.38,
  }),
  song: Object.freeze({
    // 用户可能怎么说：副歌来了她没起来／安静段她还在使劲
    // 怎么调：劲头（0～1）里响度占多少（其余是鼓点密不密）；比歌里最响的时候轻多少分贝就算到底了
    levelShare: 0.72,
    rangeDb: 7,
    // 怎么调：劲头跟上歌的快慢（秒）；刚开始听时留多少分贝的余地给后面更响的（副歌），一分钟里慢慢用完
    followS: 0.45,
    headroomDb: 5,
    // 怎么调：劲头低于多少、鼓也停了算安静段
    quietUnder: 0.42,
    // 怎么调：劲头比刚才高出多少算"起来了"，两次之间至少隔几秒
    riseBy: 0.24,
    riseGapS: 9,
    // 用户可能怎么说：重鼓她没反应／每一下她都一惊
    // 怎么调：一下鼓比平常重多少倍才算"一记重的"，两次之间至少隔几秒
    hitTimes: 1.75,
    hitGapS: 3.2,
    // 用户可能怎么说：歌停了她还愣着／歌里停一下她就以为完了
    // 怎么调：没声音多少秒开始收，多少秒才抬头看你；至少听了多少秒的歌才有结尾
    endS: 0.35,
    endLookS: 1.5,
    endAfterS: 12,
  }),
  body: Object.freeze({
    // 用户可能怎么说：她动得太小看不出来／太大了像在做操
    // 怎么调：总大小
    size: 1,
    // 怎么调：左右换重心、踩拍子往下沉（身高的比例）；胯、胸、头的角度（弧度）
    side: 0.0148,
    drop: 0.0105,
    hipRoll: 0.03,
    chestRoll: 0.063,
    chestPitch: 0.054,
    chestYaw: 0.066,
    headPitch: 0.105,
    headRoll: 0.05,
    shoulder: 0.05,
    // 怎么调：主歌里是副歌的多少（0～1），安静段里左右慢晃多大（副歌的多少）
    verse: 0.3,
    quietSide: 0.5,
    // 怎么调：她只是跟着点头（没有跳）时，身体留多少
    nodBody: 0.6,
  }),
  // 用户可能怎么说：她动得太硬／太软、收不住
  // 怎么调：每一处自己的弹簧（hz 越小越慢半拍，damping 越小越有余劲）；after＝比拍子晚多少拍到
  spring: Object.freeze({
    hip: Object.freeze({ hz: 3.4, damping: 0.8, after: 0 }),
    chest: Object.freeze({ hz: 2.8, damping: 0.62, after: 0.07 }),
    head: Object.freeze({ hz: 3, damping: 0.66, after: 0 }),
    shoulder: Object.freeze({ hz: 2.4, damping: 0.5, after: 0.12 }),
    share: Object.freeze({ hz: 0.75, damping: 1, after: 0 }),
    // 怎么调：你跟她说话（或别的事占着她的脸）时，脸让开有多快
    away: Object.freeze({ hz: 1.6, damping: 1, after: 0 }),
  }),
  face: Object.freeze({
    // 用户可能怎么说：副歌她笑得不明显／安静段眼睛闭太久
    // 怎么调：副歌的笑眼和嘴角；起来那一下的眉和眼；安静段眼皮落下多少，闭几秒、睁几秒
    smileEyes: 0.42,
    smile: 0.9,
    // 怎么调：副歌里隔一会儿眯眼笑一下：开头多少秒后第一次，之后隔几秒到几秒，一次多少秒
    beamFirstS: 1.2,
    beamEveryS: Object.freeze([6, 11]),
    beamS: 1.3,
    // 用户可能怎么说：她难过的时候怎么还对我眯眼笑
    // 怎么调：她当时的笑（1＝平时）低于多少就不眯眼笑
    beamFrom: 0.7,
    // 用户可能怎么说：一整首都很响的歌，她一直盯着我笑
    // 怎么调：副歌里看你几秒，再自己看一会儿几秒；笑用多少秒淡到剩多少
    lookS: Object.freeze([5, 9]),
    restS: Object.freeze([2.5, 5]),
    smileFadeS: 9,
    smileLeft: 0.55,
    // 用户可能怎么说：她眼睛半闭着，像要睡着了
    // 怎么调：脸至少有多少是歌的（0～1）才闭眼听；不到就睁着
    shutFrom: 0.8,
    brow: 0.5,
    lids: 0.92,
    shutS: Object.freeze([4, 8]),
    openS: Object.freeze([2.5, 5]),
    // 怎么调：副歌看你、安静段往旁边低处看的份额（0＝照旧跟鼠标）
    lookAtYou: 0.8,
    lookDown: 0.8,
  }),
  // 用户可能怎么说：别每一小节都一个样
  // 怎么调：每两小节换一次侧重（左右晃、往下踩、拧腰），各自轻重的幅度；0＝不换
  vary: 0.35,
  // 用户可能怎么说：她一说话就停／说话时晃得太厉害／我碰她时她还在晃
  // 怎么调：有这件事时，身体、头、脸各留多少（0＝让开，1＝不受影响）。几件事同时有，取最小的
  keep: Object.freeze({
    speech: Object.freeze({ body: 0.5, head: 0.3, face: 0 }),
    // 她在听你说、等着开口（分级倾听：手上的事放下）：只剩一点点晃
    listening: Object.freeze({ body: 0.35, head: 0.2, face: 0 }),
    // 用户可能怎么说：我跟她说话她还闭着眼
    // 你在跟她说（打字、开口）或她在想怎么答：脸和眼睛马上还给你，身上还小小地晃
    addressed: Object.freeze({ body: 0.6, head: 0.5, face: 0 }),
    // 她正受着伤：脸是难过的脸，歌不改它
    hurt: Object.freeze({ body: 0.4, head: 0.4, face: 0 }),
    hover: Object.freeze({ body: 1, head: 1, face: 1 }),
    camera: Object.freeze({ body: 0.6, head: 0.6, face: 0.6 }),
    'window-or-input': Object.freeze({ body: 0.5, head: 0.4, face: 0.5 }),
    'direct-interaction': Object.freeze({ body: 0, head: 0, face: 0 }),
    walking: Object.freeze({ body: 0, head: 0.5, face: 0.6 }),
    'manual-head': Object.freeze({ body: 0, head: 0, face: 0 }),
    asleep: Object.freeze({ body: 0, head: 0, face: 0 }),
  }),
});
export type MusicBodyOwner = keyof typeof MUSIC_BODY_KNOBS.keep;

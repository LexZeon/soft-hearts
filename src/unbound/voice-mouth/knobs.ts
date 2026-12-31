/**
 * 功能：她说话时嘴跟着声音的大小开合，停顿处合上；系统语音没有声音数据，节拍有快有慢（I-283，记录 docs/claude/2026-12-06-i283-voice-mouth.md）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 * 这里给的是这一刻嘴张多大（0..FLAP_PEAK，原来节拍的范围）；之后每个模型的校准、下限、上限、元音、嘟嘴说话（src/unbound/mouth.ts）都照旧。
 * 只在一条真实的 Fish 试音（萤，8.3 秒）和单元测试上调过，没在真的一段一段到达的朗读上看过。
 */

export const VOICE_MOUTH = Object.freeze({
  // 用户可能怎么说：她的嘴比声音慢半拍／嘴比声音先动
  // 怎么调：嘴比声音提前多少秒（0.05 = 早 50 毫秒；嘴自己的缓动会慢一点，所以略早才对得上；调大 = 更早）
  leadS: 0.05,
  /** RMS under this is silence whatever the reference (a quiet hiss is not blown up into talking). */
  silence: 0.008,
  // 用户可能怎么说：她说话时嘴老合不上，停顿看不出来／字和字之间嘴老在合，像在抖
  // 怎么调：比"这一刻前后最响那一下"小到几成时嘴合上（0.14；调大 = 更容易合上，停顿更明显；调小 = 更少合上）
  gate: 0.14,
  // 用户可能怎么说：她说话时嘴张得不够大／每个字都张满，像在喊
  // 怎么调：到最响那一下的几成就张满（0.8；调小 = 更多字张满；调大 = 只有最响的字张满）
  full: 0.8,
  // 用户可能怎么说：轻声的字嘴几乎不动／轻的字和响的字张得差不多
  // 怎么调：张多大 = 响度份额的几次方（1 = 跟响度成正比；小于 1 轻的字张得更开；大于 1 轻重差得更多）
  curve: 1,
  /** RMS under this never counts as loud (a quiet hiss is not blown up into talking). */
  referenceFloor: 0.02,
  /** The reference is this share of the loudest level heard from `referenceBackS` before to `referenceAheadS` after the moment. */
  referenceOfPeak: 0.9,
  // 用户可能怎么说：一整句里只有最响那一下张得开，其余都很小／一句轻声的话嘴几乎不动
  // 怎么调：拿这一刻前多少秒里最响的那一下当"最响"（1.5；调短 = 每个短语各按自己的最响算；调长 = 整段回复一起比）
  referenceBackS: 1.5,
  // 用户可能怎么说：一句话开头的字嘴张得太大，后面更响的字反而没张更大
  // 怎么调：再往后看多少秒里最响的那一下（0.5；调大 = 开头更会给后面的响字留余地）
  referenceAheadS: 0.5,
  // 用户可能怎么说：句子之间、下一段声音还没到时，嘴还在空张空合
  // 怎么调：最近一个声音数据结束多久以内还算"有声音数据在说"（1.2 秒；这段时间里没有数据就合嘴，不打节拍）
  recentS: 1.2,
  // 用户可能怎么说：嘴跟着声音动得太生硬，一顿一顿的／太软，跟不上字
  // 怎么调：跟着声音时嘴的缓动快慢（每秒 22；调大 = 更利落，调小 = 更软）；节拍时用 mouth.ts 原来的 16
  voiceRate: 22,
  // 用户可能怎么说：用系统语音时嘴动得太快／太慢
  // 怎么调：没有声音数据时节拍的快慢范围（|sin| 每秒的弧度；12 约每秒 3.8 下，原来固定是 12）
  beatRate: Object.freeze([9.5, 14.5] as const),
  /** Seconds between new pace targets, and how fast the pace eases toward one. */
  beatRetargetS: Object.freeze([0.5, 1.3] as const),
  beatRateEase: 3,
  // 用户可能怎么说：用系统语音时嘴每下张得一样大，很机械
  // 怎么调：每一下张多大，从这个范围里随机挑（原来满幅的几成；[1, 1] = 回到每下一样大）
  beatHeight: Object.freeze([0.6, 1] as const),
  // 用户可能怎么说：用系统语音时嘴在两下之间一直半张着／合得太紧
  // 怎么调：节拍里嘴最小张开多少（张嘴形态键的份额，原来是 0.23）
  beatBase: 0.23,
  // 用户可能怎么说：她的口型总比声音慢／口型比声音早太多（元音形：あいうえお）
  // 怎么调：元音形比声音提前多少秒（0.04 = 早 40 毫秒；真人说话嘴先动，30～50 毫秒；调大 = 更早；I-286）
  vowelLeadS: 0.04,
  // 用户可能怎么说：她的嘴形换得太快，一抖一抖的／总是换不过来，嘴形发懒
  // 怎么调：一个元音形至少保持多少秒，更短的那一下并进旁边的形里（0.07 = 70 毫秒；60～80 毫秒是动画的做法；调大 = 更稳但快话里的字被合并；调小 = 每个音都换）
  holdMinS: 0.07,
  /** The longest run (s) looked at when judging a vowel's length; longer than that is surely long enough. */
  holdScanS: 0.16,
  // 用户可能怎么说：口型从一个形到另一个形切得太硬／太软，像在糊
  // 怎么调：元音形之间过渡的快慢（每秒 26；调大 = 更利落，调小 = 更软更滑）
  shapeRate: 26,
  // 用户可能怎么说：认不准的时候嘴形忽有忽无／切换得突然
  // 怎么调：在"跟着元音"和"偏あ、跟响度"之间切换的快慢（每秒 10；调大 = 切得快，调小 = 更缓）
  trustRate: 10,
  // 用户可能怎么说：她边笑边说、小声说、很激动时嘴形不对／该用元音形的时候没用
  // 怎么调：声音听得多清楚（0～1）才开始跟元音，低于下限完全偏あ、高于上限完全跟元音（下限 0.15、上限 0.45；调低 = 更敢跟，更多认错；调高 = 更保守。12-08 校准后的读取器更准，在 Fish 1～14 句上重挑，原来 0.25/0.6）
  clarityLow: 0.15,
  clarityHigh: 0.45,
  // 用户可能怎么说：一句话开头的嘴形没跟上／元音形出来得突然
  // 怎么调：读到元音数据后，多快完全接上（每秒 8；调大 = 接得快）
  coverRate: 8,
  // 用户可能怎么说：嘴的开合和字对不上（元音读到合上，但嘴还张着）／嘴合得太用力
  // 怎么调：开合有多少听"元音读取器看到的闭合"，其余听响度（0.4；0 = 只听响度，原来的样子；1 = 只听读取器。12-08 校准后在 Fish 1～14 句上重挑，原来 0.55）
  closedTrust: 0.4,
  // 用户可能怎么说：用免费系统语音时，句子中间停顿的地方嘴还在动／嘴合得太多
  // 怎么调：系统语音没有响度，只有节拍；开合有多少听"元音读取器看到的闭合"（含停顿处的静音），不管它认不认得出元音（0 = 只打节拍，原来的样子；1 = 有影子的地方开合全听读取器。I-286 第 4 步在 SAPI 1～14 句上挑：1 最好，0.6 以下不起作用）
  beatClosedTrust: 1,
  // 用户可能怎么说：喂她、她想事情时哼的那一小声，嘴张得太大／几乎看不出来
  // 怎么调：她自己的乐器声在回复之外出的短声（喂食的"啊""嗯"、等回复时的轻哼），嘴张到说话时的几成（0.6；1 = 和说话一样大。零食在嘴边时零食的张嘴优先）
  shortSoundScale: 0.6,
  /** After a sound of her instrument voice is cut, her lips close and stay shut this long (s): the speaking flag is held 0.32 s past the sound (speech-hold.ts). */
  stopShutS: 0.35,
  /** c602: an audition turned away while a reply still sounds waits this long (s) for the reply to end, and keeps at most this many data cues meanwhile. */
  pendingS: 8,
  pendingCues: 48,
  /** A frame with less than this open (1 - closed) leans to no vowel: nothing to hold. */
  vowelMinOpen: 0.2,
  // 用户可能怎么说：她笑着／撅着嘴说话时，口型一点不偏表情／偏得太多
  // 怎么调：表情把口型往自己的形偏多少（0.6；0 = 完全照声音，调大 = 表情说了算更多；开口幅度照旧按表情打折）
  expressionPull: 0.6,
  /** How long the mouth keeps the levels behind it (s; more than `referenceBackS`). */
  keepS: 4,
  /** Samples kept (8192 × 40 ms ≈ 5.5 minutes: a long cloud reply scheduled at once still fits). */
  capacity: 8192,
});

export type VoiceMouthKnobs = typeof VOICE_MOUTH;

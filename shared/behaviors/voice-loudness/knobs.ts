/**
 * 功能：她的声音有多响（音量拉满时的响度，朗读和通话共用）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 起因
 * 量过：云端声音（Drama 3 / 百炼）出来的声音大小因人因句差很多（试过的 Fish 短音，说话部分的响度从约 -36 到约 -10 dBFS 都有），
 * 音量滑杆只是在原样的声音上乘一个 0～1 的数，所以滑杆满了也只是"那一个声音自己的大小"。
 *
 * 读法（src/voice/loudness/，EmotionalVoice 每一段声音进来时）：
 *  - 本机边收边量她这段声音说话部分的响度（BS.1770 的 K 计权，LUFS），上一次的读数当作起点，所以每个声音、每种语言都适用；
 *  - 把它整体抬（或压）到 targetLufs：抬多少有上限 maxBoostDb，压多少有上限 maxCutDb；每 0.1 秒的声音最多改 slewDb 分贝，不一惊一乍；
 *  - 抬完以后冲出去的尖峰由出口的"限幅"接住（ceiling 以上圆滑地压住，不爆音）；
 *  - 音量滑杆还是在这之后乘，所以拉满就是目标响度，拉到一半就是一半；通话里被你打断时放低的那一步（call-duck）照旧叠在上面。
 * 这些都只是试用值，没在真机上听过。
 */

export interface VoiceLoudnessKnobs {
  readonly enabled: boolean;
  readonly targetLufs: number;
  readonly pull: number;
  readonly maxBoostDb: number;
  readonly maxCutDb: number;
  readonly slewDb: number;
  readonly memoryMs: number;
  readonly peakReachDb: number;
  readonly ceiling: number;
  readonly kneeStart: number;
}

export const VOICE_LOUDNESS_KNOBS: VoiceLoudnessKnobs = Object.freeze<VoiceLoudnessKnobs>({
  // 用户可能怎么说：她的声音还是比别的软件小，拉满了也不够大 / 我不要她被抬得这么响
  // 怎么调：false 就是回到只按音量滑杆放（声音原样）；其他旋钮在 true 时才有用
  enabled: true,

  // 用户可能怎么说：拉满以后还是小 / 拉满以后太响了，吓我一跳
  // 怎么调：音量拉满时，她说话部分的响度（LUFS，负数；越接近 0 越响；-14 约是视频网站里说话的响度，-20 偏小；单声道，别超过 -12）
  targetLufs: -16,

  // 用户可能怎么说：她小声说话的时候也被抬得一样响，没有悄悄话的感觉 / 她的声音忽大忽小还是没拉齐
  // 怎么调：往目标响度拉多少（0～1；1 是完全拉齐，0.8 是留一点她自己的轻重，悄悄话、兴奋的话仍然有区别）
  pull: 0.85,

  // 用户可能怎么说：有的句子还是特别小声 / 小声的句子被抬得有杂音
  // 怎么调：太小声的声音最多抬多少分贝（抬得越多，底噪也跟着越响）
  maxBoostDb: 18,

  // 用户可能怎么说：她有时候突然特别响
  // 怎么调：太响的声音最多压下去多少分贝
  maxCutDb: 8,

  // 用户可能怎么说：她说着说着忽大忽小 / 一句话开头小、后来才大
  // 怎么调：每 0.1 秒的声音，增益最多变几分贝（越小越稳，越大越快跟上）
  // 一整句话一次送来也一样：增益在这块声音里慢慢变，不会开头几十毫秒就变完；往下压（保护耳朵）不受这个限制
  slewDb: 4,

  // 用户可能怎么说：换一句话她的大小一下子就变了
  // 怎么调：上一次的读数当作起点，相当于多少毫秒的说话（越大，一两句话的大小越不容易带偏下一句）
  memoryMs: 4000,

  // 用户可能怎么说：声音破了 / 响的地方发毛
  // 怎么调：抬完以后，尖峰最多可以比限幅线高多少分贝再交给限幅（越小越不会毛，但整体抬得少一点）
  peakReachDb: 4,

  // 用户可能怎么说：拉满的时候喇叭里有爆音
  // 怎么调：出口的限幅线（0～1，1 是满刻度；拉满时她的声音不会越过它）
  ceiling: 0.98,

  // 用户可能怎么说：大声的地方听起来被压扁了
  // 怎么调：从这个幅度（0～1）起，尖峰开始被圆滑地压住；小于它的声音原样通过
  kneeStart: 0.7,
});

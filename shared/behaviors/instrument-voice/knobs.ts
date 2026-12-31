/**
 * 功能：她自己的乐器声（I-288：说话时不念字，而是程序现合成的一串乐器声）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 读法：文字变成一串音（汉字、假名、谚文一字一个音，字母文字的词大约每 2.8 个字母一个音，只看标点：停顿、问句上扬、句号下落），
 * 现场合成声音数据；不带任何声音文件。三种乐器（方波、哼哼、陶笛）合成后按听感加权的响度对齐到同一个值，再整体放到下面的响度。
 * 这些都只是试用值，没在真机上听过。
 *
 * 第 2 批（音高）：卡上没写音高的角色，按她的「声音描述」和角色卡来定（读法和系统语音挑音色是同一份：shared/voice/voice-traits.ts，
 * 不另起关键词表）：女声、男声各一个起点，再按年纪和音色（低沉、清亮等）加减，最后限在上下一个八度（12 个半音）以内。
 */

export interface InstrumentVoiceKnobs {
  readonly loudnessDb: number;
  readonly peakCeiling: number;
  readonly maxChars: number;
  /** Semitones added for what her voice description and card say (shared/voice/instrument-pitch.ts). */
  readonly pitch: { readonly female: number; readonly male: number; readonly child: number; readonly young: number; readonly mature: number; readonly deep: number; readonly bright: number };
}

export const INSTRUMENT_VOICE_KNOBS: InstrumentVoiceKnobs = Object.freeze<InstrumentVoiceKnobs>({
  // 用户可能怎么说：她的乐器声比真人朗读（百炼、Fish）吵 / 小声
  // 怎么调：按听感加权的平均响度（分贝，0 是满格，越小越轻）。−21 比云端朗读轻约 4 分贝
  // （2026-12-12 量了 21 个 Drama 3 声音，各自的中位在 −24 到 −11 之间，中间值 −17）；改大声音变大，改小变小
  loudnessDb: -21,

  // 用户可能怎么说：乐器声有点破 / 爆音
  // 怎么调：声音最大不超过满格的多少（0–1）；再大的峰值会把整句压低一点
  peakCeiling: 0.89,

  // 用户可能怎么说：一大段话她只"说"了前面一截
  // 怎么调：一次最多合成多少个字；超过的部分不出声（防止一次吃掉很多内存）
  maxChars: 2000,

  // 卡上没写音高时，按声音描述和角色卡定音高（单位：半音，12 个半音是一个八度；正数高、负数低）
  pitch: {
    // 用户可能怎么说：女角色的乐器声太高 / 太低
    female: 0,
    // 用户可能怎么说：男角色的乐器声不够低 / 太低了
    // 怎么调：男声比女声低多少（负数）；-7 是低一个五度
    male: -7,
    // 用户可能怎么说：小孩子角色的声音不够稚气
    child: 3,
    // 用户可能怎么说：少女、少年角色的声音不够年轻
    young: 1,
    // 用户可能怎么说：成熟的角色（御姐、大叔）声音不够沉
    mature: -2,
    // 用户可能怎么说：声音描述写了低沉、中低音的角色还是太高
    deep: -3,
    // 用户可能怎么说：声音描述写了清亮、明亮的角色不够亮
    bright: 1,
  },
});

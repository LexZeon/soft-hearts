/**
 * 功能：她的乐器声的旋律（I-299：旋律怎么写，四种乐器共用；还没有当默认，只在试听和测试里用）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 读法：旋律由程序按"旋律权重"写出来，乐器只管把音演出来。权重来自角色卡的数值（心情底色、倾向、声音描述里的音色词），
 * 分成六类（下面 classes），每类一组预装权重；此刻的心情在她这一类里面再挪一点（调式更亮或更暗、更快或更慢、音区更高或更低）。
 * 卡上什么数值都没有的角色，归到"中性"一类。同一句话、同一张卡、同一份心情，旋律每次都一样。
 * 句尾：整条回复的最后一句——句号和感叹号都回到主音（感叹号的乐句抬得更高，听起来更亮）；问句停在五度或六度、是这句最高的音，从不落在八度；
 * 前面的句子落在三度或五度；"……"停在二度；逗号是半终止。
 * 这些都只是试用值，没在真机上听过；用户听过试听页再定。
 *
 * 每一类里的数字：
 *   modes    暗、中、亮三种调式（心情选其中一个）；
 *   register 主音比乐器的中间音高几个半音；low / high 音域下限和上限（音阶级数，0 是主音）；
 *   arc      一句话的旋律从起点往上走到最高点的级数；apexAt 最高点在这句的哪个位置（0 到 1）；
 *   leap     跳进的概率，leapSize 跳多少级；repeat 重复同一个音的概率；
 *   swing    长短相间的程度；stress 重音出现的多少；holdLast 乐句最后一个音拖多长（倍）；breath 乐句之间喘气的长短（倍）；speed 快慢（倍）；
 *   motif    她的小动机的样子（rising 上行、falling 下行、arch 拱形、skip 跳跃、wave 起伏），motifLen 它的音数范围，motifRate 后面的乐句带出它的概率；
 *   ornament 小装饰的多少；slur 大提琴、哼唱一口气连几个音；letterVar "逐字"时音高起伏的半音数；phraseMax 一个乐句最多几个音（再长就中间换口气）。
 */

export type MelodyClassId = 'bright' | 'warm' | 'shy' | 'cool' | 'playful' | 'neutral';
export const MELODY_CLASS_IDS: readonly MelodyClassId[] = Object.freeze(['bright', 'warm', 'shy', 'cool', 'playful', 'neutral'] as const);
export type MelodyModeName = 'penta-major' | 'penta-minor' | 'major' | 'minor' | 'dorian' | 'lydian';
export type MotifShape = 'rising' | 'falling' | 'arch' | 'skip' | 'wave';

export interface MelodyWeights {
  readonly name: string;
  readonly modes: readonly [MelodyModeName, MelodyModeName, MelodyModeName];
  readonly register: number; readonly low: number; readonly high: number;
  readonly arc: number; readonly apexAt: number;
  readonly leap: number; readonly leapSize: number; readonly repeat: number;
  readonly swing: number; readonly stress: number; readonly holdLast: number; readonly breath: number; readonly speed: number;
  readonly motif: MotifShape; readonly motifLen: readonly [number, number]; readonly motifRate: number;
  readonly ornament: number; readonly slur: number; readonly letterVar: number; readonly phraseMax: number;
}

/** What one class is "like": the card's numbers are compared with these (shared/voice/instrument-melody-class.ts). e = energy, w = warmth, r = reserve, n = restlessness, p/c/k = playful, cautious, comfortable weights. */
export interface MelodyPrototype { readonly e: number; readonly w: number; readonly r: number; readonly n: number; readonly p: number; readonly c: number; readonly k: number; readonly timbre: readonly string[] }

export interface InstrumentMelodyKnobs {
  readonly classes: Readonly<Record<MelodyClassId, MelodyWeights>>;
  readonly prototypes: Readonly<Record<MelodyClassId, MelodyPrototype>>;
  /** How much quicker the melody style goes than the notes alone say (1.45 keeps a line about as long as the older style: long notes and breaths take time). */
  readonly pace: number;
  /** How far the mood must lean to choose the dark or the bright mode of her class (0 to 1). */
  readonly moodModeAt: number;
  /** The head start the neutral class has, so a card whose numbers are all near the middle is neutral. */
  readonly neutralMargin: number;
  /** How much one matching voice-description word pulls toward a class. */
  readonly timbreBonus: number;
  /** Seconds of breath where a long phrase without punctuation is split. */
  readonly splitBreathS: number;
  /** Notes at least this long (seconds) get the light harmony layer, when it is asked for (audition only). */
  readonly harmonyMinS: number;
}

export const INSTRUMENT_MELODY_KNOBS: InstrumentMelodyKnobs = Object.freeze<InstrumentMelodyKnobs>({
  classes: {
    // 用户可能怎么说：开朗、元气的角色旋律不够明快 / 太跳了
    // 怎么调：明亮活泼一类：调式偏亮、跳得多、快一点；arc 大是起伏大，leap 大是跳得多，speed 大是更快
    bright: { name: '明亮活泼', modes: ['dorian', 'major', 'lydian'], register: 2, low: -2, high: 8, arc: 4.5, apexAt: 0.6, leap: 0.22, leapSize: 3, repeat: 0.05, swing: 0.5, stress: 0.45, holdLast: 2.2, breath: 0.9, speed: 1.1, motif: 'rising', motifLen: [3, 5], motifRate: 0.55, ornament: 0.35, slur: 2, letterVar: 0.8, phraseMax: 9 },
    // 用户可能怎么说：温柔安稳的角色旋律太急 / 不够舒缓
    // 怎么调：温暖平静一类：调式柔和、几乎都是级进、慢一点、乐句末尾拖得长、乐句间喘气久
    warm: { name: '温暖平静', modes: ['dorian', 'penta-major', 'major'], register: -1, low: -3, high: 6, arc: 3.5, apexAt: 0.55, leap: 0.08, leapSize: 2, repeat: 0.1, swing: 0.25, stress: 0.3, holdLast: 2.6, breath: 1.15, speed: 0.9, motif: 'arch', motifLen: [3, 4], motifRate: 0.45, ornament: 0.1, slur: 3, letterVar: 0.4, phraseMax: 10 },
    // 用户可能怎么说：害羞、轻声细语的角色旋律不够轻 / 太大胆
    // 怎么调：害羞轻柔一类：音域窄、起伏小、几乎不跳、慢、爱重复同一个音、停得久
    shy: { name: '害羞轻柔', modes: ['penta-minor', 'penta-major', 'major'], register: 0, low: -1, high: 6, arc: 2.5, apexAt: 0.45, leap: 0.06, leapSize: 2, repeat: 0.2, swing: 0.15, stress: 0.25, holdLast: 2.4, breath: 1.3, speed: 0.85, motif: 'falling', motifLen: [3, 4], motifRate: 0.5, ornament: 0.15, slur: 2, letterVar: 0.3, phraseMax: 7 },
    // 用户可能怎么说：清冷、克制的角色旋律不够冷 / 太热闹
    // 怎么调：清冷克制一类：调式偏小调、音区低、起伏小、没有装饰、节奏很平
    cool: { name: '清冷克制', modes: ['minor', 'dorian', 'major'], register: -2, low: -3, high: 5, arc: 2.2, apexAt: 0.4, leap: 0.12, leapSize: 3, repeat: 0.22, swing: 0.1, stress: 0.2, holdLast: 2, breath: 1.15, speed: 0.88, motif: 'wave', motifLen: [3, 4], motifRate: 0.35, ornament: 0, slur: 3, letterVar: 0.25, phraseMax: 8 },
    // 用户可能怎么说：调皮的角色旋律不够俏皮 / 太闹
    // 怎么调：俏皮一类：跳得最多、长短对比最大、重音多、有小装饰；leap 和 swing 调大更俏皮
    playful: { name: '俏皮', modes: ['dorian', 'penta-major', 'lydian'], register: 3, low: -2, high: 8, arc: 4, apexAt: 0.5, leap: 0.3, leapSize: 3, repeat: 0.1, swing: 0.75, stress: 0.5, holdLast: 1.9, breath: 0.8, speed: 1.15, motif: 'skip', motifLen: [4, 5], motifRate: 0.6, ornament: 0.5, slur: 1, letterVar: 1.2, phraseMax: 7 },
    // 用户可能怎么说：卡上没写什么数值的角色旋律太普通 / 太怪
    // 怎么调：中性一类：卡上没有数值，或各项都在中间时用它；其余各类都是从它往一边挪出来的
    neutral: { name: '中性', modes: ['penta-minor', 'penta-major', 'major'], register: 0, low: -2, high: 7, arc: 3.2, apexAt: 0.55, leap: 0.14, leapSize: 3, repeat: 0.1, swing: 0.3, stress: 0.35, holdLast: 2.2, breath: 1, speed: 1, motif: 'arch', motifLen: [3, 4], motifRate: 0.4, ornament: 0.15, slur: 2, letterVar: 0.6, phraseMax: 8 },
  },

  // 用户可能怎么说：我的角色被分到了不像她的那一类
  // 怎么调：每一类"像什么"的数值（e 精力 = 开心和精神的底色，w 温暖 = 亲近，r 拘谨，n 不安，p/c/k 俏皮/谨慎/安稳倾向比平均多多少，timbre 声音描述里的音色词）；角色卡的数值离哪一类最近就归哪一类
  prototypes: {
    bright: { e: 0.6, w: 0.1, r: -0.2, n: 0, p: 0.2, c: -0.1, k: 0, timbre: ['bright', 'lively', 'sweet'] },
    warm: { e: -0.05, w: 0.5, r: 0, n: -0.1, p: 0, c: 0, k: 0.3, timbre: ['gentle', 'calm'] },
    shy: { e: -0.3, w: 0.2, r: 0.4, n: 0, p: -0.2, c: 0.3, k: 0, timbre: ['soft'] },
    cool: { e: -0.2, w: -0.3, r: 0.1, n: 0.2, p: -0.2, c: 0.1, k: -0.1, timbre: ['cool', 'deep', 'husky'] },
    playful: { e: 0.2, w: 0.05, r: -0.1, n: 0.3, p: 0.5, c: -0.2, k: 0, timbre: ['lively'] },
    neutral: { e: 0, w: 0, r: 0, n: 0, p: 0, c: 0, k: 0, timbre: [] },
  },

  // 用户可能怎么说：旋律版比以前说得慢 / 太快
  // 怎么调：整体快慢的倍数；大了更快。每一类自己还有一个 speed
  pace: 1.45,

  // 用户可能怎么说：开心的时候调子还是不够亮 / 难过的时候不够暗
  // 怎么调：心情偏到多远（0 到 1）才换成她这一类的亮调式或暗调式；小一点更容易换
  moodModeAt: 0.3,

  // 用户可能怎么说：数值差不多的角色都被分到了中性 / 都没被分到中性
  // 怎么调：中性一类先占的便宜；大了更多角色归中性，小了更多角色归到有个性的类
  neutralMargin: 0.08,

  // 用户可能怎么说：我写了"清冷"但她的旋律还是不冷
  // 怎么调：声音描述里一个对得上的音色词，把她往那一类拉多少
  timbreBonus: 0.3,

  // 用户可能怎么说：一长句没标点，旋律一直往上 / 没有喘气
  // 怎么调：没标点的长句从中间换口气，每次停多少秒
  splitBreathS: 0.09,

  // 用户可能怎么说：和声太多 / 太少（试听用）
  // 怎么调：长到多少秒的音才配上很轻的和声
  harmonyMinS: 0.19,
});

/**
 * 功能：她的乐器声按心情换一种说法（先叫一声还是一路冲、哪儿停一下、前后哪半有劲、稀还是密、收尾软还是硬）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"。
 * 只管"逐字""旋律"两种念法（原来的念法、她的短应声不动）。平静没有这一层，和以前一个采样不差。
 * 快慢、音高、响度照旧归 shared/voice/speech-mood-tone.ts；这里在句子里面重新分配时间。
 * 快的音（间隔不到 0.12 秒）最多连着四个，之后换口气，不然听着像在发抖（平静不动）。
 * 规则在心情前面：问句最后一个音停在最高处、不下滑；旋律版每个乐句最后一个音的音高不动；最高的音不比平静时高（不刺耳）。
 *
 * 每个数的意思（不写就是不动）：
 *   call      整句第一个音当"先叫一声"：long 占几倍时间，gain 轻重，slide 往下拐几个半音
 *   reply     第一声之后的音：gain 轻重，down 低几个半音，slot 每个占几倍时间
 *   turn      句子从中间分两半（at 在几成处）：gap 中间停几个字的时间；front/back 两半的轻重，up 前半高几个半音，
 *             down 后半低几个半音，frontSlot/backSlot 两半每个字占几倍时间；rise 两半各自往上爬几个半音
 *   accent    每个乐句第一个音当重音：gain 轻重，up 高几个半音
 *   hmph      陈述句最后一个音当"哼"：前面停 gap 个字的时间，低 down 个半音，gain 轻重
 *   beats     整句最多响几下（字多时几个字并成一声；嘴跟着响的那几下走）
 *   fall      每个音自己落掉多快（0 一直一样响）
 *   dark      方波削掉多少亮度（低通赫兹，小是更闷、不扎耳）
 *   quiet     整句比原来的响度低几分贝（最多 1）
 *   free      不管"快音最多连四个就换气"这条
 *   inner     句子中间（句号后的开头、不是整句末尾的那一哼）重音用几成力；1 是和开头一样
 *   ceil      最高的音再压低几个半音（负数）；topGain 靠近最高的那几下的轻重
 *   hold      每个音响多长（倍；几个数轮着用），大是连、小是断
 *   rhythm    每个音占多长时间（几个数轮着用）
 *   accel     正数越说越快，负数越说越慢
 *   comma     逗号后等多久（倍）
 *   final     整句最后一个音拖多长（倍）
 *   length    整句总长（倍；失望、难过、想念到 1.2，别的 1.1 以内；一两个字的句子按差 0.15 秒算）
 *   attack    起音放慢多少秒（整句第一个音不放慢，出声时刻不动）
 *   flat      音高起伏留几成（0 一条直线，1 原样）
 *   climb     一个乐句从头到尾爬高几个半音
 *   hop       隔一个音跳高几个半音
 *   finalSlide 最后一个音往下滑几个半音
 *   gain      轻重（几个数轮着用）；fade 乐句里越说越轻的比例；finalGain 最后一个音的轻重
 */
import type { SpeechSay } from '../../voice/speech-mood-tone';

export interface Saying {
  readonly beats?: number; readonly fall?: number; readonly dark?: number; readonly ceil?: number; readonly topGain?: number; readonly quiet?: number; readonly free?: boolean; readonly inner?: number;
  readonly call?: { readonly long: number; readonly gain?: number; readonly slide?: number };
  readonly reply?: { readonly gain?: number; readonly down?: number; readonly slot?: number };
  readonly turn?: { readonly at: number; readonly gap?: number; readonly front?: number; readonly back?: number; readonly up?: number; readonly down?: number; readonly frontSlot?: number; readonly backSlot?: number; readonly rise?: number };
  readonly accent?: { readonly gain: number; readonly up: number };
  readonly hmph?: { readonly gap: number; readonly down: number; readonly gain: number };
  readonly hold?: readonly number[];
  readonly rhythm?: readonly number[];
  readonly accel?: number; readonly comma?: number; readonly final?: number; readonly length?: number;
  readonly attack?: number; readonly flat?: number; readonly climb?: number; readonly hop?: number; readonly finalSlide?: number;
  readonly gain?: readonly number[]; readonly fade?: number; readonly finalGain?: number;
}

// 用户可能怎么说：我要她一个字出一声 / 几个字并成一声听着不像逐字
// 怎么调：改成 true，想念、不高兴、亲近、失望的长句就不再几个字并成一声（别的都不变）
export const INSTRUMENT_SAYING_JOIN = { oneSoundPerCharacter: false };

export const INSTRUMENT_SAYING_KNOBS: Readonly<Record<SpeechSay, Saying>> = Object.freeze<Record<SpeechSay, Saying>>({
  // 用户可能怎么说：亲近的时候听不出她贴过来 / 听着像兴奋
  // 怎么调：叫一声、稀稀地接几下、尾音圆圆地拐下来；beats 小是更稀，call.long 大是第一声更长
  close: { call: { long: 1.7, gain: 1.05, slide: -1.5 }, reply: { gain: 0.75, down: 1 }, beats: 7, hold: [1.2], comma: 0.6, flat: 0.6, final: 1.25, finalSlide: -2, dark: 3000, quiet: 0.5 },
  // 用户可能怎么说：想念听着不像在等我 / 后面像打颤
  // 怎么调：响亮叫一声，停很久，再稀稀地轻叫三四下，一下比一下轻；beats 是整句响几下
  longing: { call: { long: 2.4 }, turn: { at: 0, gap: 3.5 }, beats: 5, reply: { gain: 0.65, down: 2 }, comma: 2, fade: 0.5, final: 2, length: 1.17, quiet: 0.5 },
  // 用户可能怎么说：失望听着不够泄气 / 掉得太突然
  // 怎么调：前半实实的，停一下，后半一下子又低又轻；turn.back 小是泄得更厉害，down 是掉多低
  disappointed: { turn: { at: 0.5, gap: 1, front: 1, back: 0.3, up: 1, down: 5, frontSlot: 1.25, backSlot: 0.85 }, beats: 9, hold: [0.8], final: 1.6, finalSlide: -0.8, fade: 0.2, length: 1.2, dark: 3400, quiet: 0.5 },
  // 用户可能怎么说：难过听着不够没力气 / 像提示音、像没电
  // 怎么调：一个字一声，一个比一个低、轻、慢，每声自己落掉；fall 大是落得快，climb 越负是越往下走
  sad: { fall: 0.9, hold: [0.7], climb: -5, accel: -0.5, fade: 0.3, attack: 0.012, comma: 1.6, final: 1.8, finalSlide: -1, length: 1.2, dark: 2400, quiet: 0.5 },
  // 用户可能怎么说：不高兴听着不够冲 / 像卡住了
  // 怎么调：开头重重一下，中间少而硬，停一下低低一"哼"；beats 是整句响几下
  upset: { accent: { gain: 1.4, up: 3 }, hmph: { gap: 2, down: 6, gain: 1.4 }, beats: 5, hold: [0.5], comma: 0.4, flat: 0.15, inner: 0.25 },
  // 用户可能怎么说：开心听着不像在笑 / 太闹
  // 怎么调：分成两串往上蹦，像笑了两声；turn.gap 是两串之间，rise 是每串爬多高；free 是快音不强制换气
  happy: { turn: { at: 0.5, gap: 1.8, rise: 5 }, rhythm: [1.3, 0.7], hold: [0.85], comma: 1.3, finalGain: 0.85, free: true },
  // 用户可能怎么说：兴奋听着不够冲 / 太闹
  // 怎么调：分成两串往上蹦，中间停一下；turn.gap 是两串之间，rise 是每串爬多高
  excited: { turn: { at: 0.5, gap: 1.8, rise: 5 }, rhythm: [1.3, 0.7], hold: [0.85], comma: 1.3, finalGain: 0.85, ceil: -1, topGain: 0.75, dark: 3200 },
  // 用户可能怎么说：安心听着不像松了口气
  // 怎么调：头一声长长地滑下来，后面轻轻软软的
  relieved: { call: { long: 2.4, slide: -3 }, turn: { at: 0, gap: 3 }, reply: { gain: 0.75 }, hold: [0.75], comma: 1, final: 1.7, finalSlide: -3 },
  // 用户可能怎么说：满足听着不像在哼哼
  // 怎么调：两个音一组，前一个连到后一个，组和组之间空一下
  content: { turn: { at: 0.5, gap: 1.6 }, hop: 3, rhythm: [0.65, 1.45], hold: [0.7, 0.5], final: 1.6, finalSlide: -1.8, flat: 0.7 },
  // 用户可能怎么说：安慰我的时候听着不够稳 / 太慢
  // 怎么调：两个音高一来一回轻轻摇
  comfort: { hop: 2.5, flat: 0.15, hold: [1.15], comma: 1.3, final: 1.6, gain: [1, 0.7] },
  // 用户可能怎么说：担心听着不像在迟疑
  // 怎么调：老在同一个音上，每三个字卡一下
  concerned: { rhythm: [0.8, 0.8, 1.9], hold: [0.7, 0.7, 1.1], flat: 0, comma: 1.2, final: 1.3 },
  // 用户可能怎么说：期待听着不像憋着劲
  // 怎么调：开头慢、越来越快、短短地往上爬，末尾悬着
  'tense-expectation': { turn: { at: 0.75, gap: 2.5 }, accel: 0.9, hold: [0.55], attack: 0.025, climb: 7, comma: 0.7, final: 3 },
  // 用户可能怎么说：害怕听着不够缩
  // 怎么调：小小快快一串，然后僵一下；轻、短
  afraid: { rhythm: [0.65, 0.65, 0.65, 2.1], hold: [0.5], flat: 0.3, comma: 0.6, final: 0.35, finalGain: 0.55, finalSlide: -2.2 },
});

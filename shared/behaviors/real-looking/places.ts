/**
 * "你看右上角" → a place of the screen (shares across and down). Closed words only, read on this computer from the line you sent her; nothing
 * is kept of the line. She looks only when you send her eyes there ("看右上角", "往左看", "右上角你看", "look left") or say something is in a
 * corner ("右上角有个东西"), never because a line happens to have a place and 看 in it: you telling about yourself ("我在左边看书"), about
 * somebody else ("妈妈在下面看店"), or what comes next ("下面看你的了") sends her nowhere. When in doubt she keeps looking at you. Pure.
 */
export interface ScreenPlace { readonly across: number; readonly down: number }

const EDGE = 0.07, FAR = 1 - EDGE;
type Row = readonly [words: string, across: number | null, down: number | null];
/** Longest first: "左上角" before "左边". */
const ZH: readonly Row[] = [
  ['左上角?', EDGE, EDGE], ['右上角?', FAR, EDGE], ['左下角?', EDGE, FAR], ['右下角?', FAR, FAR], ['任务栏', 0.5, 0.985], ['屏幕(?:的)?(?:正)?(?:中间|中央)|正?中(?:间|央)|正中', 0.5, 0.5],
  ['左(?:边|侧|面|手边|方)', EDGE, null], ['右(?:边|侧|面|手边|方)', FAR, null], ['上(?:边|面|方)|顶上|最上', null, EDGE], ['下(?:边|面|方)|底下|最下', null, FAR],
];
/** "往左看": one word is enough after 往 / 向 / 朝, and before 看. */
const WAY: Readonly<Record<string, ScreenPlace>> = { 左: { across: EDGE, down: 0.5 }, 右: { across: FAR, down: 0.5 }, 上: { across: 0.5, down: EDGE }, 下: { across: 0.5, down: FAR } };

const LOOK = '(?:看|瞧|瞅|望|瞄|注意)', OF = '(?:一下|一眼|看|瞧|下|着|向|到|见)?(?:你的?|我的?)?(?:屏幕|桌面|电脑)?(?:上)?的?(?:最|靠)?';
/** After "看<place>": a part of a text or a film is no place of the screen ("看中间那段"); after "<place>看": only the end of the asking, never 看书, 看你的. */
const TEXT = /^的?(?:那|这)?一?(?:段|集|章|句|页|节|部|篇|条|行)|^的?(?:内容|剧情|文字|回答|消息)/;
const CLOSES = /^(?:那边|那儿|那里|这边|这儿|这里)?(?:你|快|快点|再|来)*(?:看|瞧)(?:一下|一眼|看|瞧)?(?:$|[啊呀哦嘛吧呢~～]|那|这|有)/;
/** Before the asking: you say what you do yourself, or she is asked not to. "我让你看", "我想你看" ask her. */
const TELLS = /我(?!(?:想|要|让|叫|给|求)[^看]{0,4}你)/, NOT = /(?:别|不要|不用|不|没|甭|少)[^，。,.!?！？]{0,3}$/;
/** "看到右上角" asks only as "能看到…"; "电影看到中间" tells. */
const REACHED = /^(?:看|瞧|瞅|望)[到见]/, CAN = /(?:能|可以|能不能|有没有)$/;

/** "看这里" / "看我鼠标": where your cursor is. "看这里的天气" is not. */
const HERE_ZH = /(?:看|瞧)(?:一下|一眼|看|下|着)?(?:我的?)?(?:(?:这里|这儿|这边)(?!的)|鼠标)/, HERE_EN = /^look (?:over |right )?(?:here|at (?:the|my) (?:cursor|mouse|pointer))\b/;

const EN: readonly (readonly [RegExp, number | null, number | null])[] = [
  [/\b(top|upper)[ -]left\b/, EDGE, EDGE], [/\b(top|upper)[ -]right\b/, FAR, EDGE], [/\b(bottom|lower)[ -]left\b/, EDGE, FAR], [/\b(bottom|lower)[ -]right\b/, FAR, FAR],
  [/\btask ?bar\b/, 0.5, 0.985], [/\b(middle|cent(er|re)) of the screen\b/, 0.5, 0.5],
  [/\b(to|on|at) (the|your|my) left\b|\bleft side\b|^look left\b/, EDGE, null], [/\b(to|on|at) (the|your|my) right\b|\bright side\b|^look right\b(?! (at|in|into|now|here|there)\b)/, FAR, null],
  [/\b(at|to) the top\b|^look up( there)?$/, null, EDGE], [/\b(at|to) the bottom\b|^look down( there)?$/, null, FAR],
];
/** Asked of her: the line begins with it, or only a few asking words come before. */
const ASKS_EN = /^(?:(?:please|now|hey|hi|ok|okay|quick|quickly|just|and|then|so|oh|wow|can you|could you|would you|will you|have a|take a|let's) )*(look|watch|check|see|glance)\b/;
const LONGEST = 60;

/** "你左边" is hers: she faces you, so on the screen it is the other side. "我左边" is yours, and the screen's. */
const hers = (across: number, words: string): number => /你的?(?:屏幕|桌面|电脑)?的?$/.test(words) && !/(?:屏幕|桌面|电脑)的?$/.test(words) ? 1 - across : across;

function zh(line: string, asked: boolean): ScreenPlace | 'cursor' | null {
  const free = (before: string) => !NOT.test(before) && !TELLS.test(before);
  const here = HERE_ZH.exec(line);
  if (here && free(line.slice(0, here.index))) return 'cursor';
  const way = /[往向朝]([左右上下])(?:边|面|方)?(?:看|瞧|瞅|望)(?!到|见|了|过)/.exec(line);
  if (way && free(line.slice(0, way.index))) return WAY[way[1]!]!;
  for (const [words, across, down] of ZH) {
    const at = new RegExp(words).exec(line);
    if (!at) continue;
    const before = line.slice(0, at.index), after = line.slice(at.index + at[0].length), place = (side = '') => ({ across: across === null ? 0.5 : hers(across, side), down: down ?? 0.5 });
    const verb = new RegExp(`${LOOK}${OF}$`).exec(before);
    if (verb) {
      const lead = before.slice(0, verb.index);
      return free(lead) && !TEXT.test(after) && (!REACHED.test(verb[0]) || CAN.test(lead)) ? place(verb[0]) : null;
    }
    const to = /[往向朝](?:你的?|我的?)?(?:屏幕|桌面)?的?$/.exec(before);
    if (to) return free(before.slice(0, to.index)) && /^(?:看|瞧|瞅|望)(?!到|见|了|过)/.test(after) ? place(to[0]) : null;
    const start = /^(?:你|快|喂|哎|诶|就|在|屏幕|桌面|的|那个)*$/.test(before);
    if (start && (asked || CLOSES.test(after) || (/角$/.test(at[0]) && /^(?:那边|那里|那儿)?(?:有|那个|那是|弹|跳|冒|出现|亮)/.test(after)))) return place(before);
    return null;
  }
  return null;
}
function en(line: string): ScreenPlace | 'cursor' | null {
  const ask = ASKS_EN.exec(line);
  if (!ask) return null;
  const said = line.slice(ask.index + ask[0].length - ask[1]!.length).replace(/[ .!?~]+$/, '').replace(/ (please|now)$/, '');
  if (HERE_EN.test(said)) return 'cursor';
  for (const [words, across, down] of EN) {
    const at = words.exec(said);
    if (at) return { across: across === null ? 0.5 : / your /.test(at[0]) ? 1 - across : across, down: down ?? 0.5 };
  }
  return null;
}

export function placeSaid(text: unknown): ScreenPlace | 'cursor' | null {
  if (typeof text !== 'string') return null;
  let asked = false; // "你看，右上角！"
  for (const part of text.split(/[，。！？!?,;；\n]|\.\s/)) {
    const line = part.trim();
    if (!line || line.length > LONGEST) { asked = false; continue; }
    const place = zh(line, asked) ?? en(line.toLowerCase());
    if (place) return place;
    asked = /^(?:你|快|来|哎|诶)*(?:看|瞧)(?:看|呀|啊|哦)?$/.test(line);
  }
  return null;
}

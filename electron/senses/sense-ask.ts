// Does this message of the user's ask to switch a sense, and which way? (I-137; the shape of the sentence, 2026-12-25.)
// The senses never open by themselves (the user taps a card), so a wrong "yes" means she is told something false or a card pops up
// that should not. So: a negated ask is an ask for it to be OFF; a question about it, a report of something done, and a sentence
// about another thing ("屏幕保护", "screen saver") ask for nothing. When unsure: nothing, and she reads the user's words herself
// (I-309). No Electron import: tests drive it through sense-cards.ts askedSenses.

import { asksForOn, passedOn, standsAfterSplit, takesItBack, withVerbTogether } from './sense-not-asked';

export type SenseDirection = 'on' | 'off';
export interface SenseNames { words: RegExp; asksOn?: RegExp }

// A switch verb close to the sense's name. "开着吗" / "开了吗" ask about the state: not an ask to switch.
const ON_WORDS = /打开(?!了?[吗嘛么没？?])|开启(?!了?[吗嘛么没？?])|启用|开一?下|开开|开起来|开(?:吧|呗|啊)|开了(?![吗嘛么没？?])|帮我开|给我开|开个|\b(?:turn on|enable|switch on)\b/iu;
const OFF_WORDS = /关掉(?!了?[吗嘛么没？?])|关闭(?!了?[吗嘛么没？?])|关一?下|关上|关了(?![吗嘛么没？?])|关(?:吧|呗)|停掉|停用|别(?:再)?用|不要(?:再)?用|不用了|\b(?:turn off|disable|switch off)\b/iu;
const NEAR = 12;
/** English words are longer: "switch off the camera" puts the verb 15 characters before the name. */
const NEAR_LATIN = 20;
/** Where a clause ends: a verb in the next clause is about something else ("关掉朗读，摄像头还好吗"). */
const CLAUSE = /[^，。！？；,.!?;\n]*[，。！？；,.!?;\n]?/gu;

// The name is the thing switched only when what follows it goes on with the asking; anything else makes it part of another noun.
const CN_AFTER = /^(?:共享|分享|姿势识别|识别|功能|画面|的(?=姿势|发图|功能|话|脸))*(?:$|(?:千万|绝对|以后|今后|今天|今晚|永远|一定|最好|真的|暂时|坚决|从此|请)+(?:[你我都也就可]|还是)*(?:别|不|甭|勿|禁|休|莫)|禁止|严禁|怎么样|认认|[\s吧呗啊哦呀啦嘛么吗了喔哈~～…“”"'）)]|一?下|看|让|给|好|行|可以|陪|跟|和|来|瞧|瞅|试|没|也|就|都|先|再|然后|现在|开|启|关|打开|停|别|不|帮|麻烦|请|我|你|她|发|拍|照|对|等|可|能|要|还|谢|成|快|马上|赶紧|赶快|立刻|一起|以|暂|全|亲|宝)/u;
/** "看看我屏幕上的代码" still looks at the screen. */
const LOOKED_AT = /^(?:[上里的]|为什么|怎么|是不是|有没有)/u;
const EN_AFTER = /^(?:[\s'"”)]*$|\s*(?:please|pls|for|now|sharing|share|so|to|and|on|off|then|again|check|recognition|if|because|while|when|too|thanks)\b)/iu;

// Negation in front of the verb, with only words that belong to the same ask between them.
// The user never asked for it, dislikes it, forbids it or dares her to: as much a no as "别" ("我没让你打开摄像头", "禁止打开摄像头").
const CN_NEVER_ASKED = '没有?(?:让|叫|请|要|说|同意|允许|答应|必要|想|打算|准备)|(?<![打看听想要])不(?:喜欢|愿意?|应?该|同意|允许|让|希望|建议|打算|准备|答应|敢|是(?:让|叫|请|要)(?![^，。]*[吗么嘛][？?]?$))'
  + '|(?<![不没])(?:禁止|严禁|拒绝|讨厌|反对|休想)|(?<!多)少(?=给我|打开|开)|莫|(?<![不勇])敢(?!不)';
const CN_NOT = '(?:' + CN_NEVER_ASKED + '|(?<![特个分区告离识辨])别(?!的|人|处)|不要|不用|不想|不许|不准|不能|不可以|不必|不需要|甭|勿|停止|(?<![打开看听想要])不(?=打开|开|看|听|陪))';
// Keep the words in these repeated groups from being spelled by one another ("偷" covers "偷偷"): otherwise an odd sentence makes
// the match take minutes in the main process.
// "不要在我换衣服的时候打开摄像头": a time clause between the "not" and the verb.
// Each word here is read one way only. The open "趁我…" may hold any of the others, so it stands once: in the repeated list every "趁我" was two
// readings, and "别趁我趁我…" 30 times would have held the host for a minute (2026-12-26; tests/sense-words-quick.test.ts stretches every rule).
const CN_STEP = '(?:在[^，。在趁]{0,12}?时候?|趁(?:我|你)?不在|再|老是?|总是?|一直|自己|偷|随便|直接|先|乱|现在|给我|帮我|帮忙|让她|让你|让我|跟我|和她|把|我的|你的|要|过|你|我|她|他|那个|这个|屏幕共享|屏幕|摄像头|相机|镜头|电脑(?:里|上)?的?声音|系统声音|\\s)*?';
const CN_BETWEEN = `${CN_STEP}(?:趁[^，。在趁]{0,8}?${CN_STEP})?`;
const CN_ON = '(?:打开|开启|启用|开(?!玩笑|心|始|车|会|口|门|灯)|用|看(?:着|看|一?下)?我的?屏幕|看(?=屏幕)|(?:一起|陪我)(?:听|看))';
const EN_NOT = "\\b(?:(?:don't|dont|do not|never|stop|quit|no need to|not to|refuse to|rather not|no way|you (?:shouldn't|should not|can't|cannot|can not|mustn't|must not|may not))\\s+(?:(?:want|need)\\s+(?:you\\s+)?to\\s+|you\\s+|ever\\s+|just\\s+|please\\s+|dare\\s+)*"
  + "|(?:didn't|did not|never)\\s+(?:ask(?:ed)?|tell|told|allow(?:ed)?|want(?:ed)?|said|say)\\s+(?:you\\s+)?(?:(?:to|could|can)\\s+)?)";
const NOT_ON = new RegExp(`${CN_NOT}${CN_BETWEEN}${CN_ON}|${EN_NOT}(?:turn(?:ing)? on|enabl(?:e|ing)|switch(?:ing)? on)\\b`, 'giu');
const NOT_OFF = new RegExp(`${CN_NOT}${CN_BETWEEN}(?:关(?!系|于|心)[掉闭上]?|停[掉用]?)|${EN_NOT}(?:turn(?:ing)? off|disabl(?:e|ing)|switch(?:ing)? off)\\b`, 'giu');

/** Not done yet: a report, no ask either way ("你没打开摄像头", "没法打开摄像头"). */
const NOT_YET = new RegExp(`没(?:有|法|办法|空|时间)?${CN_BETWEEN}(?:打开|开启|启用|开(?!玩笑|心|始|车|会|口|门|灯))`, 'gu');

/** "能不能…" "要不要…": a question in form that asks for something. */
const A_NOT_A = /能不能|可不可以|可以不可以|要不要|好不好|行不行|想不想|开不开|看不看/gu;
/** Questions about what happened or why. */
const ASKS_ABOUT = /该不该|是不是|有没有|会不会|怕[你她他]|为什么|为啥|怎么(?!样)|干嘛|谁|什么时候|^\s*(?:(?:do(?! not| me a)|does|did|have|has|had|is|are|was|were)\s|(?:why(?! not)|how(?! about)|when|who|what)\b)/iu;
/** Something already done or going on: the word governs the switching verb ("我刚开了…"), not anything else ("我刚下班陪我听歌吧"). */
const DONE = /(?:刚(?!好)|已经|昨天|前天|早就|以前|昨晚|偷偷|动不动|又|老是?|总是?|每次|天天|经常|居然|竟然|果然|(?:^|[我你他她它])之前|上次|正在)(?:就|都|又|还|也|才|刚|偷偷|自己|你|我|她|他|陪我|把|的|那个|这个|摄像头|相机|屏幕共享|屏幕|电脑声音|\s)*?(?:打开|开启|开|关|停|看|听)|[开关]过/u;
/** A suggestion worded as a question: it asks her to. */
const SUGGESTS = /为什么不(?=[^，。！？]*试)|\bwhy not\b|\bhow about\b|\bis it (?:ok|okay|alright)(?: to)?\b|\bdo me a favou?r\b/giu;
/** Where the words after the ask start saying what it is for: a question or a past in there is not about the ask. */
const PURPOSE = /吧|呗|啦|看(?![得到见起过了法]|我[了过])|瞧|瞅|给你|让你|认认/u;
/** "看看我的屏幕…": whatever follows is what to look at, unless it asks whether she has ("…了吗"). */
const LOOK_NOW = /看(?:看|一?下).*屏幕$/u;
/** Words that make it an ask whatever else the clause says. */
const TOLD = /帮我|帮忙|给我|让你|叫你|请(?!问)|麻烦/u;
const POLITE = /能|可以|好吗|行吗|要不|吧|呗|一起|陪我|\b(?:can|could|would|will) you\b|\bplease\b/iu;
const QUESTION = /[？?]\s*$|(?:[吗么]|了没有?)(?:[呀啊呢]?)[，。！；,.!;\s]*$/u;
/** "…开了": an order only as "把…开了" (not "我把…"), with no one named, or with 吧. Otherwise it tells what happened. */
const LE = /(?:打开|开启|开|关掉|关闭|关上|关|停掉)了/u;

// What a "not" is about: "别看屏幕了陪我听歌" is about the screen only, and speech often has no comma to say so.
/** Between the refused verb and the name that is its object: only "that", "my". */
const ITS = /^了?(?:[我你她他]的|那个|这个|那|这|破|他妈的|一下|的|\b(?:the|my|your|that|this|a|damn)\b|\s)*$/iu;
/** After a refused verb with no object ("摄像头就不要开了"): nothing, or the next ask. Then it is about the name in front of it. */
const NOTHING_AFTER = /^(?:[了啦吧呗啊呀哦嘛]|好吗|好不好|行吗)*(?:$|[\s，。！？；,.!?;…~～]|陪|跟|打开|帮|给|让|我|你|就|好|行|现在|一起|求|拜托|谢)/u;
/** Is the refused verb at [from, to] about this sense? */
function refuses(clause: string, found: { named: [number, number][]; phrases: [number, number][] }, [from, to]: [number, number]): boolean {
  return [...found.named, ...found.phrases].some(([a, b]) => a < to && b > from)
    || found.named.some(([a]) => a >= to && ITS.test(clause.slice(to, a)))
    || (found.named.some(([, b]) => b <= from) && NOTHING_AFTER.test(clause.slice(to)));
}

/** The part of the clause that is the ask itself: up to the first word after the name that starts saying what it is for. */
function askPart(clause: string, named: [number, number][], phrases: [number, number][]): string {
  const [from, end] = [...phrases, ...named].sort((a, b) => a[1] - b[1])[0] ?? [0, clause.length];
  const tail = clause.slice(end);
  if (LOOK_NOW.test(clause.slice(from, end)) && !/^[了过没吗]/u.test(tail)) return clause.slice(0, end);
  const purpose = PURPOSE.exec(tail);
  return purpose ? clause.slice(0, end + purpose.index + purpose[0].length) : clause;
}

/** The places in one clause where this sense is named (or asked for by a phrase of its own), as [start, end]. */
function hits(clause: string, spec: SenseNames): { named: [number, number][]; phrases: [number, number][] } {
  const all = (pattern: RegExp) => [...clause.matchAll(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))]
    .map(match => [match.index ?? 0, (match.index ?? 0) + match[0].length] as [number, number]);
  const goesOn = (end: number, looked: boolean) => {
    const rest = clause.slice(end).replace(/[，。！？；,.!?;\n]$/u, '');
    const latin = /[a-z]$/iu.test(clause.slice(0, end));
    return (latin && EN_AFTER.test(rest)) || (!/^\s*[a-z]/iu.test(rest) && CN_AFTER.test(rest)) || (looked && LOOKED_AT.test(rest));
  };
  const phrases = spec.asksOn ? all(spec.asksOn).filter(([, end]) => !clause.slice(0, end).endsWith('屏幕') || goesOn(end, true)) : [];
  const looked = ([from, to]: [number, number]) => phrases.some(([a, b]) => from >= a && to <= b);
  return { named: all(spec.words).filter(hit => goesOn(hit[1], looked(hit))), phrases };
}

function clauseAsks(raw: string, spec: SenseNames): SenseDirection[] {
  // The face check's own name carries "是不是"; 别忘了 asks for the thing.
  let clause = raw.replace(/’/gu, "'").replace(/认出.{0,4}是不是我/gu, '认出我')
    .replace(/别忘了?|不要忘了?|\b(?:don't|do not) forget to\b/giu, '');
  clause = withVerbTogether(clause);
  let request = false;
  clause = clause.replace(A_NOT_A, () => { request = true; return '能'; }).replace(SUGGESTS, () => { request = true; return '能'; });
  const found = hits(clause, spec);
  if (!found.named.length && !found.phrases.length) return [];
  if (ASKS_ABOUT.test(askPart(clause, found.named, found.phrases))) return [];
  const directions = new Set<SenseDirection>();
  const blank = (text: string) => (/^(?:别|不用|不要|甭|不必)/u.test(text) ? '□' : '■').repeat(text.length);
  let refused = false;
  const rest = clause.replace(NOT_ON, (text, at: number) => { refused ||= refuses(clause, found, [at, at + text.length]); return blank(text); }).replace(NOT_OFF, blank).replace(NOT_YET, blank);
  if (refused) directions.add('off');
  // Positions are unchanged by the blanking; what is judged below is the ask, not what it is for.
  const judged = askPart(rest, found.named, found.phrases);
  const question = QUESTION.test(askPart(clause, found.named, found.phrases));
  // "你不开摄像头吗" invites or wonders: neither way.
  if (question && !request && /(?<![打开看听想要])不(?=打开|开|看|听|陪)/u.test(judged)) return [];
  // "帮我打开了吗" asks whether it was done; "可以关掉了吗" still asks for it.
  if (!request && /了(?:[吗么]|没)/u.test(judged) && !/能|可以/u.test(judged)) return [...directions];
  const told = TOLD.test(judged);
  if (!told) {
    if (DONE.test(judged)) return [...directions];
    if (question && !request && !POLITE.test(judged)) return [...directions];
    const le = LE.exec(judged);
    if (le && !/吧|呗/u.test(judged) && !/能|可以/u.test(judged.slice(0, le.index))) {
      const before = judged.slice(0, le.index);
      const nameFirst = found.named.some(([from]) => from < le.index);
      if (/我|他|她|它|你(?!把)/u.test(before) || (nameFirst && !before.includes('把'))) return [...directions];
    }
  }
  if (found.phrases.some(hit => asksForOn(rest, hit, true)) && spec.asksOn!.test(rest) && !/他|别人|人家|有人/u.test(rest)) directions.add('on');
  for (const [from, to] of found.named) {
    const near = /[a-z]/iu.test(rest.slice(from, to)) ? NEAR_LATIN : NEAR;
    const around = rest.slice(Math.max(0, from - near), to + near);
    if (!refused && ON_WORDS.test(around) && asksForOn(rest, [from, to], false)) directions.add('on'); // refused: a "打开" nearby is for something else ("别开摄像头了打开屏幕共享")
    if (OFF_WORDS.test(around)) directions.add('off');
  }
  return [...directions];
}

/** The directions this text asks for one sense, clause by clause. */
export function directionsAsked(text: string, spec: SenseNames): Set<SenseDirection> {
  const out = new Set<SenseDirection>();
  let previous = '', split = false, unlisted = false; // unlisted: a clause that asks nothing and is not one of the known harmless ones
  for (const [clause] of text.matchAll(CLAUSE)) {
    if (!clause) continue;
    const asked = clauseAsks(clause, spec);
    if (takesItBack(clause)) out.delete('on');
    unlisted ||= !asked.length && !standsAfterSplit(clause);
    for (const direction of asked) if (direction !== 'on' || !passedOn(previous)) out.add(direction);
    split ||= asked.includes('on') && withVerbTogether(clause) !== clause;
    previous = clause;
  }
  if (split && unlisted) out.delete('on');
  return out;
}

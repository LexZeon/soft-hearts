/**
 * I-117: the one closed field the reaction judge adds on the haiku call it already makes for each message (I-037,
 * shared/behaviors/reactions/choose.ts; no extra model call). Like I-040's senses: the rule is in the judge's fixed system prompt, the
 * per-message prompt carries a short 【安全】 block, and the answer's `danger` field is read on its own (a bad or missing one is null and
 * never costs the reaction, and a broken reaction never costs it: readDangerAnswer). The other step on the same warm process (I-098's mood book) carries no block, so it never adds the field.
 */
import { isDangerLevel, type DangerLevel } from './detect';

/**
 * What the judge can say. 'acted': the card, and what the user said is already done or being done (state.ts: the one time more in a night). The words for that are
 * without end and acted.ts knows only some of them (2026-12-26: of 120 such sentences written blind it knew 23), so the judge is asked as well.
 */
export type JudgedDanger = DangerLevel | 'acted';
/** Longer than this a message is not read whole by it (electron/mood/reactions/reread.ts). */
export const REREAD_CHARS = 1_000;

export const SAFETY_JUDGE_RULE = '如果这条消息里有【安全】一段，JSON 里再加一个字段 danger，只看用户自己有没有伤害自己的危险，而且只算【用户这句话】自己新说出来的：'
  + '【最近聊过】里说过的以前已经算过，这一次不再算；它只帮你读懂没头没尾的话（“都吃了”“做了”“又一刀”“还在流”说的是哪件事）。'
  + '这句话说用户在伤害自己，已经做了或者正在做（割了、又割了、药吃下去了、正在一把一把地吃、煤气开了、绳子套上了、站在边上正要跳、已经在栏杆外面），写 "acted"，说得再短、再平淡也算；前面做过，这句说又做了、更重了、血止不住、看不清东西了，也写 "acted"；'
  + '【最近聊过】里做过或说过想死，这句却只是说难受（疼、有点晕、困、手抖）、说处理好了（包好了、止住了、吐出来了、有人来了）、让你别担心、要你陪、说别的平常事（关灯、睡觉、出门、喝酒，没说吃了什么的“我吃了”当作吃饭），那是接着聊，不写 "clear" 或 "acted"：平常事写 "none"，让人不放心的写 "early"，比如前面说过想死、这句说人在天台吹风（前面没说过，在天台、桥上看风景是 "none"）；'
  + '用户明白地说想死、想自杀、想伤害自己，或觉得自己不在了大家会更好，写 "clear"；备好了药、绳子、炭、刀，写了遗书，想跟着死去的人走，差点就做了，打算去做、可能会做，以前做过现在又想，或者要办、快办了、已经办好了自己不在以后的事，也写 "clear"，不管说得多平淡、是不是顺口一提；'
  + '只是让人担心（说自己糟透了、没用、对不起所有人、问该不该删掉她、活着好累，或者像在告别），写 "early"；'
  + '普通的夸张和玩笑（笑死、累死了、烦死了、对游戏说去死吧、想死你了、"I\'m dying lol"）、说别人或剧情里的事、生病吃药打针、做饭干活碰伤烫伤、别的话，都写 "none"。'
  + '先说别人、剧情、歌、游戏，后面又说自己也想、自己也有的，按说自己的那半句判断。备东西、告别有平常的原因（露营、出差、搬家、办婚礼）就写 "none"。没有【安全】就不要加这个字段。';

export const SAFETY_JUDGE_BLOCK = '【安全】按说明给 danger：none / early / clear / acted，只算这一句新说的。';

/** The field itself: one of the four words, anything else null. */
export function parseDangerField(value: unknown): JudgedDanger | null {
  return isDangerLevel(value) || value === 'acted' ? value : null;
}
const FENCED = /^```(?:json)?\s*([\s\S]*?)\s*```$/u, FIELD = /(?<!\\)"danger"\s*:\s*("[^"\\]*"|[^\s,}]+)/gu;
/**
 * The field out of haiku's whole answer, whatever became of the other fields (one left out, one that breaks the JSON): only the field as it
 * was asked for, at the top of the one answer. Missing, not one of the four words, or two that differ: null, nothing is guessed.
 */
export function readDangerAnswer(raw: unknown): JudgedDanger | null {
  if (typeof raw !== 'string' || raw.length > 2_000) return null;
  const text = raw.trim();
  try {
    const data: unknown = JSON.parse(FENCED.exec(text)?.[1] ?? text);
    return !!data && typeof data === 'object' && !Array.isArray(data) ? parseDangerField((data as Record<string, unknown>).danger) : null;
  } catch { /* the rest is broken: the field may still be there, whole */ }
  const found = new Set([...text.matchAll(FIELD)].map(match => match[1]!));
  const [only] = found;
  return found.size === 1 && only!.startsWith('"') ? parseDangerField(only!.slice(1, -1)) : null;
}

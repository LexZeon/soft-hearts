// Which reminder "不用提醒了" means (Codex T-1545). Order: the one the message names (shares meaningful text with its stored words; two equal
// matches: none is cancelled and she is told to check), then the one being said, then "just said" (answered once only), then the newest. The old rule was always the newest one made, so with two waiting it cancelled the one the
// user was not looking at. Now: the one that is being said right now; else the one she said a moment ago (it is done, nothing else is touched);
// else, with nothing to go by, the newest as before, but the hint names it and the ones still waiting so her own reply says what went.
// Round 2 (Codex T-1581/T-1583): the one she just said is a candidate too (naming it = "already done", nothing else is touched); a match that
// rests only on a shared generic part, or on a few characters, asks instead of cancelling; real words that match nothing never fall to the newest.
import { allQuoteSpans, tidyApostrophes } from '../../../shared/behaviors/moments/reminder-intent';
import { parseReminderRequest } from '../../../shared/behaviors/moments/reminder-parse';
import { holdsBack, mentionsTime, pointsBySpan, saidWhen } from '../../../shared/behaviors/moments/said-when';
import type { StoredReminder } from './reminder-store';
import { pickByTime } from './timed-target';

export interface RecentlySaid { readonly id: string; readonly what: string; readonly at: number; readonly dueAt?: number }

export type CancelTarget =
  | { readonly kind: 'cancel'; readonly item: StoredReminder; readonly why: 'named' | 'being-said' | 'newest' | 'timed' | 'named-timed'; readonly others: readonly StoredReminder[]; readonly now?: number }
  | { readonly kind: 'already-said'; readonly said: RecentlySaid; readonly others: readonly StoredReminder[]; readonly now?: number }
  | { readonly kind: 'time-miss'; readonly why: 'none' | 'many' | 'clash'; readonly matches: readonly StoredReminder[]; readonly waiting: readonly StoredReminder[]; readonly said?: RecentlySaid; readonly now: number }
  | { readonly kind: 'held'; readonly why: 'except' | 'asked' | 'keep' | 'unread'; readonly waiting: readonly StoredReminder[]; readonly now: number }
  | { readonly kind: 'ambiguous'; readonly matches: readonly StoredReminder[]; readonly others: readonly StoredReminder[]; readonly said?: RecentlySaid; readonly sure: boolean }
  | { readonly kind: 'unmatched'; readonly waiting: readonly StoredReminder[] }
  | { readonly kind: 'none' };

/** The cancel phrase itself says nothing about which reminder; these pieces are dropped from the message before comparing. */
const CANCEL_PHRASE = /提醒|不用|不要|取消|别再|别|甭|无需|\b(?:don'?t|do not|no need to|never mind|cancel|remind|stop|reminder|the|that|my|me)\b/giu;

/** Units of a text: CJK character pairs (one character when there is only one), and latin words of three letters or more. */
function units(text: string): string[] {
  const out: string[] = [];
  for (const run of text.toLowerCase().match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+/gu) ?? []) {
    const chars = Array.from(run);
    if (chars.length === 1) out.push(chars[0]);
    for (let i = 0; i + 1 < chars.length; i++) out.push(chars[i] + chars[i + 1]);
  }
  for (const word of text.toLowerCase().match(/[a-z0-9]{3,}/gu) ?? []) out.push(word);
  return out;
}

/** How much of the stored words the message repeats (0..1): the share of the reminder's own units found in the message. */
export function nameScore(message: string, what: string): number {
  const own = [...new Set(units(what.replace(CANCEL_PHRASE, ' ')))];
  if (!own.length) return 0;
  const said = message.replace(CANCEL_PHRASE, ' ').toLowerCase();
  const chars = Array.from(said.replace(/[^\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/gu, ''));
  return own.filter(unit => said.includes(unit) || (unit.length === 1 && chars.includes(unit))).length / own.length;
}

/** Particles, pointers and time words around the name that carry no name themselves. */
const FILLER_WORDS = /[了吧啊呀呢嘛哦喔的那这条个一下刚才吗我]|[零〇一二两三四五六七八九十\d]+\s*(?:个)?半?\s*(?:分钟|分|小时|钟头|点)\s*半?\s*(?:后|之后|以后)?|\bin \d+ ?(?:min|hour)\w*/giu;
const PUNCT = /[\s，,。.！!？?、~～:：;；"'“”「」『』（）()]+/gu;

/** Said in passing around a take-back; they name no reminder. */
const ASIDES = /算了|算啦|罢了|好了|好啦|行了|那就|嗯|\b(?:ok(?:ay)?|alright|actually|never ?mind|forget it|nah|please|thanks)\b/giu;

/** The words of the message beyond the cancel phrase (empty for a bare "不用提醒了"). */
function contentUnits(message: string): string[] {
  return units(message.replace(ASIDES, ' ').replace(CANCEL_PHRASE, ' ').replace(FILLER_WORDS, ' ').replace(PUNCT, ' '));
}

/** How much of what the message says (beyond the cancel phrase) is found in the reminder's words (0..1). Many words of its own that the reminder lacks mean it names something else. */
function coverage(own: readonly string[], what: string): number {
  if (!own.length) return 0;
  const text = what.toLowerCase();
  return own.filter(unit => text.includes(unit)).length / own.length;
}

/** A match is clear when most of the reminder's words, or most of what the message said, are shared. Only a shared generic part (「快递」 of 取快递 / 寄快递) is not. */
const NAMED_AT = 0.5, CLEAR_AT = 0.75;

interface Read { readonly score: number; readonly clear: boolean }
function read(own: readonly string[], message: string, what: string): Read {
  const score = nameScore(message, what);
  return { score, clear: score >= NAMED_AT && Math.max(score, coverage(own, what)) >= CLEAR_AT };
}

/**
 * Round 5 (Codex T-1629/T-1630/T-1631/T-1633): a quotation that is itself a reminder sentence ("‘取快递不用提醒了’") names nothing, so a name inside it
 * is never the one to cancel; only what is said outside it counts. A quotation that is just a name ("“取快递”不用提醒了") still is the name.
 */
export function withoutQuotedCommands(message: string, now: number): string {
  return scanQuotedCommands(message, now).text;
}

/**
 * Round 6 (Codex T-1659/T-1663): the same scan also says whether a blanked quotation was itself a cancel ("‘取快递不用提醒了’，不用提醒了。").
 * Then the outer bare cancel has nothing to go by, and with several waiting a guess at the newest is wrong as often as right.
 */
function scanQuotedCommands(message: string, now: number): { readonly text: string; readonly quotedCancel: boolean; readonly found: boolean } {
  let out = '', at = 0, quotedCancel = false, found = false;
  // Round 7 (DeepSeek c604): paired and unpaired quote marks alike, and a quotation inside a quotation ("“他说「取快递不用提醒了」”") is read too.
  for (const span of allQuoteSpans(message)) {
    if (span.start < at) continue;
    let command = false;
    try {
      const request = parseReminderRequest(span.inner, now), nested = scanQuotedCommands(span.inner, now);
      command = request !== null || nested.found;
      if (request?.kind === 'cancel' || nested.quotedCancel) quotedCancel = true;
    } catch { command = true; }
    if (!command) continue;
    found = true;
    out += message.slice(at, span.start) + ' '.repeat(span.end - span.start);
    at = span.end;
  }
  return { text: out + message.slice(at), quotedCancel, found };
}

export function pickCancelTarget(waiting: readonly StoredReminder[], rawMessage: string, beingSaidId: string | null, recent: RecentlySaid | null, now: number, justSaidMs: number): CancelTarget {
  const scanned = scanQuotedCommands(rawMessage, now), quotedCancel = scanned.quotedCancel;
  const message = tidyApostrophes(scanned.text); // the parser reads "Don’t" as a cancel phrase, so the picker must too (round 7)
  const own = contentUnits(message);
  const reads = waiting.map(item => ({ item, ...read(own, message, item.what) }));
  const justSaid = recent && now - recent.at >= 0 && now - recent.at <= justSaidMs ? recent : null;
  const held = holdsBack(message);
  if (held && waiting.length) return { kind: 'held', why: held, waiting, now };
  // A clock or a day said ("不用八点叫我了"): that decides, together with the name when one is said.
  const when = saidWhen(message, now);
  if (when) return pickByTime(when, waiting, what => read(own, message, what), waiting.find(item => item.id === beingSaidId), justSaid, now);
  const said = justSaid ? read(own, message, justSaid.what) : null;
  const bestAny = Math.max(0, ...reads.map(entry => entry.score));
  const clear = reads.filter(entry => entry.clear);
  const bestClear = Math.max(0, ...clear.map(entry => entry.score));
  const named = clear.filter(entry => entry.score === bestClear).map(entry => entry.item);
  const rest = (item: StoredReminder) => waiting.filter(other => other !== item);
  // The reminder she just said can be the one named: then it is done and nothing else is touched (a shared generic part with a waiting one does not matter).
  if (justSaid && said?.clear && (!clear.length ? said.score > bestAny : said.score > bestClear)) return { kind: 'already-said', said: justSaid, others: waiting };
  if (justSaid && said?.clear && clear.length && said.score === bestClear) return { kind: 'ambiguous', matches: named, others: waiting.filter(item => !named.includes(item)), said: justSaid, sure: true };
  if (named.length === 1) return { kind: 'cancel', item: named[0], why: 'named', others: rest(named[0]) };
  if (named.length > 1) {
    // Round 7 (DeepSeek c604): when one of the equally named reminders holds all that was said and the others hold only part of it ("取快递单号"
    // against 取快递), the longer name was spoken in full: that one. Equal holds still ask.
    const held = named.map(item => coverage(own, item.what)), most = Math.max(...held);
    const fullest = named.filter((_, index) => held[index] === most);
    if (fullest.length === 1) return { kind: 'cancel', item: fullest[0], why: 'named', others: rest(fullest[0]) };
  }
  if (named.length > 1) return { kind: 'ambiguous', matches: named, others: waiting.filter(item => !named.includes(item)), sure: true };
  // Something matches, but only weakly: ask, never guess.
  const weak = reads.filter(entry => entry.score > 0).map(entry => entry.item);
  if (weak.length || (said && said.score > 0)) return { kind: 'ambiguous', matches: weak, others: waiting.filter(item => !weak.includes(item)), ...(said && said.score > 0 && justSaid ? { said: justSaid } : {}), sure: false };
  if (pointsBySpan(message) && waiting.length) return { kind: 'held', why: 'unread', waiting, now };
  const current = beingSaidId ? waiting.find(item => item.id === beingSaidId) : undefined;
  if (current) return { kind: 'cancel', item: current, why: 'being-said', others: rest(current) };
  if (justSaid) return { kind: 'already-said', said: justSaid, others: waiting };
  const newest = [...waiting].reverse().sort((a, b) => b.createdAt - a.createdAt)[0]; // noted in one breath: the later one
  if (!newest) return { kind: 'none' };
  // Real words that match nothing: it is not "the newest one"; she asks which.
  if (own.length) return { kind: 'unmatched', waiting };
  // A time the app could not read ("两小时后那个", "8.00的"): nor is it "the newest one".
  if (mentionsTime(message)) return { kind: 'held', why: 'unread', waiting, now };
  // Round 6: a quoted cancel plus a bare one, with more than one waiting: nothing to go by, so keep them all and ask which.
  if (quotedCancel && waiting.length > 1) return { kind: 'ambiguous', matches: [], others: waiting, sure: false };
  return { kind: 'cancel', item: newest, why: 'newest', others: rest(newest) };
}

/** The line for her turn: what happened, and which ones are still waiting, so her reply names them (no fixed sentence for her to say). */
export function cancelHint(target: CancelTarget, words: (text: string) => string, now = Date.now()): string {
  const at = ('now' in target ? target.now : undefined) ?? now;
  const list = (items: readonly StoredReminder[]) => items.map(item => `「${words(item.what)}」`).join('');
  const rest = (items: readonly StoredReminder[]) => items.length ? `还在等着的提醒：${list(items)}，应用没有动它们。` : '现在没有别的等着的提醒了。';
  const timed = (items: readonly StoredReminder[]) => items.map(item => `${dueWords(item.dueAt, at)}「${words(item.what)}」`).join('、');
  const kept = (items: readonly StoredReminder[]) => items.length ? `还在等着的提醒：${timed(items)}，应用没有动它们。` : '现在没有别的等着的提醒了。';
  if (target.kind === 'none') return '（应用提示：用户说不用提醒了，不过现在没有等着的提醒。）';
  if (target.kind === 'unmatched') return '（应用提示：用户说不用提醒了，还说了别的话，但应用在等着的提醒里没找到对得上的，所以一条都没有取消。' + kept(target.waiting) + '）';
  if (target.kind === 'held') {
    const why = { except: '话里有「除了」这类把一些排除在外的说法，应用分不出要取消哪几条', asked: '话里像是在问取消了没有', keep: '话里又说了别取消', unread: '话里提到了时间，应用读不出指的是哪一条' }[target.why];
    return `（应用提示：应用把用户这句话读作取消提醒。${why}，所以一条都没有取消。等着的提醒：${timed(target.waiting)}。）`;
  }
  if (target.kind === 'time-miss') {
    const said = target.said ? [`${dueWords(target.said.dueAt ?? target.said.at, at)}「${words(target.said.what)}」（刚刚提醒过，已经结束）`] : [];
    const why = target.why === 'many' ? `话里说的时间对得上不止一条：${[...(target.matches.length ? [timed(target.matches)] : []), ...said].join('、')}。应用分不清是哪一条`
      : target.why === 'none' ? '等着的提醒里没有这个时间的' : '话里说了时间，还说了别的，应用在等着的提醒里没找到唯一对得上的';
    return `（应用提示：应用把用户这句话读作取消提醒。${why}，所以一条都没有取消。等着的提醒：${timed(target.waiting)}。）`;
  }
  if (target.kind === 'ambiguous') {
    const earlier = target.said ? '刚刚才提醒过的「' + words(target.said.what) + '」也算在内（它已经结束）。' : '';
    const who = target.matches.length ? '听起来像是' + timed(target.matches) + (target.sure ? '这几条里的一条' : '，但只有一小部分字对得上') : '话里没点明是哪一条';
    return '（应用提示：用户说不用提醒了，' + who + '，应用' + (target.sure ? '分不清' : '不敢确定') + '，所以一条都没有取消。' + earlier + kept(target.others) + '）';
  }
  if (target.kind === 'already-said') {
    return `（应用提示：用户说不用提醒了。「${words(target.said.what)}」那条刚刚才提醒过，已经结束，应用没有取消别的。${kept(target.others)}）`;
  }
  if (target.why === 'timed' || target.why === 'named-timed') {
    return `（应用提示：应用把用户这句话读作取消提醒，按话里说的时间，取消了${dueWords(target.item.dueAt, at)}的「${words(target.item.what)}」那条。${kept(target.others)}）`;
  }
  const which = target.why === 'named' ? '用户点名的' : target.why === 'being-said' ? '正在提醒的' : '最近记下的';
  // Only facts: what she says about it, and whether she asks, is hers.
  const unsure = target.why === 'newest' && target.others.length ? `用户没说是哪一条。另外还有 ${target.others.length} 条记着。` : '';
  return `（应用提示：用户说不用提醒了，应用已经取消了${which}「${words(target.item.what)}」那条提醒。${unsure}${rest(target.others)}）`;
}

/** "今天 08:00" / "明天 09:30" / "1月6日 18:00". */
export function dueWords(dueAt: number, now: number): string {
  const due = new Date(dueAt), tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day = due.toDateString() === new Date(now).toDateString() ? '今天' : due.toDateString() === tomorrow.toDateString() ? '明天' : `${due.getMonth() + 1}月${due.getDate()}日`;
  return `${day} ${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`;
}

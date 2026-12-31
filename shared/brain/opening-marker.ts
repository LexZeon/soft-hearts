// Which opening marker is the real one (docs/claude/2026-12-21-opening-marker-in-planning.md). Pure text, no clock, no model.
//
// Her reply is what follows `<sh-open>` (electron/brain/reply-opening.ts). On 2026-12-21 a reply planned first and named the marker inside
// that planning ("… <sh-open>.\n\nMemorial: optional; skip.<sh-open>嗨。"): the filter cut at the first one and the rest of the planning
// was shown. On 2026-11-21 it was the same with no second marker (".\n</thinking_mode>\n\n" and then her words). So:
//   * a marker the stream opens with (blanks, "<br>", finished tags, a whole thinking block may stand in front) is hers, whatever follows it
//     (stored replies begin with a stray "：" now and then): the reply streams from there, at once;
//   * with any other words in front of it she was planning, and planning may name the marker any number of times. Only the complete text
//     tells which one is real (replyStart).
// Two ways to be wrong, and both cost: planning shown, or her own first line dropped. A marker on a line of its own, behind a finished sentence
// or behind a label ("回复：") is therefore real whatever she says next; only a marker in the middle of a sentence is judged by its neighbours.
// Shared: the gate and the session record (electron/brain) and the beats' placer (shared/behaviors/speech-beats/place.ts) must agree.
import { codeBlockEnd, inQuotedSpan } from './marker-mention';

/** The one marker of every turn ('fixed' mode). */
export const FIXED_OPENING_MARKER = '<sh-open>';
const appMarker = (): string => `<sh-open-${Array.from({ length: 24 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}>`;
/**
 * The app opens the reply itself (look-continuation.ts, before its own "……"): this marker counts whatever stands in front of it. Its code is
 * new in every app run and the model never sees it, so she cannot write it, planning or not. Same shape as the others: every cleaner knows it.
 */
export const APP_OPENING_MARKER = appMarker();
/** The app's too: her reply goes on here in a new stream (after a closer look). What stands in front stays; what follows may begin with planning again. */
export const APP_CONTINUES_MARKER = appMarker();
/**
 * The app's too: the message before this was stopped with nothing of hers out (claude-refused-leg.ts, the retry in claude-session.ts). What
 * stands in front is gone, the tail she may have named there with it; what follows is judged like any reply (it may be a scrap, or a plan).
 */
export const APP_AGAIN_MARKER = appMarker();
/** `text` from the last time the reply started over (all of it when it never did). */
export function sinceAgain(text: string): string {
  const at = text.lastIndexOf(APP_AGAIN_MARKER);
  return at < 0 ? text : text.slice(at + APP_AGAIN_MARKER.length);
}

export const CJK = /[㐀-鿿぀-ヿ가-힯]/u;
/**
 * Nothing of hers, one piece at a time: blanks, a finished tag pair with at most a short word in it ("<mode>off</mode>"), "<br>" or a lone
 * closing tag. Each piece is taken once and never given back (a pair first: it holds whatever "<br>" and a closing tag would). As one
 * repeated group over the whole lead, a few tag pairs with blanks in them took seconds and more froze the app (audit c650-1).
 */
const NOTHING = /\s+|<([A-Za-z_][\w:-]*)>\s*(?:[\w.:-]{1,24}\s*)?<\/\1>|<br\s*\/?>|<\/[A-Za-z_][\w:-]*>/iuy;
/** True when what stands in front of a marker holds no words: the marker opens the stream. */
export function opensStream(lead: string): boolean {
  NOTHING.lastIndex = 0;
  while (NOTHING.lastIndex < lead.length) if (!NOTHING.test(lead)) return false;
  return true;
}
/** The end of a thinking block: what stands behind it is not the planning any more. */
const THINKING_CLOSED = /<\/(?:think|reason|reflect|analy|scratch|plan|draft|internal)[\w:-]*>/giu;
/** Where the last thinking block in `text` ends (0: none). */
export const pastThinking = (text: string): number => { const last = [...text.matchAll(THINKING_CLOSED)].at(-1); return last ? last.index + last[0].length : 0; };
/** Her reply streams from a marker behind `lead`: nothing in front of it, or a thinking block that is over. */
export const streamsAfter = (lead: string): boolean => opensStream(lead) || (pastThinking(lead) > 0 && opensStream(lead.slice(pastThinking(lead))));

/** One punctuation mark and then the line is over ("… after <sh-open>.\n"): the marker was named. */
const LONE_MARK = /^[，、；：。,:;.][”’」』）)"'`*]*[ \t]*(?:\n|$)/u;
/** The end of its emphasis, and then the line is over ("**<sh-open>**\n"). */
const LONE_EMPHASIS = /^[*_`]+[ \t]*(?:\n|$)/u;
/** Punctuation a reply cannot begin with. */
const CANNOT_BEGIN = /^(?:[，、；”’」』》）)\]】〕]|。(?!。)|\.(?!\.)|,|;(?!['-]?[()DPp3oO])|→|->|=>|\+)/u;
/** The same character, but the next one can still make it an ordinary start ("...", "。。。", ";)"). */
const UNDECIDED = /^(?:[，、；：。,:;.]\s*|[:;]['-]?)$/u;
const PAIRS: Readonly<Record<string, string>> = { '`': '`', '"': '"', "'": "'", '*': '*', '“': '”', '‘': '’', '「': '」', '『': '』', '《': '》', '（': '）', '(': ')', '[': ']', '【': '】' };
/** Goes on about the marker itself, in words no reply begins with. */
const ABOUT_IT = /^(?:(?:[，、,]\s*)?(?:之后|以后|后面|后|前面|之前)(?:再|才|就)?(?:写|正文|接正文|放正文)|(?:这个)?(?:开头)?标记|の(?:後|あと|次)(?:に|で|から)|[을를]?\s*(?:뒤|다음)에|(?:used|written|placed|included|marker|tag)(?![A-Za-z])|(?:goes|comes)\s+(?:first|before|after|here|in front)|first(?=[.,;\n])|then (?:the |my |a )?(?:reply|tail|state|text))/u;
/** Goes on about it, if it is already the object of the sentence ("以<sh-open>开头", "after <sh-open> and keep it short"). */
const GOES_ON = /^(?:之后|以后|后面|后|前面|之前|标记|这个|里|中|开头|开始|打头|起头|起笔|领头|就行|就好|就可以|即可|再|然后|接着|写|来写|作为|一次|两次|[:：]|(?:then|and|or|but|first|before|after|marker|tag|is|goes|comes|followed|with|without|to|on|at|only|once|as|for|in|the|reply|text|which|that|it|should|must|directly|right|immediately|itself|alone|exactly|every|each|again|not|nothing|where|because|here)(?![A-Za-z]))/u;
/** In front of a marker: it can only be the object ("写在", "after"). */
const OBJECT_OF = /(?:[在以用从由到“「『‘]|(?<![A-Za-z])(?:after|with|behind|before|by|from|of|than|the|a|an|this|one|single|opening|via|e\.g\.|i\.e\.)|(?:标记|记号|开头|格式|前面|后面)\S{0,3}[是为有]|->|→|=)$/iu;
/** In front of a marker: she names it, or says that she writes it now. */
const VERB_OF = /(?:[写先再把将加放]|写上|写下|写出|然后|接着|加上|输出|(?<![A-Za-z])(?:write|put|use|begin|start|open|output|emit|add|include|place|then|and|or|first|is|reply|to|format|marker|tag|keep))$/iu;
/** A label that names a format, not her reply ("Format:", "标记："). */
const FORMAT_LABEL = /(?:format|structure|order|marker|tag|opening|sequence|with|after|格式|顺序|结构|标记|记号|开头|形式)(?:是|为|\s+is)?\s*[:：]$/iu;
/** What may stand right in front of a real marker on its line: the end of a sentence, or a tag. */
const SENTENCE_END = /(?:[。！？!?….~～][”’」』》）)"'*`\]】]*|>)$/u;
/** A full stop that ends no sentence: an abbreviation. */
const NO_SENTENCE_END = /(?:^|[^A-Za-z])(?:e\.g|i\.e|etc|vs)\.$/iu;
const LIST_ITEM = /^\s*(?:\d{1,2}[.)、．]|[-*•])$/u;
const LIST_LINE = /^\s*(?:\d{1,2}[.)、．]|[-*•]\s)/u;
/** A line of notes about the reply, not one of hers: the protocol's own fields. */
export const NOTE_FIELD = /^\s*[-*•(（]?\s*["“]?(?:memorial|state|tail|format|context|delta|confidence|gesture|quote|purpose|invite|尾注|纪念(?:邀请|提议)|私有提议|状态标记|开头标记)["”]?\s*[:：=]/iu;
const PRIVATE_MARK = /<\/?sh-(?:state|memorial|setting|file)-[a-f0-9]{0,32}>?/giu;
const ANY_MARK = /<\/?sh-open(?:-[a-f0-9]{1,32})?>/giu;

/**
 *   opens     at the start of a line, behind a finished sentence or behind a label: real, whatever follows;
 *   inside    in the middle of a line with nothing that names it: planning without a full stop, then her words;
 *   doubtful  the object of a sentence ("写在<sh-open>"), with nothing behind it that says so: real only when nothing else follows its line;
 *   named     only talked about; `bracket`: inside a bracketed note;
 *   empty     nothing behind it.
 */
export type MarkerPlace = 'opens' | 'inside' | 'doubtful' | 'named' | 'empty';
/** The line in front of a marker, without markers written right in front of it (the same one twice). */
const lineBefore = (before: string): string => before.slice(before.lastIndexOf('\n') + 1).replace(/(?:<\/?sh-open(?:-[a-f0-9]{1,32})?>\s*)+$/iu, '').trimEnd();
const count = (text: string, char: string): number => text.split(char).length - 1;
/** The bracket that is open in front of the marker and closes behind it on the same line; -1: none. */
function openBracket(line: string, after: string): number {
  const at = Math.max(line.lastIndexOf('('), line.lastIndexOf('（'), line.lastIndexOf('['), line.lastIndexOf('【'));
  if (at < 0 || /[)）\]】]/u.test(line.slice(at))) return -1;
  const next = /[()（）[\]【】\n]/u.exec(after)?.[0];
  return next && /[)）\]】]/u.test(next) ? at : -1;
}
/** In quotes or backticks that touch it on both sides (a pair, not the end of one and the start of the next: `"warm"<sh-open>"Hi"`). */
function quoted(before: string, after: string): boolean {
  const open = before.slice(-1), close = PAIRS[open];
  if (close === undefined || close !== after[0]) return false;
  const line = before.slice(before.lastIndexOf('\n') + 1);
  if (close !== open) return true;
  // Backticks come in runs too: ``x`` is one opening and one closing, when both runs are as long ("``<sh-open>```js" is no pair).
  const run = open === '`' && /`+$/u.exec(line)![0].length === /^`+/u.exec(after)![0].length;
  return count(line, open) % 2 === 1 || (run && line.match(/`+/gu)!.length % 2 === 1);
}
/** How one marker stands, from the text in front of it and the text behind it (up to the next marker). */
export function markerPlace(before: string, after: string): MarkerPlace {
  const body = after.trimStart(), line = lineBefore(before);
  if (!body) return 'empty';
  if (LONE_MARK.test(body) || quoted(before, after) || (/[*_`]$/u.test(before) && LONE_EMPHASIS.test(after))) return 'named';
  if (!line || /^(?:\s*<[^<>\n]*>)+$/u.test(line)) return ABOUT_IT.test(body) ? 'named' : 'opens';
  if (openBracket(line, after) >= 0) return 'named';
  if (LIST_ITEM.test(line)) return /^[ \t]*\n/u.test(after) ? 'named' : 'doubtful';
  if (CANNOT_BEGIN.test(body) || ABOUT_IT.test(body)) return 'named';
  const format = FORMAT_LABEL.test(line);
  if (!format && (/[:：]$/u.test(line) || (SENTENCE_END.test(line) && !NO_SENTENCE_END.test(line)))) return 'opens';
  const object = format || OBJECT_OF.test(line) || (/["'`]$/u.test(line) && count(line, line.slice(-1)) % 2 === 1);
  if ((object || VERB_OF.test(line)) && GOES_ON.test(body)) return 'named';
  // English planning, and what follows is not English: her words, whatever the last word in front was.
  return object && (CJK.test(line) || !CJK.test(body[0])) ? 'doubtful' : 'inside';
}
/** A mark, or the end of its emphasis, whose line may still be over with it (LONE_MARK, LONE_EMPHASIS). */
const LONE_SO_FAR = /^(?:[，、；：。,:;.][”’」』）)"'`*]*|[*_`]+)[ \t]*$/u;
/** Words that may still turn into the ones that go on about a marker (ABOUT_IT, GOES_ON): none of those is longer. */
const WORDS_SO_FAR = /^(?:[^\n]{0,9}|[A-Za-z][A-Za-z \t]{0,19})$/u;
/**
 * What follows a marker so far (blanks skipped) cannot tell yet how it stands: more text could still change markerPlace(`before`, …). An open bracket
 * in front of it is told by the end of its line, everything else by the next few characters. Asking earlier takes a named marker for a real
 * one, and only when the stream is cut there. One that opens a line is real at its first word (a reply may begin with "标记好了"), unless `strict`.
 */
export const markerUndecided = (after: string, before: string, strict = false): boolean => {
  const body = after.trimStart(), line = lineBefore(before), open = Math.max(...['(', '（', '[', '【'].map(char => line.lastIndexOf(char)));
  if (!body || UNDECIDED.test(body)) return true;
  if (!line && !strict) return false;
  if (open >= 0 && !/[)）\]】]/u.test(line.slice(open)) && !/[()（）[\]【】\n]/u.test(after)) return true;
  return LONE_SO_FAR.test(body) || WORDS_SO_FAR.test(body);
};

export interface OpeningMark { at: number; end: number; place: MarkerPlace; /** On a line of its own, nothing in front. */ own: boolean; /** Named inside a bracketed note. */ bracket: boolean }
/** Every marker in `text`: exactly `marker`, or one of any code when it is null. */
export function openingMarks(text: string, marker: string | null = FIXED_OPENING_MARKER): OpeningMark[] {
  if (!text.includes('<sh-open')) return [];
  const found: Array<{ at: number; end: number }> = [];
  if (marker === null) for (const match of text.matchAll(ANY_MARK)) { if (match[0][1] !== '/') found.push({ at: match.index, end: match.index + match[0].length }); }
  else for (let at = text.indexOf(marker); at >= 0; at = text.indexOf(marker, at + marker.length)) found.push({ at, end: at + marker.length });
  return found.map((mark, index) => {
    const before = text.slice(0, mark.at), line = lineBefore(before);
    return { ...mark, place: markerPlace(before, text.slice(mark.end, found[index + 1]?.at ?? text.length)), own: !line, bracket: openBracket(line, text.slice(mark.end).replace(ANY_MARK, '')) >= 0 };
  });
}

/**
 * Told by the lines behind it, so only asked of a complete text: the marker stands in a finished code block, or inside a quote on a line of
 * her planning, and words that are no note follow. With nothing following, or anything left open, it counts as before (never eat her reply).
 */
function mentioned(text: string, mark: OpeningMark): boolean {
  const block = codeBlockEnd(text, mark.at);
  const behind = block ?? (mark.place !== 'opens' && inQuotedSpan(text, mark.at, mark.end) ? text.indexOf('\n', mark.end) : -1);
  if (behind < 0) return false;
  const rest = text.slice(behind).replace(ANY_MARK, '').split('\n');
  // An English note behind her Chinese words is no reply: without this her fenced line would give way to it.
  return rest.some(line => !noteLine(line, text.slice(mark.end, behind)));
}

/** Where her words end when a note at `at` names a marker behind them: the line the note is on, or the note itself when it shares her line. -1: nothing of hers in front. */
function endBefore(text: string, from: number, at: number): number {
  const line = text.lastIndexOf('\n', at - 1) + 1;
  if (line > from && text.slice(from, line).trim()) return line;
  const same = text.slice(from, at), bracket = Math.max(same.lastIndexOf('('), same.lastIndexOf('（'), same.lastIndexOf('['), same.lastIndexOf('【'));
  const open = bracket >= 0 && !/[)）\]】]/u.test(same.slice(bracket)) ? bracket : -1;
  const sentence = [...same.matchAll(/[。！？!?….~～]+[”’」』》）)"'*`]*/gu)].at(-1);
  const end = Math.max(open, sentence ? sentence.index + sentence[0].length : -1);
  return end > 0 && same.slice(0, end).trim() ? from + end : -1;
}
/** A line that is a note about the reply: a field of the protocol, or, when her reply is not in English, a line of English only. */
const noteLine = (line: string, reply: string): boolean => !line.trim() || NOTE_FIELD.test(line) || (CJK.test(reply) && !CJK.test(line) && /[A-Za-z]{2}/u.test(line));

export interface ReplyStart { at: number; from: number; to: number; planned: boolean }
/**
 * Where her reply is in a complete text (nothing of the private tail in it): from behind the real marker (`from`; `at` is where the marker
 * begins) to `to`, the end or a closing note that names a marker again ("(<sh-open> used once)"). `planned` when words stood in front of it.
 * Null when no marker is real (none, only named ones, or nothing behind them): the last one that opens is, unless planning goes on behind
 * it (a marker is named again and more words follow). `asked`: the user's own message is about the marker, so her reply may name it.
 */
export function replyStart(text: string, options: { marker?: string | null; asked?: boolean } = {}): ReplyStart | null {
  const app = text.lastIndexOf(APP_OPENING_MARKER), to = text.length;
  if (app >= 0) return { at: app, from: app + APP_OPENING_MARKER.length, to, planned: !opensStream(text.slice(0, app)) };
  const marks = openingMarks(text, options.marker === undefined ? FIXED_OPENING_MARKER : options.marker);
  // One she only showed (in code, in a quote) is nothing when she has a real one, her reply keeps it; alone, it is a named one.
  const all = marks.filter(mark => mark.place !== 'empty'), shown = new Set(all.filter(mark => mentioned(text, mark)));
  const others = all.filter(mark => !shown.has(mark));
  const words = others.some(mark => mark.place !== 'named') ? others : all.map(mark => shown.has(mark) ? { ...mark, place: 'named' as const } : mark);
  if (!words.length) return null;
  // The stream opened with it (a second marker right behind it is the same one written twice).
  const first = marks.find(mark => streamsAfter(text.slice(0, mark.at)));
  if (first && !text.slice(first.end, words.find(mark => mark.at > first.at && first.place === 'empty')?.at ?? first.end).replace(ANY_MARK, '').trim() && words.at(-1)!.at >= first.at)
    return { at: first.at, from: first.end, to, planned: !opensStream(text.slice(0, first.at)) };
  const usable = words.filter(mark => mark.place === 'opens' || mark.place === 'inside');
  if (options.asked) {
    const real = usable.filter(mark => mark.own).at(-1) ?? usable.find(mark => mark.place === 'opens') ?? usable.at(-1);
    return real ? { at: real.at, from: real.end, to, planned: true } : null;
  }
  const last = words.at(-1)!;
  let real = usable.at(-1);
  if (!real) { if (last.place !== 'doubtful' || text.slice(last.end).trim().includes('\n')) return null; real = last; }
  const named = words.filter(mark => mark.at > real.at), notes = [...text.slice(real.end).matchAll(PRIVATE_MARK)].map(match => real.end + match.index);
  if (named.length && real.place !== 'opens') return null;
  let end = to;
  if (named.length) {
    const line = text.indexOf('\n', last.end), more = line < 0 ? '' : text.slice(line), reply = text.slice(real.end, named[0].at);
    if (!last.bracket && more.split('\n').some(value => !noteLine(value, reply))) return null;
  }
  const note = Math.min(...named.map(mark => mark.at), ...notes);
  if (note < Infinity) {
    end = endBefore(text, real.end, note);
    if (end < 0) return null;
    // Other notes on the lines above it go with it ("Memorial: skip.").
    const lines = text.slice(real.end, end).split('\n'), reply = lines.find(value => value.trim()) ?? '';
    while (lines.length > 1 && noteLine(lines.at(-1)!, reply)) lines.pop();
    end = real.end + lines.join('\n').length;
  }
  // A thinking block that ends behind it: the marker stood in the planning after all, her words come after the block.
  const past = real.end + pastThinking(text.slice(real.end, end));
  return { at: real.at, from: past > real.end && text.slice(past, end).trim() ? past : real.end, to: end, planned: true };
}

/**
 * She only named the marker in her planning and wrote no real one: the text behind the last mention that can still be her reply ('' when there
 * is none). A thinking block that ends there settles it; otherwise the sentence that named the marker is planning, and so is its line when more
 * follows it (kept when the line turns from English to her language there).
 */
export function afterNamedMarker(text: string, marker: string | null = FIXED_OPENING_MARKER): string {
  const marks = openingMarks(text, marker).filter(mark => mark.place !== 'empty');
  if (!marks.length) return text;
  const last = marks.filter(mark => !mark.bracket).at(-1) ?? marks.at(-1)!, closing = marks.find(mark => mark.bracket && mark.at > last.at);
  // Named inside a finished code block: her words are behind the whole block, its first line there too.
  const block = codeBlockEnd(text, last.at);
  if (block !== null && text.slice(block).trim()) return text.slice(block).trim();
  const lineAt = text.lastIndexOf('\n', last.at - 1) + 1;
  const behind = text.slice(last.end, closing ? Math.max(last.end, text.lastIndexOf('\n', closing.at) + 1) : text.length);
  const past = pastThinking(behind);
  if (past) return behind.slice(past).trim();
  const line = behind.indexOf('\n'), same = line < 0 ? behind : behind.slice(0, line);
  const more = line < 0 ? [] : behind.slice(line + 1).split('\n');
  // The marker was an item of a list: the items behind it are planning too.
  if (LIST_ITEM.test(lineBefore(text.slice(0, last.at)))) while (more.length && (!more[0].trim() || LIST_LINE.test(more[0]))) more.shift();
  const next = more.join('\n').trim(), sentence = /^[^。！？!?….~～]*[。！？!?….~～]+[”’」』》）)"'*`\]】]*/u.exec(same);
  const rest = sentence ? same.slice(sentence[0].length).trim() : '';
  const kept = rest && (!next || (!CJK.test(text.slice(lineAt, last.at)) && CJK.test(rest))) ? rest : '';
  const words = [kept, next].filter(Boolean).join('\n');
  // Only a closing note names it, and nothing follows: her reply stands in front of the note.
  return words || (last.bracket ? text.slice(0, lineAt).trim() : '');
}

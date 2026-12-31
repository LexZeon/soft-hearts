// The start of a reply that opened with its marker (docs/claude/2026-12-21-opening-marker-in-planning.md, second round). Such a reply streams at
// once; only a start no reply has is held: a lone "." with English behind it, a thinking tag, one of the protocol's own fields ("Memorial:").
// In a Chinese chat, English with such a field behind it may also be planning (c616, docs/claude/2026-12-22-talking-c616.md): it is held,
// but nothing of it is ever dropped unless her own marker comes again and opens the reply behind it ('maybe', planEndsAt).
// Pure text. The answer for a text is the answer for every longer one, once it is not 'wait', so it never depends on how the stream was cut.
import { CJK, NOTE_FIELD, type OpeningMark, markerUndecided, openingMarks } from '../../shared/brain/opening-marker';

/**
 * no: an ordinary start, it goes on at once; wait: the next characters tell; plan: planning, held until a marker or the end of her words.
 * maybe: held, and hers unless a marker that opens her reply comes behind it: with none it all goes on as it is.
 */
export type HeadVerdict = 'no' | 'wait' | 'maybe' | 'plan';
const THINKING_TAG = /^<\/?(?:think|reason|reflect|analy|scratch|plan|draft|internal)[\w:-]*/iu;
const THINKING_TAGS = ['think', 'reason', 'reflect', 'analy', 'scratch', 'plan', 'draft', 'internal'].flatMap(name => ['<' + name, '</' + name]);
/** The fields seen at the start of a leaked plan; the head filter (reply-draft-guard.ts) already holds the others (Draft, Delta, Footer, Tail). */
const FIELDS = ['Memorial', 'State'];
const SENTENCE = /[.!?。！？\n]/u;
/** A Chinese chat that begins in English is looked at until its own language, or this many characters, came: as long as the draft filter behind holds such a start anyway. */
const ENGLISH_LEAD_MAX = 240;
const HER_LANGUAGE = /[\u3000-\u303f\uff00-\uffef㐀-鿿぀-ヿ가-힯]/u;
/** Such English with a field in it is held for her marker this far at most (the plans seen in front of a marker were under 300 characters), then it goes on. */
const FIELD_HOLD_MAX = 480;
/** A new line or sentence inside that English which begins with one of the protocol's field names. A lesson, a quote or code has such lines too. */
const FIELD_IN_LEAD = new RegExp('(?:\\n|[.!?]["\')\\]]*[ \\t]+)(?:' + NOTE_FIELD.source.slice(1) + ')', 'iu');

export function headVerdict(text: string, options: { chinese?: boolean; /** Behind the app's own words (a closer look): an English sentence in a Chinese chat is planning too. */ goesOn?: boolean; /** Nothing more of this text comes. */ over?: boolean } = {}): HeadVerdict {
  const body = text.trimStart();
  if (!body) return 'no';
  if (THINKING_TAG.test(body)) return 'plan';
  if (THINKING_TAGS.some(tag => tag.startsWith(body.toLowerCase()))) return 'wait';
  const field = FIELDS.find(name => body.startsWith(name) || name.startsWith(body));
  if (field) return /^[A-Za-z]+[ \t]*$/u.test(body) && body.trimEnd().length <= field.length ? 'wait' : NOTE_FIELD.test(body) ? 'plan' : otherStart(body, options);
  // A stray ":" is not held: stored replies do begin with one.
  const stray = /^[.,](\s*)/u.exec(body);
  if (stray) {
    const rest = body.slice(stray[0].length);
    if (!rest) return 'wait';
    if (!stray[1]) return 'no';
    const behind = headVerdict(rest, { ...options, goesOn: true });
    return behind;
  }
  return otherStart(body, options);
}

/** So much of the line behind a marker is looked at for her own language. */
const REPLY_LANGUAGE_MAX = 40;
/** A code block that is open at the end of `text`. */
const inCode = (text: string): boolean => (text.match(/^[ \t]*```/gmu)?.length ?? 0) % 2 === 1;
/**
 * Such an English start ('maybe') with the marker written again behind it: the marker that ends the planning, 'wait' while the next characters are
 * needed, null when all of it is hers. A plan is English and the reply behind it is in her own language, so that is what it takes: nothing in her language
 * in front of the marker (she was talking to the user already, and mentions it: "开头那个 <sh-open> 你看不到"; a field's value counts too, "State: 状态" is a lesson), and her language right behind it.
 * A marker in code, in brackets, in the middle of a sentence that ends with it, or in an answer about the marker itself (`asked`) is a mention.
 * `over`: nothing more of this text comes.
 */
export function planEndsAt(text: string, marker: string, options: { over: boolean; asked?: boolean }): OpeningMark | 'wait' | null {
  if (options.asked) return null;
  const hers = CJK.exec(text)?.index ?? Infinity;
  for (const mark of openingMarks(text, marker)) {
    if (hers < mark.at) return null;
    const before = text.slice(0, mark.at), after = text.slice(mark.end), body = after.trimStart();
    if (!options.over && markerUndecided(after, before, true)) return 'wait';
    if (mark.bracket || inCode(before) || !(mark.place === 'opens' || (mark.place === 'inside' && !/^[ \t]*\n/u.test(after)))) continue;
    const line = body.slice(0, REPLY_LANGUAGE_MAX).split('\n', 1)[0];
    if (HER_LANGUAGE.test(line)) return mark;
    if (!options.over && line.length === body.length && line.length < REPLY_LANGUAGE_MAX) return 'wait';
    if (line && !/[A-Za-z`]/u.test(line)) return mark; // "……", a smile
  }
  return hers < Infinity || options.over ? null : 'wait';
}

/** Every other start: the closer look's English sentence, then a field further into the English. */
function otherStart(body: string, options: { chinese?: boolean; goesOn?: boolean; over?: boolean }): HeadVerdict {
  const first = options.goesOn ? english(body, options) : 'no';
  if (first !== 'no' || !options.chinese || !/^[A-Za-z]/u.test(body)) return first;
  const hers = HER_LANGUAGE.exec(body)?.index ?? -1, lead = body.slice(0, hers < 0 ? ENGLISH_LEAD_MAX : Math.min(hers + 1, ENGLISH_LEAD_MAX));
  if (FIELD_IN_LEAD.test(lead)) return body.length < FIELD_HOLD_MAX ? 'maybe' : 'no';
  return hers >= 0 || body.length >= ENGLISH_LEAD_MAX || options.over ? 'no' : 'maybe';
}

/** A Chinese chat: a first sentence of several English words and nothing else. */
function english(body: string, options: { chinese?: boolean }): HeadVerdict {
  if (!options.chinese || !/^[A-Za-z]/u.test(body)) return 'no';
  const end = SENTENCE.exec(body), first = end ? body.slice(0, end.index) : body;
  if (CJK.test(first)) return 'no';
  if (!end) return 'wait';
  return /[A-Za-z]{2,}(?:[^A-Za-z]+[A-Za-z]{2,}){2}/u.test(first) || NOTE_FIELD.test(first) ? 'plan' : 'no';
}

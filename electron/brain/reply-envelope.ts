// The last gate before anything of a reply is shown, spoken or archived (docs/claude/2026-12-22-envelope-words.md): a line that is only
// something Claude Code itself put around the user's words is not hers. Four in some 3,000 replies were such a line: today's date, a form
// of address with the user's e-mail address, a one-line copyright notice with the user's name.
//
// Judged by the VALUE a line carries and by what is left of it without that value, never by a list of phrases:
//   - the values are this computer's own (./envelope-values.ts): today's date, the login's address, the chat's working folder, the
//     system's version, the platform behind a label, the id of a Claude model; or a legal notice (a mark and a year);
//   - what is left must be at most a label. A sentence (Chinese beyond a short form of address, "I", "you", "it", more words) is hers.
// What the user wrote or asked about this turn stays, and so does everything between ``` fences. A bare date line with something of hers
// behind it stays too (a letter's date); as the last or only line it is the date Claude Code gave her.
//
// Streaming: the verdict falls on the whole line. Before its end a line goes out only for a reason that no later character can undo
// (`hersFor`: the same tests the verdict makes, on the part of the line that can no longer become a value), so the outcome is the same
// however the stream is cut. Only a form of address of up to four Chinese characters, or her own name, goes out ahead of the verdict.
import { hostEnvelopeValues, type EnvelopeValues } from './envelope-values';

export interface EnvelopeOptions {
  /** The user writes Chinese and did not ask for English: "Today is <today>." in English is not hers. */
  chinese?: boolean;
  userText?: string;
  /** Her own name(s): a line's first word when it is one goes out at once. */
  speakers?: readonly string[];
  /** Test seams; the app uses the clock and this computer. */
  now?: () => number;
  values?: EnvelopeValues;
}

const H = '\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af';
const HAN = new RegExp(`[${H}]`, 'u'), HAN_ALL = new RegExp(`[${H}]`, 'gu'), HAN_LEAD = new RegExp(`^[${H}]+[，、：]?`, 'u');
/** A letter of another script (Cyrillic, Greek, Thai…): none of Claude Code's lines has one, a name in front of the address may. */
const FAR = `(?![${H}\\p{Script=Latin}])\\p{L}`, FAR_ANY = new RegExp(FAR, 'u'), FAR_LEAD = new RegExp(`^(?:${FAR}\\p{M}*)+`, 'u');
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATES = new RegExp(`\\b\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}\\b|\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b|\\b\\d{1,2}\\s+${MONTH}\\.?,?\\s+\\d{4}\\b`, 'giu');
/** The end of an open line that can still become a written date. */
const DATE_BEGUN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${MONTH}\\.?\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?|\\d{1,2}\\s+(?:${MONTH}\\.?,?\\s+)?)\\S*$`, 'iu');
const MODEL = /\bclaude-(?:[a-z]+-)?\d[\w.-]*/giu;
const YEAR = /\b(?:19|20)\d\d\b/u;
const LEGAL = /©|\(c\)|\bcopyright\b/giu;
/** Any address: only while the login's own is not known. */
const ANY_ADDRESS = /(?<![\w.%+-])[\w.%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w-]|\.\w)/gu;
/** Words only a sentence of hers has: what she says is said by someone, to someone. Whole words between blanks ("me@…" is an address, "Sam I. Lee" a name). */
const SPOKEN = /(?<![^\s"'“‘(（[*_—–])(?:(?:I|[Yy]ou|[Ww]e|[Ii]t|[Tt]hat|[Ll]et|[Dd]on|[Cc]an)['’][a-z]|(?:I(?!\.)|[Mm](?:e|y|ine)|[Yy]ou(?:rs?)?|[Ww]e|us|[Oo]ur|[Ii]ts?)(?=[\s,!?;:)…—"”*]|\.\s))/u;
const SAID = /[!?！？。…～]|(?:~|\.\.)(?=\s)/u;
const WORDS = /(?<![\p{L}\p{N}'’_-])\p{L}[\p{L}\p{M}\p{N}'’_-]*/gu;
/** Never counted: a weekday beside a date, and the mark of a notice. */
const NO_WORD = /^(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?$|^copyright$|^c$/iu;
/** A label may be longer when it shows itself as one within the usual length. */
const LABELLED = /[:：]|(?:\b|current)date\b/iu;
/** The names Claude Code gives the parts of its context, as a line of their own ("# userEmail"). */
const PART_NAME = /^[#*_`\s]*(?:userEmail|currentDate|gitStatus|claudeMd)[*_`:：\s]*$/u;
/** What the user may have asked for: then the value is an answer. */
const ASKED: Readonly<Record<string, RegExp>> = {
  date: /几号|日期|几月|星期|周几|礼拜|哪天|哪一天|什么时候|何时|\bdate\b|what day|which day|\bwhen\b/iu,
  address: /邮箱|邮件|\be-?mail\b/iu,
  machine: /系统|电脑|目录|路径|文件夹|模型|版本|\b(?:windows|mac|linux|os|system|folder|path|model|version|claude)\b/iu,
  legal: /版权|许可|协议|\b(?:copyright|licen[cs]e)\b/iu,
};
const LINE_MAX = 240, LABEL_WORDS = 5, LONG_LABEL_WORDS = 9, NOTICE_WORDS = 12, LEAD_HAN = 4;
/** A line that begins like this speaks about the user, not to them: a label however it goes on ("用户的登录邮箱地址是 …"), and nothing of it goes out early. */
const ABOUT_USER = '用户', ABOUT_USER_HAN = 10;
/** It begins like that, or may still (its first character alone). */
const aboutUser = (body: string): boolean => !!body && ABOUT_USER.startsWith(body.slice(0, ABOUT_USER.length));
const DAY = 86_400_000;
/** Marks no line of Claude Code's begins with (its own begin with a letter, a digit, a bracket, a quote or a list mark), and those with them. */
const LEAD_MARK = /^[^\p{L}\p{N}\s\u0000()<>[\]"'`#*•·_@©\\/-]*/u, LEAD_BRACKET = /^[^\p{L}\p{N}\u0000@©\\/]*/u;
/** Stands where a value was. */
const CUT = '\u0000';

/** A date as written, as a day number; null when it is no date. */
function dayOf(text: string): number | null {
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/u.exec(text);
  const time = iso ? Date.UTC(+iso[1], +iso[2] - 1, +iso[3]) : Date.parse(text.replace(/(\d)(?:st|nd|rd|th)\b/iu, '$1').replace(/\./gu, '') + ' UTC');
  return Number.isFinite(time) ? Math.round(time / DAY) : null;
}
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const slashes = (text: string): string => text.replace(/[\\/]+/gu, '/').toLowerCase();

/** 'line': not hers. 'alone': a bare date, not hers when nothing of hers follows. null: hers. */
export type EnvelopeVerdict = 'line' | 'alone' | null;

/** One turn's judge: this computer's values, the clock and the user's message. */
class LineJudge {
  private readonly user: string;
  private readonly today: number;
  private readonly shapes: ReadonlyArray<readonly [kind: string, shape: RegExp]>;
  /** Values with blanks in them, whose beginning an open line may end with. */
  private readonly long: readonly string[];
  private readonly userName: string;
  private readonly names: readonly string[];

  constructor(private readonly options: EnvelopeOptions) {
    const values = options.values ?? hostEnvelopeValues(), now = new Date(options.now?.() ?? Date.now());
    this.user = options.userText ?? '';
    this.userName = values.userName.toLowerCase();
    this.names = [...(options.speakers ?? [])].filter(name => name.length > 1).sort((a, b) => b.length - a.length);
    this.today = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY);
    const folder = slashes(values.folder), names = values.systemNames.filter(Boolean);
    this.long = [folder, `/private${folder}`, ...names.map(name => `${name} ${values.systemVersion}`.toLowerCase())];
    this.shapes = [
      ['machine', new RegExp(`(?:/private)?${escaped(folder).replace(/\//gu, '[\\\\/]+')}(?![\\w-])[^\\s"'<>]*`, 'giu')],
      ...(values.address === null ? [] : [['address', values.address === undefined ? ANY_ADDRESS
        : new RegExp(`(?<![\\w.%+-])${escaped(values.address)}(?![\\w-]|\\.\\w)`, 'giu')] as const]),
      ['machine', new RegExp(`(?:(?:${names.map(escaped).join('|')})\\s+)?(?<![\\w.])${escaped(values.systemVersion)}(?!\\w|\\.\\d)`, 'giu')],
      ['machine', new RegExp(`(?<=[:：][ \\t]*)${escaped(values.platform)}(?!\\w)`, 'gu')],
      ['machine', MODEL],
    ];
  }

  /** The text with each value replaced by CUT (a legal mark too: whether it is a notice depends on a year), and what they are. */
  private without(text: string): { rest: string; kinds: Set<string> } {
    const kinds = new Set<string>();
    let rest = text;
    const take = (kind: string, shape: RegExp, is: (value: string) => boolean = () => true): void => {
      if (ASKED[kind].test(this.user)) return;
      rest = rest.replace(shape, value => { if (this.user.includes(value) || !is(value)) return value; kinds.add(kind); return CUT; });
    };
    for (const [kind, shape] of this.shapes) take(kind, shape);
    // Yesterday too: Claude Code's own date is of the day its process started. Never a day to come.
    take('date', DATES, value => { const day = dayOf(value); return day === this.today || day === this.today - 1; });
    take('legal', LEGAL);
    if (!YEAR.test(rest)) kinds.delete('legal');
    return { rest, kinds };
  }
  private words(text: string): number {
    return (text.match(WORDS) ?? []).filter(word => !NO_WORD.test(word) && word.toLowerCase() !== this.userName).length;
  }
  /** How far a line goes out ahead of its verdict: a Chinese mark, a short run of Chinese with its comma, one word of
   *  another script, or her own name once it is complete. */
  lead(line: string): number {
    const mark = LEAD_MARK.exec(line)![0].length, from = LEAD_BRACKET.exec(line)![0].length, body = line.slice(from);
    if (aboutUser(body)) return mark;
    const han = (HAN_LEAD.exec(body) ?? FAR_LEAD.exec(body))?.[0].length;
    if (han) return from + han;
    const name = this.names.find(one => body.startsWith(one));
    return name ? from + name.length + /^\s*/u.exec(body.slice(name.length))![0].length : mark;
  }
  /** Where a line's label in Chinese ends, and how many characters it may have. */
  private label(line: string): { end: number; most: number } {
    const from = LEAD_BRACKET.exec(line)![0].length, body = line.slice(from);
    return aboutUser(body) ? { end: from + HAN_LEAD.exec(body)![0].length, most: ABOUT_USER_HAN } : { end: this.lead(line), most: LEAD_HAN };
  }
  /**
   * Hers, whatever comes behind. `said`: the text itself; `settled`: the part whose words no value can still take back (the whole line at
   * its end). Every test here can only turn true, never false again, as a line grows.
   */
  private hersFor(line: string, said: string, settled: string): boolean {
    if (line.trimEnd().length > LINE_MAX || SPOKEN.test(line)) return true;
    const head = this.without(said).rest.split(CUT)[0], { end: lead, most } = this.label(head);
    if (SAID.test(head) || (head.slice(0, lead).match(HAN_ALL)?.length ?? 0) > most || HAN.test(head.slice(lead)) || FAR_ANY.test(head.slice(lead))) return true;
    const label = this.without(settled).rest.split(CUT)[0].slice(lead), words = this.words(label);
    return words > LONG_LABEL_WORDS || (words > LABEL_WORDS && !LABELLED.test(this.firstWords(label, LABEL_WORDS)));
  }
  /** The text up to where its word number `count` + 1 begins. */
  private firstWords(text: string, count: number): string {
    for (const word of text.matchAll(WORDS)) if (!NO_WORD.test(word[0]) && word[0].toLowerCase() !== this.userName && count-- === 0) return text.slice(0, word.index);
    return text;
  }

  /** An open line: is it hers already, whatever comes behind? */
  certain(line: string): boolean {
    const low = line.toLowerCase();
    // Where a value may have begun: the last word, a written date, and values with blanks in them (compared from every start of a word).
    let known = line.length;
    for (let at = line.length - 1; at >= 0; at--) {
      if (at && /[\p{L}\p{N}]/u.test(line[at - 1])) continue;
      const tail = low.slice(at), path = slashes(line.slice(at));
      if (this.long.some(value => value.startsWith(tail) || value.startsWith(path))) known = at;
    }
    const open = Math.min(known, line.search(/\S*$/u), DATE_BEGUN.exec(line)?.index ?? line.length);
    return this.hersFor(line, line.slice(0, known), line.slice(0, open));
  }

  /** The whole line, judged. */
  verdict(whole: string): EnvelopeVerdict {
    const line = whole.trim();
    if (!line) return null;
    if (PART_NAME.test(line)) return 'line';
    const { rest, kinds } = this.without(line);
    if (!kinds.size || this.hersFor(`${line}\n`, line, line)) return null;
    const han = rest.match(HAN_ALL)?.length ?? 0, words = this.words(rest);
    if (han > this.label(rest).most || words > (kinds.has('legal') ? NOTICE_WORDS : LABELLED.test(rest) ? LONG_LABEL_WORDS : LABEL_WORDS)) return null;
    if (kinds.has('address') || kinds.has('legal')) return 'line';
    // Chinese beside anything else must be its label ("工作目录：…"); a Chinese date line is hers.
    if (kinds.has('machine')) return han && !/[：:]\s*$/u.test(rest.split(CUT)[0]) ? null : 'line';
    if (han || /\d/u.test(rest)) return null;
    if (!words) return 'alone';
    // "Today is December 22, 2026." can be hers in an English chat, and so can the same in another language; a label "date" cannot.
    return /(?:\b|current)date\b/iu.test(rest) || (this.options.chinese && /\btoday\b/iu.test(rest)) ? 'line' : null;
  }
}

/** The whole line, judged. */
export function envelopeLine(line: string, options: EnvelopeOptions = {}): EnvelopeVerdict { return new LineJudge(options).verdict(line); }

/** The gate over one reply. What push and finish return may be shown; the rest is held or gone. */
export class ReplyEnvelope {
  private readonly judge: LineJudge;
  private line = '';
  /** Characters of the open line that already went out. */
  private sent = 0;
  private passing = false;
  /** Line breaks (and a bare date line) waiting for something of hers behind them. */
  private waiting = '';
  private waitingDate = 0;
  private fenced = false;
  private residue = false;
  private said = false;
  readonly dropped: Array<{ kind: 'envelope'; chars: number }> = [];

  constructor(options: EnvelopeOptions = {}) { this.judge = new LineJudge(options); }

  /** Only a form of address went out before the rest of its line proved to be Claude Code's: nothing of hers was said. */
  onlyResidue(): boolean { return this.residue && !this.said; }

  push(text: string): string {
    let out = '';
    for (const part of text.split(/(\n)/u)) {
      if (!part) continue;
      if (part === '\n') { out += this.endLine(); if (!this.swallow) this.waiting += '\n'; continue; }
      if (this.passing) { if (this.line.length < 16) this.line += part; out += this.give(part); continue; } // its start is kept: a ``` fence is read at its end
      this.line += part;
      const from = this.line.length - this.line.trimStart().length, open = this.line.slice(from);
      if (!open) continue; // blanks wait for what follows them
      if (this.fenced || open.startsWith('```') || this.judge.certain(open)) { this.passing = true; this.hers(this.line); out += this.give(this.line.slice(this.sent)); continue; }
      const lead = this.judge.lead(open);
      if (lead && from + lead > this.sent) { out += this.give(this.line.slice(this.sent, from + lead), false); this.sent = from + lead; }
    }
    return out;
  }

  /** The reply ended (or its private tail began): the open line is judged as it is. */
  finish(): string {
    const cut = this.dropped.length;
    let out = this.endLine();
    if (this.waitingDate) { this.dropped.push({ kind: 'envelope', chars: this.waitingDate }); this.waitingDate = 0; this.waiting = ''; }
    else if (this.dropped.length === cut && !this.gone) { out += this.waiting; this.waiting = ''; }
    return out;
  }
  /** The last line was cut: the break in front of it goes with it. */
  private gone = false;
  /** Behind a cut line its own breaks go too (what stood in front of it separates what comes next). */
  private swallow = false;

  /** Something of hers went out (not only marks). */
  private hers(text: string): void { if (/[^\s。.、，,]/u.test(text)) this.said = true; }
  private give(text: string, hers = true): string {
    if (!text) return '';
    const out = this.waiting + text;
    this.waiting = ''; this.waitingDate = 0; this.gone = this.swallow = false;
    if (hers) this.hers(text);
    return out;
  }
  private endLine(): string {
    const { line, sent, passing } = this;
    this.line = ''; this.sent = 0; this.passing = false;
    if (passing && /^\s*```/u.test(line)) this.fenced = !this.fenced;
    if (passing || !line) return '';
    if (!line.trim()) { this.waiting += line; return ''; }
    const verdict = this.judge.verdict(line);
    if (!verdict) { this.hers(line); return this.give(line.slice(sent)); }
    if (verdict === 'alone') { this.waiting += line; this.waitingDate += line.length; return ''; }
    if (sent) this.residue = true;
    this.dropped.push({ kind: 'envelope', chars: line.length - sent });
    this.gone = true; this.swallow = !sent;
    return '';
  }
}

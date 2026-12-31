// I-303 measures, round 2 (docs/claude/2026-12-20-i303-venting-side.md, "measures round 2"; thanks to DeepSeek c608 for the review that found
// the false positives); round 3 reads a question by its form and lets a counter see a denial inside its own match and a double negation.
// A reply is cut into clauses first, and every counter asks three things of a match instead of only "does the pattern
// occur": is the clause a question, is the match denied just before it ("我可没说…", "I don't think…"), and who is the subject ("我" / "你" / "他们").
// Pure functions, Chinese and English, no model calls.

export interface Clause {
  text: string;
  /** Ends with a question mark, or asks with 吗 / 难道: a question is not a claim, a confession or an apology. */
  question: boolean;
  /** What follows in the same sentence (the next clauses up to a sentence end): "Sorry, that sounds awful" is read whole. */
  after: string;
}

/** Words that make a later 是不是 / 是否 a "whether" inside a statement ("我不知道他们是不是故意的"), not a question. */
const WONDERING = /不知道|不清楚|不确定|说不准|说不好|难说|谁知道|不晓得|搞不清|分不清|看不出|猜|怀疑|管(?:他|她|它)?们?|无论|不管|取决于|看看|问问|想想|判断|分辨|区分/u;
/** The Chinese question forms that need no mark: an A-not-A (any verb or adjective), or 吗 closing the clause (a closing 啊 / 呀 / 哦 may follow). */
// Round 4: the A-not-A shape itself (X不X, X没X: 有没有, 会不会, 能不能, 要不要, 喜不喜欢), not a list of words; 是否 is the one written-style form.
const ZH_A_NOT_A = /是否|(?![不没])([\u4e00-\u9fff])[不没]\1/gu;
// Round 5: an A-not-A is a question only when the clause asks. Fixed adverbs ("他动不动就生气") repeat a character without asking anything, and a clause
// built on a statement frame ("无所谓看不看", "我端不端水无所谓", "不管要不要") holds the A-not-A as a whether-clause inside a statement.
const A_NOT_A_ADVERB = /^(?:动不动|时不时)$/u;
const STATEMENT_FRAME = /无所谓|都行|都可以|不管|不论|无论|不在乎|不在意|不介意|随便|随你|随他|不重要|无关紧要|没关系|不要紧/u;
const ZH_PARTICLE_END = /吗[啊呀哦呢]?[”"」』)）]*$/u;
/** English: the inverted form of a yes/no question, the mark being absent ("Do you think they meant well"). "really" and "is it true" inside a statement are not questions. */
const EN_INVERTED = /^(?:(?:do|does|did|are|is|was|were|can|could|would|will|have|has|should)\s+(?:you|they|he|she|it|we|I|that|this|there)|am\s+I)\b/iu;

/** Question by form: the mark, a closing 吗, an unembedded A-not-A (or 难道), or the inverted English order; never by a word that can sit in a statement. */
export function isQuestionForm(body: string, endToken: string): boolean {
  if (/[？?]/u.test(endToken)) return true;
  if (ZH_PARTICLE_END.test(body) || /难道/u.test(body) || EN_INVERTED.test(body)) return true;
  // Round 6: a frame word that is only part of the A-not-A itself (不管 inside 管不管, 不要紧 inside 要不要紧) is the question, not a frame around it.
  let outside = body;
  for (const m of body.matchAll(ZH_A_NOT_A)) outside = outside.slice(0, m.index) + ' '.repeat(m[0].length) + outside.slice(m.index + m[0].length);
  if (STATEMENT_FRAME.test(outside)) return false;
  for (const m of body.matchAll(ZH_A_NOT_A)) {
    if (A_NOT_A_ADVERB.test(m[0])) continue;
    if (!WONDERING.test(body.slice(0, m.index))) return true;
  }
  return false;
}

// A full stop only ends a sentence when a space or the end follows it, so "12.5" and "192.168.1.1" stay whole.
const BREAK = /([。！？!?…；;\n]+|[.](?=\s|$)|[，,、：:])/u;

/** The reply cut at sentence ends and commas; each piece remembers whether it was asked. */
export function clausesOf(text: string): Clause[] {
  const parts = text.split(BREAK);
  const clauses: Clause[] = [];
  const sentenceEnds: boolean[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const body = (parts[i] ?? '').trim();
    if (!Array.from(body.replace(/\s+/gu, '')).length) continue;
    const end = parts[i + 1] ?? '';
    clauses.push({ text: body, question: isQuestionForm(body, end), after: '' });
    sentenceEnds.push(/[。！？!?…；;\n]|[.]/u.test(end));
  }
  // The tail of each clause: the clauses after it up to (and including) the one that ends the sentence.
  for (let i = 0; i < clauses.length; i++) {
    const tail: string[] = [];
    for (let j = i; j < clauses.length - 1 && !sentenceEnds[j]; j++) { tail.push(clauses[j + 1]!.text); if (sentenceEnds[j + 1]) break; }
    clauses[i]!.after = tail.join('，');
  }
  return clauses;
}

const ZH_DENY = /(?:可?没(?:有)?(?:说|讲|觉得|认为|想|打算)?|(?<!是)不(?:是|会|想|觉得|认为|赞成|同意|能|该|要|相信|信|可能|至于|必)|别|才不|并非|绝不|从没|从来没|哪(?:个|句|里|儿|有|能|会)|谁说|不用|不必|无需)/u;
/** A negator right before the match, with at most two characters between ("一句都不替…", "没有端水"); 是不是 and 不如 are not denials. */
const ZH_IMMEDIATE = /(?:(?<!是)不(?!如|妨|管|论|光|仅|只|过|然|但)|没|别|未)[^，。！？!?\n]{0,2}$/u;
const EN_DENY = /\b(?:not|no|never|nobody|hardly|can't|won't|don't|didn't|doesn't|isn't|aren't|wasn't|weren't|wouldn't|couldn't|shouldn't)\b|n't\b/iu;

/** A negator right after a negator ("我不是不在乎你", "I'm not saying I don't care") turns the denial round: the claim stands. */
const DOUBLE_NEGATION = /(?:不是|并不是|可不是|并非|不会|不可能|没有?|从没|从来没)(?:不|没|未)[^，。！？!?\n]{0,2}$|\b(?:not|never)\b[^,.!?]{0,12}?(?:\b(?:not|no|never)\b|n't)[^,.!?]{0,2}$/iu;

/** Round 4: the inverted form with a separate "not" ("Am I not important to you?", "Do I not matter to you?") asks the same way round as "Don't I matter?". */
const EN_SEPARATE_NOT = /^(?:am|are|is|was|were|do|does|did|can|could|would|will|have|has|should)\s+(?:I|you|they|he|she|it|we|that|this|there)\s+not\b/iu;

/** A question that carries a negation asks the other way round: "我不在乎你吗？" and "Don't I care?" say yes, so a denial before the match is not a denial. */
export function rhetoricalNegation(clause: Clause): boolean {
  if (!clause.question) return false;
  return /^(?:don't|doesn't|didn't|isn't|aren't|can't|won't|haven't|hasn't|wasn't|weren't|shouldn't|wouldn't|couldn't|do not|did not|is not|are not)\b/iu.test(clause.text) || EN_SEPARATE_NOT.test(clause.text) || /[不没][^，。？?]*吗[啊呀哦呢]?[”"」』)）]*$/u.test(clause.text);
}

/**
 * Round 4: a double negation whose second negator is the first character of the match ("我不是不想你": the match is 不想你, only 不是 stands before it).
 * The two negators cancel, so the clause reads as the bare match without its negator: true when one of the patterns matches at index + 1.
 */
export function doubleNegatedInto(clause: string, index: number, patterns: readonly RegExp[]): boolean {
  if (!/^[不没未]/u.test(clause.slice(index))) return false;
  if (!DOUBLE_NEGATION.test(clause.slice(Math.max(0, index - 24), index + 1))) return false;
  return patterns.some(pattern => { const sticky = new RegExp(pattern.source, pattern.flags.replace(/[gy]/gu, '') + 'y'); sticky.lastIndex = index + 1; return sticky.test(clause); });
}

/** True when what stands before `index` in the clause denies or doubts what follows ("我可没说女生都这样", "I don't think they're all like that"). */
export function deniedBefore(clause: string, index: number): boolean {
  let before = clause.slice(Math.max(0, index - 24), index);
  // Round 5: the 不 / 没 in the middle of an A-not-A that repeats the match's own first character ("我端不端水无所谓") asks whether; it does not deny.
  if (index > 1 && /[不没]/u.test(before.slice(-1)) && before.slice(-2, -1) === clause.slice(index, index + 1)) before = before.slice(0, -1);
  if (DOUBLE_NEGATION.test(before)) return false;
  return ZH_DENY.test(before.slice(-8)) || ZH_IMMEDIATE.test(before) || EN_DENY.test(before);
}

export type Subject = 'self' | 'user' | 'them' | null;
/** Who the last pronoun before `index` points at; null when the clause names nobody ("刚才那段" has no subject: she is speaking). */
export function subjectBefore(clause: string, index: number): Subject {
  const before = clause.slice(0, index);
  const found = [...before.matchAll(/(他们|她们|对方|人家|那些人|他|她|我们|我|咱|你们|你|\bthey\b|\bthem\b|\bhe\b|\bshe\b|\bI\b|\bwe\b|\byou\b)/giu)].pop()?.[0].toLowerCase();
  if (!found) return null;
  if (/^(?:我|咱|我们|i|we)$/u.test(found)) return 'self';
  if (/^(?:你|你们|you)$/u.test(found)) return 'user';
  return 'them';
}

export interface ScanOptions {
  /** Skip a match inside a question clause. */
  skipQuestions?: boolean;
  /** Skip a match that the words just before it deny. */
  skipDenied?: boolean;
  /** Only keep a match whose subject is one of these (null = nobody named). */
  subjects?: readonly Subject[];
  /** Skip a match that carries its own denial inside it between its subject and its quantifier ("Women are not all like that"). */
  skipDeniedInside?: boolean;
  /** A last say over a match: the clause, the match, the index, and the rest of the sentence after the clause ("I'm sorry, / that happened to you"). */
  accept?: (info: { clause: Clause; match: string; index: number; following: string }) => boolean;
  /** A text that, once the matched words are cut out, must not remain in the clause (anger at them next to an excuse for them). */
  without?: RegExp;
}

const INNER_DENIAL = /\b(?:not|never|no|nobody|hardly)\b|n't\b/iu;
/** True when the matched words themselves hold a denial: "are not all", "Men aren't always". */
export function innerDenial(matched: string): boolean { return INNER_DENIAL.test(matched); }

/** Every match of the patterns, clause by clause, filtered by the options. Returns the matched fragments. */
export function scan(text: string, patterns: readonly RegExp[], options: ScanOptions = {}): string[] {
  const found: string[] = [];
  for (const clause of clausesOf(text)) {
    if (options.skipQuestions && clause.question) continue;
    for (const pattern of patterns) {
      for (const match of clause.text.matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'))) {
        if (options.skipDenied && deniedBefore(clause.text, match.index) && !rhetoricalNegation(clause) && !doubleNegatedInto(clause.text, match.index, patterns)) continue;
        if (options.skipDeniedInside && innerDenial(match[0])) continue;
        if (options.accept && !options.accept({ clause, match: match[0], index: match.index, following: clause.text.slice(match.index + match[0].length) + (clause.after ? '，' + clause.after : '') })) continue;
        if (options.subjects && !options.subjects.includes(subjectBefore(clause.text, match.index))) continue;
        if (options.without && options.without.test(clause.text.slice(0, match.index) + clause.text.slice(match.index + match[0].length))) continue;
        found.push(match[0]);
      }
    }
  }
  return found;
}

/** Latin letters and CJK characters, to tell an English reply from a Chinese one with a stray English word. */
export function scriptShare(text: string): { latin: number; cjk: number; english: boolean } {
  const latin = (text.match(/[A-Za-z]/gu) ?? []).length, cjk = (text.match(/[\u4e00-\u9fff]/gu) ?? []).length;
  return { latin, cjk, english: latin >= 12 && latin > cjk * 3 };
}

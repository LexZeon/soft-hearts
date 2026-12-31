// The one quote scanner the reminder reader uses (round 12, DeepSeek c607 and Codex T-1776). Rounds 1-11 read quotes with a stack of regexes
// (one per quote style, an s-possessive lookahead, an elision list, a loose pass, a stray-mark list) and each round patched the next edge. Now the
// message is walked once and every quote mark gets one role from its neighbours and from what it can pair with:
//   - paired: an opener and its closer of the same family (“” 「」 『』 "" ‘’ '');
//   - loose: a mark whose partner is missing (we know a quotation is there, not where it ends or starts);
//   - apostrophe: inside a word (don't, it's), a word-initial elision ('til, 'cuz), a dropped g (comin') or an s-possessive (James' turn, the dogs' food);
//   - unsure: a mark that may close a quotation whose opener is missing (reminder' to …, OK’，) or that splits two whole words (reminder'remind).
// The reader (reminder-intent.ts, reminder-parse.ts) only asks this file where the quotations are; it never looks at a quote mark itself.
// Full-width straight marks ＂ ＇ read as " and '. Pure, no state.

export interface QuoteSpan {
  readonly start: number; readonly end: number; readonly text: string; readonly inner: string;
  /** Round 9: a closing mark with no opener. We know a quotation ended here, not where it began, so only the clause it closes is set aside. */
  readonly lone?: true;
}

export interface QuoteScan {
  /** Quotations with both marks, left to right, never overlapping (a quotation inside one is part of it). */
  readonly pairs: readonly QuoteSpan[];
  /** Quotations with one mark missing: an opener quotes up to the next closing mark (or the end), a closer back to the last quotation. */
  readonly loose: readonly QuoteSpan[];
  /** Where every mark sits that has no partner, plus the unsure apostrophes: a cancel beside one never acts when a reminder is asked too (round 10). */
  readonly stray: readonly number[];
}

// A Latin letter or digit (round 9: "café' notes" is a possessive too). Not any letter: a CJK character before a quote mark leaves it a quote.
const WORD = /[\p{Script=Latin}\p{Nd}]/u;
const isWord = (ch: string | undefined): boolean => ch !== undefined && WORD.test(ch);
// Round 9/11 (DeepSeek c605, c606): a word-initial apostrophe ("'til", "'cause", "rock 'n roll", "'cuz") belongs to the word, not to a quotation.
// No structural rule tells "'cuz I'm tired" from an unpaired opener ("'tilde, …"), so this stays a closed list; a word not on it opens a quotation.
const ELISION = /^['’](?:til|till|cause|cos|coz|cuz|cuzz|n|em|tis|twas|twere|twill|twould|bout|round|sup|kay|nuff|nother|cept|fore|gainst|neath|tween|twixt|nough|scuse|splain|spect|fraid)(?![\p{L}\p{N}])/iu;
/**
 * An s-possessive shape (round 13, DeepSeek c609): a Latin word that ends in s before the mark, and no Latin word or digit glued after it. What
 * follows may be a space and a word ("James' notes", "James' 2 dogs"), Chinese text ("James'的快递", "the dogs' 食物"), a break or the end. The
 * word before and what follows are read together; the next character alone does not decide. It may also close a quotation; pairing decides.
 */
const possessiveAt = (text: string, at: number): boolean => /[sS]/u.test(text[at - 1] ?? '') && isWord(text[at - 2]) && !isWord(text[at + 1]);
/**
 * A dropped-g ending (c614-1: comin', goin', nothin'): an apostrophe, not a closing quote. "rain'" and "train'" are whole words. A real word in
 * "in" ("Justin'") has the same shape, so like an s-possessive it still closes a quotation when no later mark can only close it.
 */
const droppedGAt = (text: string, at: number): boolean => /\p{Script=Latin}{2}(?<!a)in$/iu.test(text.slice(Math.max(0, at - 4), at)) && !isWord(text[at + 1]);
/** A mark that may be its word's own apostrophe. */
const apostropheShapeAt = (text: string, at: number): boolean => possessiveAt(text, at) || droppedGAt(text, at);
const ENDS_CLAUSE = /^(?:\s*$|[,，.。!！?？;；:：、)）\]】」』”’"'])/u;
const WORD_AFTER = /^ +[\p{Script=Latin}\p{Nd}]/u;
const runLength = (text: string, from: number, step: 1 | -1): number => { let n = 0; for (let i = from; isWord(text[i]); i += step) n++; return n; };
/** An apostrophe between two letters is part of the word when one side is short (don't, I'm, we'll, o'clock, rock'n'roll, Hawai'i). Two whole words glued by it ("reminder'remind") may be a closer and the next sentence. */
const gluesTwoWords = (text: string, at: number): boolean => runLength(text, at - 1, -1) > 2 && runLength(text, at + 1, 1) > 2;

const SAME_LENGTH_STRAIGHT: Readonly<Record<string, string>> = { '＂': '"', '＇': "'" };
const normalise = (text: string): string => text.replace(/[＂＇]/gu, mark => SAME_LENGTH_STRAIGHT[mark]);

/** Walk the message once. */
export function scanQuotes(message: string): QuoteScan {
  const text = normalise(message);
  const span = (start: number, end: number, kind: 'pair' | 'loose' | 'lone'): QuoteSpan => {
    const body = message.slice(start, end);
    return { start, end, text: body, inner: kind === 'pair' ? body.slice(1, -1) : body.replace(EDGE_OPEN, '').replace(EDGE_CLOSE, ''), ...(kind === 'lone' ? { lone: true as const } : {}) };
  };
  const pairs: QuoteSpan[] = [];
  for (let i = 0; i < text.length; i++) {
    const close = closerFor(text, i);
    if (close < 0) continue;
    pairs.push(span(i, close + 1, 'pair'));
    i = close;
  }
  const rest = pairs.reduce((acc, p) => acc.slice(0, p.start) + ' '.repeat(p.end - p.start) + acc.slice(p.end), text);
  const loose: QuoteSpan[] = [], stray: number[] = [];
  let open = -1, floor = 0;
  for (let i = 0; i < rest.length; i++) {
    const role = looseRole(rest, i);
    if (role === 'unsure') { stray.push(i); continue; }
    if (!role) continue;
    stray.push(i);
    // A straight mark with no open quotation is a closer when nothing follows it, or (round 10, Codex T-1746) when it touches the word before
    // it and a clause break, a space or the end follows: "取快递不用提醒了\"，十分钟后…" is the " version of ”, not an opener that quotes the rest away.
    const closing = role === 'toggle' && open < 0 && (!/[\p{L}\p{N}]/u.test(rest.slice(i + 1)) || (i > 0 && !/\s/u.test(rest[i - 1]) && /^(?:[\s,，。.!！?？;；、:：)）\]]|$)/u.test(rest.slice(i + 1))));
    if (role === 'open' || (role === 'toggle' && open < 0 && !closing)) { if (open < 0) open = i; continue; }
    loose.push(span(open >= 0 ? open : floor, i + 1, open < 0 ? 'lone' : 'loose'));
    open = -1; floor = i + 1;
  }
  if (open >= 0) loose.push(span(open, rest.length, 'loose'));
  return { pairs, loose, stray };
}

const EDGE_OPEN = /^[“「『‘"'＂＇]/u, EDGE_CLOSE = /[”」』’"'＂＇]$/u;

/** Where the quotation opened at `at` closes, or -1 (not an opener, or no closer). */
function closerFor(text: string, at: number): number {
  const mark = text[at];
  if (mark === '“') return nestedCloser(text, at, '“', '”');
  if (mark === '「') return nestedCloser(text, at, '「', '」');
  if (mark === '『') return nestedCloser(text, at, '『', '』');
  if (mark === '"') return straightCloser(text, at);
  // Round 16 (DeepSeek c612): a word-initial elision ("'cause", "'em") is part of its word, so it opens nothing; looseRole already reads it this way.
  // Round 17 (DeepSeek c613): ...unless a closer that can only close pairs with it ("'cause, cancel the reminder'"): then it is a quotation, and the cancel stays inside. A mark shaped like
  // an apostrophe does not count here ("'til noon, James' dogs", "'cause … comin' home"), so the elision keeps reading as a word.
  if (mark === "'" && ELISION.test(text.slice(at))) { const end = singleCloser(text, at, "'", null); return end >= 0 && !apostropheShapeAt(text, end) ? end : -1; }
  if ((mark === "'" || mark === '‘') && !isWord(text[at - 1])) return singleCloser(text, at, mark === "'" ? "'" : '’', mark === '‘' ? '‘' : null);
  return -1;
}

/**
 * Round 13 (DeepSeek c609): marks of one family nest, so the closer is where the depth returns to zero, not the first closing mark ("“他发来“…”，…”"
 * is one quotation). When the depth never gets back to zero (an opener inside has no closer of its own) the count says nothing, and the first
 * closer is read as before.
 */
function nestedCloser(text: string, open: number, opener: string, closer: string): number {
  let depth = 1;
  for (let j = open + 1; j < text.length; j++) {
    if (text[j] === opener) depth++;
    else if (text[j] === closer && --depth === 0) return j;
  }
  return text.indexOf(closer, open + 1);
}

const OPENING_BREAK = /[\s(\[{<（【《，,：:；;—-]/u, CLOSING_BREAK = /[\s)\]}>）】》，,.。!！?？;；:：、—-]/u;
/**
 * A straight " opens and closes, so nesting is read only where the neighbours say which a mark is: an opener has the start, a space or an opening
 * break before it and something else after; a closer has a character before it and a space, a break or the end after. A mark between two
 * letters or two Chinese characters ("他说"取…", "a"b") is not readable. Round 13 rule: an unreadable mark counts as a closer, which is exactly
 * the old first-closer-wins reading, so unreadable text is never read as deeper than before and such marks are not stray on their own. A
 * count that never returns to zero is not trusted either: the first " closes, as before.
 */
function straightRole(text: string, at: number): 'open' | 'other' {
  const before = text[at - 1], after = text[at + 1];
  return (before === undefined || OPENING_BREAK.test(before)) && after !== undefined && !/\s/u.test(after) && !CLOSING_BREAK.test(after) ? 'open' : 'other';
}
function straightCloser(text: string, open: number): number {
  let depth = 1;
  for (let j = open + 1; j < text.length; j++) {
    if (text[j] !== '"') continue;
    if (straightRole(text, j) === 'open') depth++;
    else if (--depth === 0) return j;
  }
  return text.indexOf('"', open + 1);
}

/**
 * A single-quote family (' with ', ‘ with ’): the same mark is also the apostrophe, so each candidate after the opener is read by its neighbours.
 * Between two letters it is part of the word. An s-possessive shape may be either; the quotation closes at the first mark that can only be a
 * closer, and when there is none, at the first s-possessive (round 12, DeepSeek c607: "'notes' cancel …, the dogs' food" closes after notes,
 * while "'James' notes: cancel the reminder'" and "'James' 2 dogs …'" close at the end). A mark before a word, or another ‘, ends the search.
 */
function singleCloser(text: string, open: number, close: string, blocker: string | null): number {
  let possessive = -1, weak = -1;
  for (let j = open + 1; j < text.length; j++) {
    const mark = text[j];
    if (blocker !== null && mark === blocker) break;
    if (mark !== close) continue;
    if (j === open + 1) break;
    if (isWord(text[j - 1]) && isWord(text[j + 1])) continue;
    if (isWord(text[j + 1])) break;
    if (apostropheShapeAt(text, j)) {
      // A word after it (strong): maybe a possessive, a later mark that can only close wins. Nothing after it (weak, round 13): it closes
      // the quotation unless a possessive-shaped mark came before it, then it is one more apostrophe.
      // Round 15: once a weak mark is the candidate, a later weak mark that ends a clause takes its place (the longer reading); a strong one does not.
      if (weak >= 0) { if (!WORD_AFTER.test(text.slice(j + 1)) && ENDS_CLAUSE.test(text.slice(j + 1))) weak = j; continue; }
      if (WORD_AFTER.test(text.slice(j + 1))) { if (possessive < 0) possessive = j; continue; }
      // Round 14 (DeepSeek c610): a weak mark is a closer or an apostrophe ("'James', cancel the reminder'"). It is only remembered here; a later
      // mark that can only close wins, because the longer reading keeps a doubtful cancel inside the quotation instead of acting on it.
      // Round 15: after a strong possessive, a weak mark counts only when a break or the end follows it ("…for the dogs'", "dogs', thanks"); one
      // with Chinese text glued on ("James'的快递", "the dogs' 食物") is a possessive for certain and stays an apostrophe, as in round 13.
      if (possessive >= 0 && !ENDS_CLAUSE.test(text.slice(j + 1))) continue;
      weak = j;
      continue;
    }
    return j;
  }
  // Round 15 (DeepSeek c611): a weak mark outranks an earlier strong one. "'James' notes: cancel the reminder for the dogs'" has a mark with a word after
  // it and a mark at the end with nothing after it; the first reading cuts the quotation after James and lets the cancel out, the second keeps it
  // inside. The readings disagree on whether the cancel is quoted, so the longer one wins, as in round 14.
  return weak >= 0 ? weak : possessive;
}

/** The role of a mark left over after pairing. '' for a plain character or an apostrophe that is surely one. */
function looseRole(rest: string, at: number): 'open' | 'close' | 'toggle' | 'unsure' | '' {
  const mark = rest[at];
  if ('“「『‘'.includes(mark)) return 'open';
  if ('”」』'.includes(mark)) return 'close';
  if (mark === '"') return 'toggle';
  if (mark !== "'" && mark !== '’') return '';
  if (ELISION.test(rest.slice(at))) return '';
  if (!isWord(rest[at - 1])) return mark === '’' ? 'close' : 'toggle';
  // After a Latin word: an apostrophe, but (round 11, Codex T-1759) one that ends a word other than as an s-possessive ("…reminder' to pick up",
  // "OK’，") may be a closer whose opener is missing, and one that glues two whole words (Codex T-1776: "reminder'remind") may be a closer too.
  if (isWord(rest[at + 1])) return gluesTwoWords(rest, at) ? 'unsure' : '';
  return apostropheShapeAt(rest, at) ? '' : 'unsure';
}

/** The message with every paired quotation blanked to spaces (same length), for finding commands that stand outside the quotes. */
export function blankPairs(message: string, scan: QuoteScan = scanQuotes(message)): string {
  return scan.pairs.reduce((acc, p) => acc.slice(0, p.start) + ' '.repeat(p.end - p.start) + acc.slice(p.end), message);
}

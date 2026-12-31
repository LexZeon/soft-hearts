/**
 * What a text must hold for a rule (a RegExp) to match it, worked out from the rule's own source, so that a rule whose words are nowhere in the text is
 * not run (docs/claude/2026-12-27-rules-speed.md). Before, every message ran all of the danger rules: V8 compiles a rule the first time it runs and
 * again the second time, and the first message of a day held the whole app for a fifth of a second.
 *
 * The answer may only ever be wrong in one direction. "It cannot match" is said when a text lacks something EVERY match has; anything this reader does
 * not understand, or cannot be sure of, asks for nothing, and the rule runs as it always did. No list of words is written by hand here or anywhere
 * else: a rule that is added or changed brings its own needs with it. tests/word-needs.test.ts holds the proof (every way to write a rule, thousands of
 * made-up rules, all of the real ones).
 *
 * What it does with each piece of a rule:
 *  - letters that stand together: they stand together in the text (a zero-width check between them takes up no room);
 *  - `a|b`: one of the two; an empty branch asks for nothing;
 *  - `x?`, `x*`, `x{0,3}`: nothing; `x+`, `x{2}`: what x asks for;
 *  - `(?=x)`, `(?<=x)`: what x asks for, since it is found in the same text; `(?!x)`, `(?<!x)`: nothing;
 *  - `[abc]`: one of the three; `[^abc]`, `.`, `\w`, `\s`, `\p{…}`, a wide range: nothing;
 *  - a back reference: nothing (its group may never have matched);
 *  - the `i` flag: both sides are folded so that every pair of characters V8 takes for the same letter folds to the same one;
 *  - the `v` flag, `(?i:…)`, an escape it does not know: the whole rule asks for nothing.
 */

/** null: nothing is asked for. */
type Need = null | string | { readonly all: readonly Need[] } | { readonly any: readonly Need[] };

/** Folds letters for the `i` flag, character by character (the final sigma goes to the same Σ). */
export const foldCase = (text: string): string => text.toLowerCase().toUpperCase();

const both = (needs: readonly Need[]): Need => {
  const all = needs.filter(need => need !== null).flatMap(need => typeof need === 'object' && 'all' in need ? need.all : [need]);
  // The longest words first: they are the least often there. The order changes nothing else.
  return all.length < 2 ? all[0] ?? null : { all: [...all].sort((a, b) => weight(b) - weight(a)) };
};
const either = (needs: readonly Need[]): Need => {
  if (!needs.length || needs.some(need => need === null)) return null;
  const any = [...new Set(needs.flatMap(need => typeof need === 'object' && need && 'any' in need ? need.any : [need]))];
  return any.length < 2 ? any[0]! : { any };
};
const weight = (need: Need): number => typeof need === 'string' ? need.length : 0;

/** A piece of syntax this reader leaves alone. */
class Unread extends Error {}
/** A class or range with more members than this asks for nothing. */
const MOST_MEMBERS = 64;
const SURROGATE = /[\uD800-\uDFFF]/;

// Written once: a pattern inside a method is made anew each time it is reached.
const NAMED = /\(\?<[^>]*>/y, COUNTED = /\{(\d+)(?:,\d*)?\}/y, KIND = /[DwWsS]/y, PROPERTY = /[pP]\{[^}]*\}/y, NUMBERED = /[1-9]\d*|0\d+/y, BACK = /k(?:<[^>]*>)?/y, PLAIN = /[tnvfr]/y, LETTER = /[a-zA-Z]/y, HEX_2 = /[\da-fA-F]{2}/y, HEX_PAIR = /([dD][89abAB][\da-fA-F]{2})\\u([dD][c-fC-F][\da-fA-F]{2})/y, HEX_LONG = /\{([\da-fA-F]+)\}/y, HEX_4 = /[\da-fA-F]{4}/y;

class Reader {
  private at = 0;
  constructor(private readonly source: string, private readonly unicode: boolean, private readonly ignoreCase: boolean) {}

  whole(): Need {
    const need = this.branches();
    if (this.at !== this.source.length) throw new Unread();
    return need;
  }

  private branches(): Need {
    const found = [this.branch()];
    while (this.eat('|')) found.push(this.branch());
    return either(found);
  }

  private branch(): Need {
    const needs: Need[] = [], source = this.source;
    /** The letters read so far that stand together. */
    let run = '';
    while (this.at < source.length) {
      const next = source[this.at]!;
      if (next === '|' || next === ')') break;
      if (next === '^' || next === '$') { this.at++; continue; }
      if (next === '\\' && (this.eat('\\b') || this.eat('\\B'))) continue;
      if (next === '(') {
        const ahead = this.eat('(?=') || this.eat('(?<=');
        if (ahead || this.eat('(?!') || this.eat('(?<!')) { // takes up no room: the run goes on over it
          const inside = this.group();
          if (this.times() !== 0 && ahead) needs.push(inside);
          continue;
        }
        if (!this.eat('(?:') && !this.match(NAMED)) { if (source.startsWith('(?', this.at)) throw new Unread(); this.at++; }
      }
      let piece: Need;
      if (next === '(') piece = this.group();
      else if (next === '[') { this.at++; piece = this.members(); } else {
        const one = this.char();
        piece = one === '.' ? null : one === '\\' ? this.escape() : one;
        if (typeof piece === 'string') {
          const word = this.word(piece), times = this.times();
          if (word !== null && times !== 0) run += word;
          if (word !== null && times === null) continue;
          if (run) { needs.push(run); run = ''; }
          continue;
        }
      }
      if (run) { needs.push(run); run = ''; }
      if (this.times() !== 0) needs.push(piece);
    }
    if (run) needs.push(run);
    return both(needs);
  }

  /** Up to the closing bracket. */
  private group(): Need { const need = this.branches(); if (!this.eat(')')) throw new Unread(); return need; }

  /** The least number of times the piece before is there; null when nothing is said (once). */
  private times(): number | null {
    const next = this.source[this.at];
    let least: number;
    if (next === '?' || next === '*') { this.at++; least = 0; } else if (next === '+') { this.at++; least = 1; } else {
      const found = next === '{' ? this.match(COUNTED) : null;
      if (!found) return null; // a bracket that counts nothing is a letter
      least = Number(found[1]);
    }
    this.eat('?');
    return least;
  }

  /** A letter as it is looked for; null when it cannot be looked for by itself (half of a character with the `i` flag). */
  private word(char: string): string | null {
    if (!this.ignoreCase) return char;
    return !this.unicode && SURROGATE.test(char) ? null : foldCase(char);
  }

  private char(): string {
    const char = this.unicode ? String.fromCodePoint(this.source.codePointAt(this.at)!) : this.source[this.at]!;
    this.at += char.length;
    return char;
  }

  /** What follows a backslash: a letter, or what any of its characters asks for. */
  private escape(): Need {
    if (this.eat('d')) return { any: [...'0123456789'] };
    if (this.match(KIND)) return null;
    if (this.unicode && this.match(PROPERTY)) return null;
    if (this.match(NUMBERED)) return null; // a back reference, or an old octal number
    if (this.match(BACK)) return null;
    if (this.eat('0')) return '\0';
    const plain = this.match(PLAIN);
    if (plain) return { t: '\t', n: '\n', v: '\v', f: '\f', r: '\r' }[plain[0]]!;
    if (this.eat('c')) { const letter = this.match(LETTER); return letter ? String.fromCharCode(letter[0].charCodeAt(0) % 32) : null; }
    if (this.eat('x')) { const code = this.match(HEX_2); return code ? String.fromCharCode(parseInt(code[0], 16)) : null; }
    if (this.eat('u')) {
      const pair = this.unicode ? this.match(HEX_PAIR) : null;
      if (pair) return String.fromCharCode(parseInt(pair[1]!, 16), parseInt(pair[2]!, 16));
      const long = this.unicode ? this.match(HEX_LONG) : null;
      if (long) return String.fromCodePoint(parseInt(long[1]!, 16));
      const code = this.match(HEX_4);
      return code ? String.fromCharCode(parseInt(code[0], 16)) : null;
    }
    if (this.at >= this.source.length || (this.unicode && /[a-zA-Z]/.test(this.source[this.at]!))) throw new Unread();
    return this.char();
  }

  /** The inside of `[…]`, past its end. */
  private members(): Need {
    let known = !this.eat('^'), from: number | null = null;
    const found: string[] = [];
    while (!this.eat(']')) {
      if (this.at >= this.source.length) throw new Unread();
      if (from !== null && this.source[this.at] === '-' && this.source[this.at + 1] !== ']') {
        this.at++;
        const to = this.member();
        if (to === null || !this.range(found, from, to)) known = false;
        from = null;
        continue;
      }
      if (from !== null && !this.range(found, from, from)) known = false;
      from = this.member();
      if (from === null) known = false;
    }
    if (from !== null && !this.range(found, from, from)) known = false;
    return known ? either(found) : null;
  }

  /** Adds the members from `first` to `last`; false when they are too many, or cannot be looked for. */
  private range(found: string[], first: number, last: number): boolean {
    if (last - first >= MOST_MEMBERS || found.length > MOST_MEMBERS * 2) return false;
    for (let code = first; code <= last; code++) {
      const word = this.word(String.fromCodePoint(code));
      if (word === null) return false;
      found.push(word);
    }
    return true;
  }

  /** One member's number; null for a whole kind (`\d`, `\s`). */
  private member(): number | null {
    if (!this.eat('\\')) return this.char().codePointAt(0)!;
    if (this.eat('b')) return 8;
    if (this.eat('d')) return null;
    const one = this.escape();
    return typeof one === 'string' ? one.codePointAt(0)! : null;
  }

  private eat(text: string): boolean { if (!this.source.startsWith(text, this.at)) return false; this.at += text.length; return true; }
  private match(piece: RegExp): RegExpExecArray | null {
    piece.lastIndex = this.at;
    const found = piece.exec(this.source);
    if (found) this.at = piece.lastIndex;
    return found;
  }
}

function read(rule: RegExp): Need {
  if (/[^dgimsuy]/.test(rule.flags)) return null;
  try { return new Reader(rule.source, rule.unicode, rule.ignoreCase).whole(); } catch { return null; }
}

const NEEDS = new WeakMap<RegExp, Need>();
/** What `rule` asks of a text. */
export function needsOf(rule: RegExp): Need {
  let need = NEEDS.get(rule);
  if (need === undefined) NEEDS.set(rule, need = read(rule));
  return need;
}

function holds(text: string, need: Need): boolean {
  if (need === null) return true;
  if (typeof need === 'string') return text.includes(need);
  if ('all' in need) { for (const one of need.all) if (!holds(text, one)) return false; return true; }
  for (const one of need.any) if (holds(text, one)) return true;
  return false;
}

/** False only when `rule` cannot match anywhere in `text`. */
export function canMatch(rule: RegExp, text: string): boolean {
  const need = needsOf(rule);
  return need === null || holds(rule.ignoreCase ? foldCase(text) : text, need);
}

/** Where a miss leaves a rule that remembers its place. */
function atStart(rule: RegExp): void { if (rule.global || rule.sticky) rule.lastIndex = 0; }

/** `rule.test(text)`, without running a rule that cannot match. A `g` or `y` rule is left at its start, as a miss leaves it. */
export function finds(rule: RegExp, text: string): boolean {
  if (canMatch(rule, text)) return rule.test(text);
  atStart(rule);
  return false;
}

/**
 * The same rule with the `g` flag, one for each rule and kept. V8 keeps what it compiled for as long as the RegExp lives, but forgets it for one that is
 * made anew each time once two garbage collections pass without it: after a quiet hour every rule was compiled again (`new RegExp` per message, and
 * `matchAll`, which copies the rule it is given).
 */
const EVERYWHERE = new WeakMap<RegExp, RegExp>();
function everywhere(rule: RegExp): RegExp {
  let twin = EVERYWHERE.get(rule);
  if (!twin) EVERYWHERE.set(rule, twin = new RegExp(rule.source, rule.global ? rule.flags : `${rule.flags}g`));
  return twin;
}

/** Every match from the start, as `text.matchAll` gives them (a rule without `g` counts as one with it). */
export function everyMatch(rule: RegExp, text: string): RegExpExecArray[] {
  if (!canMatch(rule, text)) return [];
  const twin = everywhere(rule), found: RegExpExecArray[] = [], wholeSigns = /[uv]/u.test(rule.flags); // `unicode` alone is false for a rule with `v`
  twin.lastIndex = 0;
  for (let one = twin.exec(text); one; one = twin.exec(text)) {
    found.push(one);
    if (one[0] === '') twin.lastIndex += wholeSigns && text.codePointAt(twin.lastIndex)! > 0xFFFF ? 2 : 1;
  }
  return found;
}

/** `text.replace(rule, to)`, without running a rule that cannot match. */
export function swap(text: string, rule: RegExp, to: string): string {
  if (canMatch(rule, text)) return text.replace(rule, to);
  atStart(rule);
  return text;
}

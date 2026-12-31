// Finds the part of a regular expression that can read one stretch of text in two ways and then goes round again: "(?:刚刚?|刚)*" reads 刚刚 as one
// or as two. The engine tries every combination, so each repeat of that stretch doubles the time: 30 repeats hold the app for a minute.
// It is worked out from the pattern itself (no clock), so a busy computer changes nothing: the pattern becomes a graph of its characters, and two
// readers walk it with the same text. If they can part and meet again inside one round, that round has two readings.
//
// Not exact in one direction only: a look-ahead or look-behind of more than one character is taken as "may be true", so a round it would have
// parted is still reported. scripts/dev/slow-patterns.mts then tries the text on the real engine. Back references are taken as empty.

/** A pattern as a tree. `set` is one character; `look` a condition on the two characters beside it. */
type Node =
  | { kind: 'set'; source: string }
  | { kind: 'seq'; parts: Node[] }
  | { kind: 'or'; parts: Node[] }
  | { kind: 'repeat'; body: Node; min: number; max: number }
  | { kind: 'look'; source: string; ahead: boolean; not: boolean; body: Node }
  | { kind: 'edge'; source: string };

/** A repeat with a limit above this is taken as endless: it is long enough to hold the app. Below it every round is laid out. */
export const COUNTED_UP_TO = 6;

class Reader {
  private i = 0;
  /** Look-aheads and look-behinds whose body goes round itself: read once more as if their text stood in the line. */
  readonly inner: Node[] = [];
  /** Look-behinds that want a text of several characters in front: without it the round is never reached. */
  readonly inFront: Node[] = [];
  private readonly s: string;
  constructor(s: string) { this.s = s; }
  all(): Node { const node = this.or(); if (this.i < this.s.length) throw new Error(`not read from ${this.i}: ${this.s}`); return node; }
  private or(): Node {
    const parts = [this.seq()];
    while (this.s[this.i] === '|') { this.i++; parts.push(this.seq()); }
    return parts.length === 1 ? parts[0]! : { kind: 'or', parts };
  }
  private seq(): Node {
    const parts: Node[] = [];
    while (this.i < this.s.length && this.s[this.i] !== '|' && this.s[this.i] !== ')') parts.push(this.counted(this.one()));
    return { kind: 'seq', parts };
  }
  private counted(body: Node): Node {
    const rest = this.s.slice(this.i), m = /^(?:([*+?])|\{(\d+)(,?)(\d*)\})\??/.exec(rest);
    if (!m) return body;
    this.i += m[0].length;
    const min = m[1] ? (m[1] === '+' ? 1 : 0) : Number(m[2]);
    const max = m[1] ? (m[1] === '?' ? 1 : Infinity) : m[3] ? (m[4] ? Number(m[4]) : Infinity) : min;
    return { kind: 'repeat', body, min, max };
  }
  private one(): Node {
    const s = this.s, c = s[this.i]!;
    if (c === '(') return this.group();
    if (c === '[') {
      let end = this.i + 1;
      while (s[end] !== ']') end += s[end] === '\\' ? 2 : 1;
      const source = s.slice(this.i, end + 1); this.i = end + 1;
      return { kind: 'set', source };
    }
    if (c === '^' || c === '$') { this.i++; return { kind: 'edge', source: c }; }
    if (c === '\\') {
      const m = /^\\(?:[pP]\{[^}]*\}|u\{[^}]*\}|u[dD][89abAB][0-9a-fA-F]{2}\\u[dD][c-fC-F][0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|c[A-Za-z]|k<[^>]*>|[1-9]\d*|[^])/u.exec(s.slice(this.i))!;
      this.i += m[0].length;
      if (/^\\[bB]$/.test(m[0])) return { kind: 'edge', source: m[0] };
      if (/^\\(?:k<|[1-9])/.test(m[0])) return { kind: 'seq', parts: [] };
      return { kind: 'set', source: m[0] };
    }
    const whole = String.fromCodePoint(s.codePointAt(this.i)!);
    this.i += whole.length;
    return { kind: 'set', source: whole };
  }
  private group(): Node {
    const m = /^\((?:\?(?::|<?[=!]|<[^>=!]+>))?/.exec(this.s.slice(this.i))!;
    this.i += m[0].length;
    const from = this.i, body = this.or(), source = this.s.slice(from, this.i);
    this.i++; // the closing bracket
    const look = /^\(\?(<?)([=!])$/.exec(m[0]);
    if (!look) return body;
    const node: Node = { kind: 'look', source, ahead: !look[1], not: look[2] === '!', body };
    if (/\)(?:[*+]|\{\d+,)/u.test(source)) this.inner.push(node);
    if (look[1] && look[2] === '=' && !oneChar(body)) this.inFront.push(node);
    return node;
  }
}

/** Whether a tree is always exactly one character (then a look can be answered from the character beside it). */
function oneChar(node: Node): boolean {
  if (node.kind === 'set') return true;
  if (node.kind === 'seq') return node.parts.length === 1 && oneChar(node.parts[0]!);
  return node.kind === 'or' && node.parts.every(oneChar);
}

/** The ways through with nothing read: conditions that must hold there (as a key) and how many ways, 2 meaning "more than one". */
type Ways = Map<string, number>;
interface Shape { empty: Ways; first: Map<number, Ways>; last: Map<number, Ways> }
const NONE: Ways = new Map([['', 1]]);
const joinKey = (a: string, b: string) => !a ? b : !b || a === b ? a : [...new Set([...a.split(' '), ...b.split(' ')])].sort().join(' ');
const times = (a: Ways, b: Ways): Ways => {
  const out: Ways = new Map();
  for (const [x, n] of a) for (const [y, m] of b) { const key = joinKey(x, y); out.set(key, Math.min(2, (out.get(key) ?? 0) + n * m)); }
  return out;
};
const plus = (into: Ways, more: Ways): void => { for (const [key, n] of more) into.set(key, Math.min(2, (into.get(key) ?? 0) + n)); };
const into = (map: Map<number, Ways>, at: number, ways: Ways): void => { if (!ways.size) return; const had = map.get(at); if (had) plus(had, ways); else map.set(at, new Map(ways)); };

export interface TwoReadings { /** What brings the reading to the round. */ head: string; /** The text with two readings; repeated, the time doubles. */ unit: string }

const SOME = ['a', 'b', 'z', 'A', 'Z', '_', '0', '5', '9', ' ', '\n', '\t', '\u3000', '-', '.', ',', '!', '?', ':', ';', '"', "'", '/', '\\', '(', ')', '<', '>', '，', '。', '！', '？', '、', '…', '（', '）', '～', '~', '·', '\u7a86', '\u9f98', 'ぬ', 'ヌ', '뷁', 'é', 'я', '\u{1f600}', '\ufe0f', '□'];

class Graph {
  readonly sources: string[] = [];
  readonly next: Map<number, Ways>[] = [];
  readonly conditions = new Map<string, (before: string | null, after: string | null) => boolean>();
  readonly shape: Shape;
  readonly letters: string[];
  private readonly holds: boolean[][];
  /** For each place and letter: where that letter leads. */
  private readonly after: [to: number, ways: Ways][][][];
  private readonly answered = new Map<string, boolean>();
  constructor(root: Node, private readonly flags: string, private readonly inline: readonly Node[]) {
    this.shape = this.build(root);
    const kinds = [...new Set(this.sources)], at = new Map(kinds.map((source, i) => [source, i]));
    const tests = kinds.map(source => new RegExp(`^(?:${source})$`, flags));
    const wanted = new Set(SOME);
    for (const source of [...kinds, ...this.conditions.keys()]) for (const c of source.replace(/\\(?:[pP]\{[^}]*\}|[dDwWsSbB])/gu, '').replace(/\\u\{?([0-9a-fA-F]{4,5})\}?/gu, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))) {
      wanted.add(c);
      if (flags.includes('i')) { wanted.add(c.toLowerCase()); wanted.add(c.toUpperCase()); }
    }
    // Characters no part of the pattern tells apart are one letter.
    const seen = new Map<string, string>(), conditions = [...this.conditions.values()];
    for (const c of wanted) {
      if ([...c].length !== 1) continue;
      const key = [...tests.map(t => t.test(c)), ...conditions.flatMap(ok => [ok(c, 'a'), ok('a', c), ok(c, ' '), ok(' ', c)])].map(Number).join('');
      if (!seen.has(key)) seen.set(key, c);
    }
    this.letters = [...seen.values()];
    const byKind = tests.map(t => this.letters.map(c => t.test(c)));
    this.holds = this.sources.map(source => byKind[at.get(source)!]!);
    this.after = this.next.map(on => this.letters.map((_, c) => [...on].filter(([to]) => this.holds[to]![c])));
  }
  private condition(key: string, ok: (before: string | null, after: string | null) => boolean): Shape {
    const name = key.replaceAll(' ', '\\x20');
    if (!this.conditions.has(name)) this.conditions.set(name, ok);
    return { empty: new Map([[name, 1]]), first: new Map(), last: new Map() };
  }
  private build(node: Node): Shape {
    switch (node.kind) {
      case 'set': {
        const at = this.sources.push(node.source) - 1;
        this.next.push(new Map());
        return { empty: new Map(), first: new Map([[at, NONE]]), last: new Map([[at, NONE]]) };
      }
      case 'edge': {
        const word = (c: string | null) => c !== null && /^\w$/.test(c), lines = this.flags.includes('m');
        if (node.source === '^') return this.condition('^', before => before === null || (lines && before === '\n'));
        if (node.source === '$') return this.condition('$', (_, after) => after === null || (lines && after === '\n'));
        return this.condition(node.source, (before, after) => (word(before) !== word(after)) === (node.source === '\\b'));
      }
      case 'look': {
        if (this.inline.includes(node)) return this.build(node.body);
        if (!oneChar(node.body)) return { empty: new Map(NONE), first: new Map(), last: new Map() };
        const test = new RegExp(`^(?:${node.source})$`, this.flags), { ahead, not } = node;
        return this.condition(`(?${ahead ? '' : '<'}${not ? '!' : '='}${node.source})`, (before, after) => { const c = ahead ? after : before; return (c !== null && test.test(c)) !== not; });
      }
      case 'seq': return node.parts.reduce<Shape>((a, part) => this.then(a, this.build(part)), { empty: new Map(NONE), first: new Map(), last: new Map() });
      case 'or': {
        const out: Shape = { empty: new Map(), first: new Map(), last: new Map() };
        for (const part of node.parts) {
          const s = this.build(part);
          plus(out.empty, s.empty);
          for (const [at, ways] of s.first) into(out.first, at, ways);
          for (const [at, ways] of s.last) into(out.last, at, ways);
        }
        return out;
      }
      case 'repeat': {
        // A round that reads nothing is not made (as the engine has it), past the ones that must be there.
        const maybe = (s: Shape): Shape => ({ ...s, empty: new Map(NONE) });
        if (node.max > COUNTED_UP_TO) {
          // The rounds that must be there come first, each laid out; the last of them, or the only one, is the one that repeats.
          let before: Shape = { empty: new Map(NONE), first: new Map(), last: new Map() };
          for (let i = 1; i < Math.min(node.min, COUNTED_UP_TO); i++) before = this.then(before, this.build(node.body));
          const s = this.build(node.body);
          this.link(s.last, s.first, NONE);
          return this.then(before, node.min > 0 ? s : maybe(s));
        }
        let out: Shape = { empty: new Map(NONE), first: new Map(), last: new Map() };
        const optional = (left: number): Shape => {
          const s = this.build(node.body);
          return maybe(left > 1 ? this.then(s, optional(left - 1)) : s);
        };
        for (let i = 0; i < node.min; i++) out = this.then(out, this.build(node.body));
        return node.max > node.min ? this.then(out, optional(node.max - node.min)) : out;
      }
    }
  }
  private link(last: Map<number, Ways>, first: Map<number, Ways>, between: Ways): void {
    for (const [a, x] of last) for (const [b, y] of first) into(this.next[a]!, b, times(times(x, between), y));
  }
  private then(a: Shape, b: Shape): Shape {
    this.link(a.last, b.first, NONE);
    const first = new Map([...a.first].map(([at, ways]) => [at, new Map(ways)])), last = new Map([...b.last].map(([at, ways]) => [at, new Map(ways)]));
    if (a.empty.size) for (const [at, ways] of b.first) into(first, at, times(a.empty, ways));
    if (b.empty.size) for (const [at, ways] of a.last) into(last, at, times(ways, b.empty));
    return { empty: times(a.empty, b.empty), first, last };
  }
  /** How many ways lead on (0, 1, 2 for more) when `before` was just read and `after` comes. */
  count(ways: Ways, before: number, after: number): number {
    let n = 0;
    for (const [key, times] of ways) {
      if (key) {
        const ask = `${before} ${after} ${key}`;
        let ok = this.answered.get(ask);
        if (ok === undefined) this.answered.set(ask, ok = key.split(' ').every(name => this.conditions.get(name)!(before < 0 ? null : this.letters[before]!, this.letters[after]!)));
        if (!ok) continue;
      }
      n += times;
    }
    return Math.min(2, n);
  }
  readonly matches = (at: number, letter: number): boolean => this.holds[at]![letter]!;

  /** Strongly connected parts that go round. */
  rounds(): number[][] {
    const index = new Map<number, number>(), low: number[] = [], stack: number[] = [], on = new Set<number>(), out: number[][] = [];
    const visit = (root: number): void => {
      const work: { v: number; rest: number[] }[] = [];
      const open = (v: number) => { index.set(v, index.size); low[v] = index.get(v)!; stack.push(v); on.add(v); work.push({ v, rest: [...this.next[v]!.keys()] }); };
      open(root);
      while (work.length) {
        const top = work.at(-1)!, w = top.rest.pop();
        if (w === undefined) {
          work.pop();
          const v = top.v;
          if (work.length) low[work.at(-1)!.v] = Math.min(low[work.at(-1)!.v]!, low[v]!);
          if (low[v] === index.get(v)) {
            const part: number[] = [];
            for (;;) { const x = stack.pop()!; on.delete(x); part.push(x); if (x === v) break; }
            if (part.length > 1 || this.next[v]!.has(v)) out.push(part);
          }
        } else if (!index.has(w)) open(w);
        else if (on.has(w)) low[top.v] = Math.min(low[top.v]!, index.get(w)!);
      }
    };
    for (let v = 0; v < this.next.length; v++) if (!index.has(v)) visit(v);
    return out;
  }

  /** The shortest text from any start to a place where `done`, inside `within` (all when absent). */
  walk(starts: readonly [at: number, letter: number, text: string][], done: (at: number) => boolean, within?: ReadonlySet<number>): { text: string; letter: number } | null {
    const seen = new Set(starts.map(([at, letter]) => at * 4096 + letter)), queue = [...starts];
    for (let i = 0; i < queue.length; i++) {
      const [at, letter, text] = queue[i]!;
      if (done(at)) return { text, letter };
      for (let c = 0; c < this.letters.length; c++) for (const [to, ways] of this.after[at]![c]!) {
        if ((within && !within.has(to)) || seen.has(to * 4096 + c) || !this.count(ways, letter, c)) continue;
        seen.add(to * 4096 + c); queue.push([to, c, text + this.letters[c]!]);
      }
    }
    return null;
  }

  /** Every round with two readings: a text that leads there and the text of the round. From at most `most` places of each round, three texts each. */
  *twoReadings(most: number): Generator<TwoReadings> {
    for (const round of this.rounds()) {
      const within = new Set(round);
      let found = 0;
      for (const p of round) {
        if (found >= most) break;
        const units = this.parted(p, within);
        if (!units.length) continue;
        const starts: [number, number, string][] = [];
        for (const [at, ways] of this.shape.first) for (let c = 0; c < this.letters.length; c++) if (this.matches(at, c)) {
          // At the very start, or behind any character that is allowed there.
          const before = this.count(ways, -1, c) ? '' : this.letters.find((_, b) => this.count(ways, b, c));
          if (before !== undefined) starts.push([at, c, before + this.letters[c]!]);
        }
        const head = this.walk(starts, at => at === p);
        if (head) { for (const unit of units) yield { head: head.text, unit }; found++; }
      }
    }
  }

  /** From p, two readers of the same text that part and meet again, and the way back to p: the text of one round, up to three of them. */
  private parted(p: number, within: ReadonlySet<number>): string[] {
    const units = new Set<string>(), size = this.next.length, seen = new Set<number>(), queue: { a: number; b: number; c: number; text: string }[] = [];
    const met = (at: number, c: number, text: string): void => {
      const rest = at === p ? { text: '' } : this.walk([[at, c, '']], x => x === p, within);
      if (rest) units.add(text + rest.text);
    };
    const step = (a: number, b: number, before: number, text: string): void => {
      for (let c = 0; c < this.letters.length; c++) {
        for (const [x, waysA] of this.after[a]![c]!) {
          const n = within.has(x) ? this.count(waysA, before, c) : 0;
          if (n) for (const [y, waysB] of this.after[b]![c]!) {
            if (!within.has(y) || (a === b && y < x) || !this.count(waysB, before, c)) continue;
            if (a === b && x === y) {
              if (n > 1) met(x, c, text + this.letters[c]!);
              continue; // still one reader; p itself is tried for every place of the round
            }
            if (x === y) { met(x, c, text + this.letters[c]!); continue; }
            const key = (Math.min(x, y) * size + Math.max(x, y)) * 256 + c;
            if (seen.has(key)) continue;
            seen.add(key);
            queue.push({ a: x, b: y, c, text: text + this.letters[c]! });
          }
        }
      }
    };
    for (let before = 0; before < this.letters.length; before++) if (this.matches(p, before)) { step(p, p, before, ''); if (!this.conditions.size) break; }
    for (let i = 0; i < queue.length && units.size < 3; i++) { const { a, b, c, text } = queue[i]!; step(a, b, c, text); }
    return [...units].slice(0, 3);
  }
}

/** Every stretch of text this pattern can read in two ways and then repeat; none when each has one reading. Throws on syntax it does not know. */
export function* twoReadings(source: string, flags = 'u', most = 24): Generator<TwoReadings> {
  const reader = new Reader(source), whole = reader.all(), plain = flags.replace(/[gy]/gu, '');
  for (const inline of [[], ...(reader.inFront.length ? [reader.inFront] : []), ...reader.inner.map(node => [node])]) yield* new Graph(whole, plain, inline).twoReadings(most);
}

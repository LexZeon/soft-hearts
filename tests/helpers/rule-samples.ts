// Sentences made out of a rule's own source: a walk through it that takes a way at random wherever it may (docs/claude/2026-12-27-rules-speed.md). Used
// to prove that shared/foundation/word-needs.ts never leaves out a rule that would match: a rule is matched most easily by what it was written for.
// Written apart from the reader it checks. A sample need not match (a look-around may forbid it); the caller asks the rule.

export type Random = () => number;
/** The same row of numbers for the same seed. */
export function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => { state = (state + 0x6D2B79F5) >>> 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296; };
}
export const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

const COMMON = [...'我你他死想的了不真好 ，。？!.,\'-_\n\t1295abciktsz去年笑累药かなをたいアñÀß😂😀']; // something for [^…], \w, \p{…}, .
const MEMBERS = new Map<string, readonly string[]>();
/** Characters that one piece of a rule (a class, an escape) takes. */
function membersOf(piece: string, flags: string): readonly string[] {
  const key = `${flags}/${piece}`;
  let found = MEMBERS.get(key);
  if (!found) {
    const one = new RegExp(`^${piece}$`, flags.replace(/[gy]/g, ''));
    MEMBERS.set(key, found = [...new Set([...COMMON, ...piece, ...piece.toUpperCase()])].filter(char => one.test(char)));
  }
  return found;
}

export function sampleOf(rule: RegExp, random: Random): string {
  const source = rule.source, flags = rule.flags, unicode = rule.unicode;
  let at = 0;
  const branches = (): string => {
    const all = [branch()];
    while (source[at] === '|') { at++; all.push(branch()); }
    return pick(random, all);
  };
  const repeat = (make: () => string): string => {
    // The piece is read again for each time it is said, so that each may go another way.
    const from = at;
    let once = make();
    const after = at, counted = /^\{(\d+)(,?)(\d*)\}/.exec(source.slice(at));
    let least = 1, most = 1;
    if (source[at] === '*') { at++; least = 0; most = 3; } else if (source[at] === '+') { at++; most = 3; } else if (source[at] === '?') { at++; least = 0; } else if (counted) {
      at += counted[0].length; least = Number(counted[1]); most = !counted[2] ? least : counted[3] ? Number(counted[3]) : least + 2;
    }
    if (at !== after && source[at] === '?') at++;
    const end = at, times = least + Math.floor(random() * (Math.min(most, least + 3) - least + 1));
    if (!times) return '';
    for (let i = 1; i < times; i++) { at = from; once += make(); }
    at = end;
    return once;
  };
  const atom = (): string => {
    if (source.startsWith('(?!', at) || source.startsWith('(?<!', at)) { at += source[at + 2] === '!' ? 3 : 4; branches(); at++; return ''; }
    if (source.startsWith('(?=', at) || source.startsWith('(?<=', at)) {
      const back = source[at + 2] === '<';
      at += back ? 4 : 3;
      const said = branches();
      at++;
      return back || source[at] === undefined || source[at] === ')' || source[at] === '|' || random() < 0.5 ? said : '';
    }
    if (source[at] === '(') {
      at += source.startsWith('(?:', at) ? 3 : source.startsWith('(?<', at) ? source.indexOf('>', at) + 1 - at : 1;
      const said = branches();
      at++;
      return said;
    }
    const from = at;
    if (source[at] === '[') { at++; if (source[at] === '^') at++; while (source[at] !== ']') at += source[at] === '\\' ? 2 : 1; at++; } else if (source[at] === '\\') {
      at += 2;
      if (/[pP]/.test(source[at - 1]!) && unicode) at = source.indexOf('}', at) + 1;
      else if (source[at - 1] === 'u') at = source[at] === '{' && unicode ? source.indexOf('}', at) + 1 : at + 4;
      else if (source[at - 1] === 'x') at += 2;
      else if (/[bB]/.test(source[at - 1]!)) return random() < 0.3 ? ' ' : '';
      else if (/[1-9]/.test(source[at - 1]!)) return '';
    } else if (source[at] === '^' || source[at] === '$') { at++; return random() < 0.1 ? '\n' : ''; } else {
      const char = unicode ? String.fromCodePoint(source.codePointAt(at)!) : source[at]!;
      at += char.length;
      if (char !== '.') return rule.ignoreCase && random() < 0.3 ? char.toUpperCase() : char;
    }
    const members = membersOf(source.slice(from, at), flags);
    return members.length ? pick(random, members) : '';
  };
  const branch = (): string => {
    let said = '';
    while (at < source.length && source[at] !== '|' && source[at] !== ')') said += repeat(atom);
    return said;
  };
  return branches();
}

/** Every RegExp whose needs are worked out while `run` runs (word-needs.ts keeps them in a WeakMap, which cannot be listed). */
export function rulesAskedDuring(run: () => void): Set<RegExp> {
  const rules = new Set<RegExp>(), set = WeakMap.prototype.set;
  WeakMap.prototype.set = function (this: WeakMap<WeakKey, unknown>, key: WeakKey, value: unknown) { if (key instanceof RegExp) rules.add(key); return set.call(this, key, value) as never; };
  try { run(); } finally { WeakMap.prototype.set = set; }
  return rules;
}

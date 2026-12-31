// Every regular expression of the app that would hold it when a few words are repeated: "他刚刚刚刚刚刚…" fewer than 100 characters long kept the main
// process busy for minutes, and with it her and every window (2026-12-26, docs/claude/2026-12-26-slowwords.md).
//
//   node node_modules/tsx/dist/cli.mjs scripts/dev/slow-patterns.mts               the check the guard test makes (tests/slow-patterns.test.ts)
//   … scripts/dev/slow-patterns.mts --all                                         also the ones with two readings that never hold (nothing after them can fail)
//   … scripts/dev/slow-patterns.mts --stretch <seconds each> [seed] [part/of]     random stretches with the pattern's own words: slow, finds what the first cannot
//
// A pattern is slow when one stretch of text has two readings (two-readings.mts works that out without a clock) and the engine, given that stretch over
// and over, takes many times as long for a few more repeats. To mend it give every stretch one reading: drop the words that others make up together
// ("刚刚" beside "刚"), keep the "any character" part in one place only. Where that cannot be done, limit how often it may repeat and say why that is enough.
// One that is fine as it is says so on its line or the line above: `// slow-ok: reason`.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { twoReadings } from './two-readings.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export interface Pattern { source: string; flags: string; /** file:line */ at: string }
export interface Slow extends Pattern { head: string; unit: string; tail: string; /** How often the stretch was repeated, and the time of that and of four more. */ repeats: number; ms: number; moreMs: number }

/** Only a repeated group can have two readings of one stretch. */
export const repeatsAGroup = (source: string): boolean => /\)(?:[*+]|\{\d+,)/u.test(source);
/** Unknown parts of a pattern (a name put in while the app runs) stand as this letter. */
const UNKNOWN = 'x';

// ---- where the patterns are ----

class Sources {
  private readonly parsed = new Map<string, ts.SourceFile>();
  constructor(readonly root: string) {}
  files(): string[] {
    return ['electron', 'shared', 'src'].flatMap(dir => (readdirSync(path.join(this.root, dir), { recursive: true }) as string[])
      .filter(file => /\.ts$/u.test(file) && !/\.d\.ts$/u.test(file)).map(file => `${dir}/${file.replaceAll('\\', '/')}`)).sort();
  }
  file(name: string): ts.SourceFile {
    let s = this.parsed.get(name);
    if (!s) this.parsed.set(name, s = ts.createSourceFile(name, readFileSync(path.join(this.root, name), 'utf8'), ts.ScriptTarget.Latest, true));
    return s;
  }
  private declared(name: string, s: ts.SourceFile): { value: ts.Expression; in: ts.SourceFile } | null {
    let found: ts.Expression | undefined, from: string | undefined, original = name;
    const walk = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) found ??= n.initializer;
      if (ts.isImportDeclaration(n) && n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings)) for (const e of n.importClause.namedBindings.elements)
        if (e.name.text === name) { from = (n.moduleSpecifier as ts.StringLiteral).text; original = (e.propertyName ?? e.name).text; }
      ts.forEachChild(n, walk);
    };
    walk(s);
    if (found) return { value: found, in: s };
    if (!from?.startsWith('.')) return null;
    const at = path.posix.join(path.posix.dirname(s.fileName), from);
    for (const file of [`${at}.ts`, `${at}/index.ts`]) try { return this.declared(original, this.file(file)); } catch { /* the other one */ }
    return null;
  }
  /** The text of a constant expression; UNKNOWN for what only exists while the app runs. */
  text(n: ts.Expression | undefined, s: ts.SourceFile, depth = 0): string {
    if (!n || depth > 12) return UNKNOWN;
    const sub = (e: ts.Expression | undefined, where = s) => this.text(e, where, depth + 1);
    if (ts.isStringLiteralLike(n)) return n.text;
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isNonNullExpression(n)) return sub(n.expression);
    if (ts.isTemplateExpression(n)) return n.head.text + n.templateSpans.map(span => sub(span.expression) + span.literal.text).join('');
    if (ts.isTaggedTemplateExpression(n) && n.tag.getText() === 'String.raw') {
      const raw = (part: ts.TemplateLiteralLikeNode) => part.getText().replace(/^[`}]|(?:`|\$\{)$/gu, '');
      return ts.isTemplateExpression(n.template) ? raw(n.template.head) + n.template.templateSpans.map(span => sub(span.expression) + raw(span.literal)).join('') : raw(n.template);
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) return sub(n.left) + sub(n.right);
    if (ts.isIdentifier(n)) { const d = this.declared(n.text, s); return d ? sub(d.value, d.in) : UNKNOWN; }
    if (ts.isRegularExpressionLiteral(n)) return n.text.slice(1, n.text.lastIndexOf('/'));
    if (ts.isNewExpression(n) && n.expression.getText() === 'RegExp') return sub(n.arguments?.[0]);
    if (ts.isPropertyAccessExpression(n) && n.name.text === 'source') return sub(n.expression);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'join') {
      let list: ts.Expression = n.expression.expression, where = s;
      if (ts.isIdentifier(list)) { const d = this.declared(list.text, s); if (d) { list = d.value; where = d.in; } }
      while (ts.isAsExpression(list) || ts.isParenthesizedExpression(list)) list = list.expression;
      if (ts.isArrayLiteralExpression(list)) return list.elements.map(e => sub(e, where)).join(n.arguments.length ? sub(n.arguments[0]) : ',');
    }
    return UNKNOWN;
  }
}

/** Modules that build patterns while they load can be loaded here: shared ones, and host and page ones that do not need the app around them. */
const loadable = (file: string, s: ts.SourceFile): boolean => /\bRegExp\(/u.test(s.text) && !/from 'electron'/u.test(s.text) && !/^src\/(?:main|unbound\/main)\.ts$/u.test(file);

/** Every pattern written in the source or built from constants. `missed`: modules that did not load (their built patterns are read from the source). */
export async function collectPatterns(root = ROOT): Promise<{ patterns: Pattern[]; missed: string[] }> {
  const sources = new Sources(root), found = new Map<string, Pattern>(), missed: string[] = [], builtAt = new Set<string>();
  const add = (source: string, flags: string, at: string): void => { const key = `${source}/${flags}`; if (!found.has(key)) found.set(key, { source, flags, at }); };
  const files = sources.files(), sites: { at: string; node: ts.NewExpression | ts.CallExpression; s: ts.SourceFile }[] = [];
  for (const file of files) {
    const s = sources.file(file), line = (n: ts.Node) => `${file}:${s.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    const walk = (n: ts.Node): void => {
      if (ts.isRegularExpressionLiteral(n)) { const end = n.text.lastIndexOf('/'); add(n.text.slice(1, end), n.text.slice(end + 1), line(n)); }
      if ((ts.isNewExpression(n) || ts.isCallExpression(n)) && n.expression.getText() === 'RegExp') sites.push({ at: line(n), node: n, s });
      ts.forEachChild(n, walk);
    };
    walk(s);
  }
  const real = globalThis.RegExp;
  let now = '';
  const seen = (made: RegExp): RegExp => {
    if (repeatsAGroup(made.source)) {
      // The mapped line of the call: a stack line of a module of the app.
      const at = /(?:electron|shared|src)\/[\w./-]+\.ts:\d+/u.exec((new Error().stack ?? '').replaceAll('\\', '/').split('\n').filter(l => !l.includes('slow-patterns')).join('\n'))?.[0] ?? now;
      builtAt.add(at);
      add(made.source, made.flags, at);
    }
    return made;
  };
  globalThis.RegExp = new Proxy(real, { construct: (t, a) => seen(Reflect.construct(t, a) as RegExp), apply: (t, self, a) => seen(Reflect.apply(t, self, a) as RegExp) });
  try {
    for (const file of files) if (loadable(file, sources.file(file))) { now = file; try { await import(pathToFileURL(path.join(root, file)).href); } catch { missed.push(file); } }
  } finally { globalThis.RegExp = real; }
  // What is only built when it is used, or in a module that did not load: read from the source.
  for (const { at, node, s } of sites) if (!builtAt.has(at)) {
    const flags = node.arguments && node.arguments.length > 1 ? sources.text(node.arguments[1], s) : '';
    add(sources.text(node.arguments?.[0], s), /^[dgimsuy]*$/u.test(flags) ? flags : 'u', at);
  }
  return { patterns: [...found.values()].filter(p => repeatsAGroup(p.source)), missed };
}

/** Whether the line of a pattern, or the one above, says why it is fine. */
export function saidFine(at: string, root = ROOT): boolean {
  const [, file, line] = /^(.*):(\d+)$/u.exec(at) ?? [];
  if (!file) return false;
  const lines = readFileSync(path.join(root, file), 'utf8').split('\n'), n = Number(line) - 1;
  return [lines[n], lines[n - 1]].some(text => /\/\/ slow-ok: \S/u.test(text ?? ''));
}

// ---- trying a stretch on the engine ----

/** One reading, ended after `wall` ms: the processor time this thread used for it. Time in which other programs had the processor is not in it. */
function reading(pattern: RegExp, text: string, wall: number): { ms: number; ended: boolean } {
  const before = process.threadCpuUsage();
  let ended = true;
  try { vm.runInNewContext('pattern.exec(text)', { pattern, text }, { timeout: Math.ceil(wall) }); } catch { ended = false; }
  const used = process.threadCpuUsage(before);
  return { ms: (used.user + used.system) / 1000, ended };
}

/** Enough for the processor clock, which goes in steps of 16 ms on Windows. */
const MEASURED_MS = 45;
/** Four repeats more: 16 times as long when each doubles the time. One that grows with a power of the length stays below this. */
const FOUR = 4, TIMES_FOR_FOUR = 10;
/**
 * Whether the time doubles with every repeat: from where it can be measured, four repeats more take many times as long. A ratio of processor times, so
 * it is the same on a busy computer (timed by the wall clock, two harmless patterns were called slow while other tests ran).
 */
export function doubles(source: string, flags: string, head: string, unit: string, tail: string): { repeats: number; ms: number; moreMs: number } | null {
  const pattern = new RegExp(source, flags.replace(/[gy]/gu, '')), text = (n: number) => head + unit.repeat(n) + tail;
  for (let n = 4; n <= 44; n++) {
    const began = performance.now();
    pattern.exec(text(n));
    if (performance.now() - began < MEASURED_MS) continue;
    const { ms } = reading(pattern, text(n), 60_000);
    if (ms < MEASURED_MS) continue; // other programs had the processor
    for (let wall = ms * TIMES_FOR_FOUR * 1.2; ; wall *= 2) {
      const more = reading(pattern, text(n + FOUR), wall);
      if (more.ms >= ms * TIMES_FOR_FOUR) return { repeats: n, ms, moreMs: more.ms };
      if (more.ended || wall > 60_000) return null;
    }
  }
  return null;
}

/** A pattern that holds the app, with the text that does it; 'two' when it has two readings but nothing makes it try them all; null when each stretch has one. */
export function look({ source, flags, at }: Pattern): Slow | 'two' | null {
  let two = false;
  for (const { head, unit } of twoReadings(source, flags)) for (const tail of ['', '□', 'x', '\n', '。', unit[0]!, ...(unit.length > 2 ? [unit.slice(0, -1)] : [])]) {
    two = true;
    const slow = doubles(source, flags, head, unit, tail);
    if (slow) return { source, flags, at, head, unit, tail, ...slow };
  }
  return two ? 'two' : null;
}

export const told = (p: Slow): string => `${p.at}  ${JSON.stringify(p.head)} + ${JSON.stringify(p.unit)} x${p.repeats} + ${JSON.stringify(p.tail)}: ${p.ms.toFixed(0)} ms, four more over ${p.moreMs.toFixed(0)} ms  /${p.source.slice(0, 100)}/`;

// ---- random stretches ----

/** The words of a pattern in random rows, for `seconds`: a second way to look, that knows nothing of how the pattern is built. */
export function stretch({ source, flags, at }: Pattern, seconds: number, random: () => number): Slow | null {
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(random() * a.length)]!;
  const zh = source.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{1,4}/gu) ?? [];
  const en = source.replace(/\\[bsdwpSDW](?:\{[^}]*\})?/gu, ' ').match(/[a-z][a-z']*(?: [a-z']+){0,3}/giu) ?? [];
  const marks = ['1', '12', ' ', 'a', 'A', '-', '.', ',', '，', '/', '*', '_', '<', '>', '"', '（', '）', '\n', '你', ...(source.match(/[^\p{L}\p{N}\s\\()[\]{}?*+|^$]/gu) ?? [])];
  const own = [...zh, ...zh.flatMap(word => [...word]), ...en], end = performance.now() + seconds * 1000;
  while (performance.now() < end) {
    const one = () => own.length && random() < 0.7 ? pick(own) : pick(marks), gap = en.length > zh.length && random() < 0.6 ? ' ' : '';
    const unit = Array.from({ length: 1 + Math.floor(random() * 3) }, one).join(gap) + gap, head = random() < 0.3 ? '' : one() + gap, tail = pick(['', 'x', '□', one()]);
    const slow = doubles(source, flags, head, unit, tail);
    if (slow) return { source, flags, at, head, unit, tail, ...slow };
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), random = args.indexOf('--stretch'), all = args.includes('--all');
  const { patterns, missed } = await collectPatterns();
  const [part, of] = (random >= 0 ? args[random + 3] ?? '1/1' : '1/1').split('/').map(Number) as [number, number];
  let seed = Number(args[random + 2] ?? 1) || 1, bad = 0;
  const next = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  console.log(`${patterns.length} patterns with a repeated group; ${missed.length} modules read from the source only${missed.length ? `: ${missed.join(', ')}` : ''}`);
  for (const p of patterns.filter((_, i) => i % of === part - 1)) {
    const slow = random >= 0 ? stretch(p, Number(args[random + 1] ?? 1), next) : look(p);
    if (slow === 'two') { if (all) console.log(`two readings, never slow  ${p.at}  /${p.source.slice(0, 120)}/`); continue; }
    if (!slow) continue;
    const fine = saidFine(p.at);
    if (!fine) bad++;
    console.log(`${fine ? 'said fine' : 'SLOW'}  ${told(slow)}`);
  }
  console.log(bad ? `${bad} slow` : 'none slow');
  process.exit(bad ? 1 : 0);
}

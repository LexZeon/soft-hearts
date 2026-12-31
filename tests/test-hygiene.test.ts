/**
 * Tests that cannot take the machine (2026-11-20): a failing assert.deepEqual prints a diff of both sides, and a model's expression binds
 * hold three.js meshes (geometry, skeleton, materials, parents: a graph of millions of values). One such failing compare in
 * tests/vrm-native-load.test.ts grew its process to 32 GB while the user was using the computer. Binds are compared as numbers (index,
 * weight, `bind.mesh === …`); this check refuses a test file that compares a bind list or a bind's mesh as an object.
 * scripts/dev/test-all.mjs adds a 4 GB V8 heap cap, but that did NOT stop this case (46 GB with the cap: the memory is outside the heap),
 * so this check is the guard.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname);
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(path.join(dir, entry.name))
  : /\.(ts|mjs)$/.test(entry.name) ? [path.join(dir, entry.name)] : []);

/** An equality assert whose first argument is a raw bind list (…expression(…), …faceShape(…) not mapped to plain values). */
const RAW_BINDS = new RegExp(String.raw`assert\.(?:deepEqual|deepStrictEqual|equal|strictEqual)\(\s*[\w.!?\[\]]+\.(?:expression|expressionNamed|faceShape)!?\([^()]*\)\s*,`);
/** A bind's mesh (a three.js object) as a compared value inside an equality assert. */
const MESH_VALUE = new RegExp(String.raw`assert\.(?:deepEqual|deepStrictEqual)\(.*\bbind\.mesh\b(?!\s*[=!]==)`);

export function offending(text: string): string[] {
  return text.split('\n').filter(line => RAW_BINDS.test(line) || MESH_VALUE.test(line));
}

test('the check catches a raw bind list and a mesh inside deepEqual, and lets numbers through', () => {
  const call = (inner: string) => `  assert.deepEqual(${inner}, []);`;
  assert.equal(offending(call("model.expression('jitome')")).length, 1);
  assert.equal(offending(call("body.model.faceShape!('cheekPuff')")).length, 1);
  assert.equal(offending(call("loaded.expression('blink').map(bind => [bind.mesh, bind.index])")).length, 1);
  assert.equal(offending(call("model.expression('jitome').map(bind => [bind.index, bind.weight])")).length, 0);
  assert.equal(offending(call("loaded.expression('blink').map(bind => [bind.mesh === mesh, bind.index])")).length, 0);
});

test('no test compares three.js objects through a failing-diff path', () => {
  const self = path.resolve(import.meta.filename);
  const found = files(root).filter(file => path.resolve(file) !== self).flatMap(file => offending(readFileSync(file, 'utf8')).map(line => `${path.relative(root, file)}: ${line.trim()}`));
  assert.deepEqual(found, [], 'compare binds as numbers (index, weight, bind.mesh === …)');
});

/**
 * Waiting limits (2026-12-22, widened 2026-12-24): the whole machine stood still for about 10 and about 20 seconds during one full suite (tests that take 0.1 s took 10 to 20 s),
 * and a wait that gave up after 10 s failed although nothing was wrong. A limit on a wait only ends a real hang, so it costs nothing to be long: one minute or more.
 * Best: tests/helpers/until.ts (until, within). A counted loop (400 turns of 5 ms) is no limit at all: on a busy machine each turn takes longer.
 * A wait that has to be short (it shows that something does NOT happen, the timeout itself is under test, a process that must be gone before it
 * would end by itself) says why on its own line: `// short-wait-ok: reason`. Counted turns of setImmediate are not time and are not looked at.
 */
const LEAST_WAIT_MS = 60_000;
const number = (text: string) => Number(text.replaceAll('_', ''));
const WAITS = [
  /^\s*(?:export )?(?:async function|const) (?:until|untilReal|waitFor)\b.*?\bms = ([0-9_]+)/, // a waiting helper's default
  /\b(?:until|end|stop|deadline) = (?:Date|performance)\.now\(\) \+ ([0-9_]+)(?![0-9_]| \*)/, // a wait written out in place
  /\b(?:test|it)\(.*\{\s*timeout:\s*([0-9_]+)\s*\}/, // a test's own limit
  /\b(?:for|while) \(.*(?:Date|performance)\.now\(\) - [\w.]+ < ([0-9_]+)(?![0-9_]| \*)/, // a loop that stops after so long
  /setTimeout\(\s*(?:\(\)\s*=>\s*)?(?:reject|fail|resolve\(['"](?:hung|stuck)).*?,\s*([0-9_]+)\)/, // a race against "it hung"
];
/** How long one turn of a waiting loop sleeps: written on the line, or in the sleeping helper of the same file. null: the turn is not timed. */
function turnMs(turn: string, text: string): number | null {
  const direct = /setTimeout\(\s*[\w$]+\s*,\s*([0-9_]+)\s*\)/.exec(turn);
  if (direct) return number(direct[1]!);
  const call = /await (wait|tick|settle|sleep|delay|pause)\(\s*([0-9_]*)\s*\)/.exec(turn);
  if (!call) return null;
  const helper = new RegExp(`(?:const|function) ${call[1]}\\b.*setTimeout\\(\\s*[\\w$]+\\s*(?:,\\s*([\\w$]+))?`).exec(text);
  if (!helper) return null;
  if (call[2]) return number(call[2]);
  const inside = helper[1] ?? '0', preset = new RegExp(`\\b${inside} = ([0-9_]+)`).exec(helper[0]);
  return /^[0-9_]+$/.test(inside) ? number(inside) : preset ? number(preset[1]!) : null;
}
/** A loop that waits for something by counting: `i < 400 && !done`, or `waited < 3000; waited += 20`. */
function countedShort(lines: string[], at: number, text: string): boolean {
  const head = /\bfor \(.*?\b(?:let|var) (\w+) = 0\b.*?; (.*?); \1(\+\+| \+= ([0-9_]+))\)(.*)$/.exec(lines[at]!);
  if (!head) return false;
  const [, counter, condition, , step, rest] = head;
  const limit = new RegExp(`\\b${counter} < ([0-9_]+)`).exec(condition!);
  const turn = rest!.trim() === '{' ? lines.slice(at + 1, at + 4).join('\n') : rest!;
  if (!limit || !(/&&|\|\|/.test(condition!) || /\b(?:break|return)\b/.test(turn))) return false;
  const ms = turnMs(turn, text);
  return ms !== null && number(limit[1]!) / (step ? number(step) : 1) * ms < LEAST_WAIT_MS;
}
export function shortWaits(text: string): string[] {
  const lines = text.split('\n');
  return lines.filter((line, at) => !/short-wait-ok: \S/.test(line)
    && (countedShort(lines, at, text) || WAITS.some(wait => { const found = wait.exec(line); return found !== null && number(found[1]!) < LEAST_WAIT_MS; })));
}

test('the check catches a wait that gives up early, and leaves long ones and clocks that are not waits alone', () => {
  const sleep = 'await new Promise(resolve => setTimeout(resolve, 5));';
  for (const line of ['async function until(check: () => boolean, ms = 3_000): Promise<void> {', '    const end = Date.now() + 10_000;', "test('she answers', { timeout: 4000 }, async () => {",
    '  const end = performance.now() + 2000; while (!check()) {}', `  for (let i = 0; i < 400 && !done(); i++) ${sleep}`, `  for (let i = 0; i < 200; i++) { if (check()) return; ${sleep} }`,
    `  for (let waited = 0; !spoken.length && waited < 2000; waited += 10) ${sleep}`, `const wait = (ms = 5) => new Promise(r => setTimeout(r, ms));\n  for (let i = 0; i < 400 && pending.size; i++) await wait();`,
    '  for (const started = Date.now(); !host.error && Date.now() - started < 10_000;) await pause();', "  await Promise.race([work, new Promise((_, reject) => setTimeout(() => reject(new Error('hung')), 400))]);",
    '    const end = Date.now() + 2_000; // short-wait-ok:']) assert.equal(shortWaits(line).length, 1, line);
  for (const line of ['async function until(check: () => boolean, ms = 60_000): Promise<void> {', '    const end = Date.now() + 90_000;', "test('she answers', { timeout: 120_000 }, async () => {",
    '  world.typingUntil = Date.now() + 5_000;', '  const later = Date.now() + 2_000;', '  await until(() => gone(child), 30_000);', `  for (let i = 0; i < 12_000 && !done(); i++) ${sleep}`,
    `  for (let i = 0; i < 6; i++) ${sleep}`, '  for (let i = 0; i < 400 && !done(); i++) await new Promise(resolve => setImmediate(resolve));',
    '    const end = Date.now() + 2_000; // short-wait-ok: nothing may arrive in this time']) assert.equal(shortWaits(line).length, 0, line);
});

/** Short waits that were there on 2026-12-24 and stay, per file. This list may only get shorter; a new one says why on its line instead. */
const LEFT: Record<string, number> = {
  'fixtures/control-window-harness.ts': 1, // waits for the bin tile to click it; the panel's mount stops waiting after 150 ms anyway (other inits never end)
};

test('no wait in the tests gives up before a minute', () => {
  const self = path.resolve(import.meta.filename);
  const found = new Map<string, string[]>();
  for (const file of files(root)) {
    if (path.resolve(file) === self) continue;
    const short = shortWaits(readFileSync(file, 'utf8')).map(line => line.trim().slice(0, 140));
    if (short.length) found.set(path.relative(root, file).replaceAll('\\', '/'), short);
  }
  const more = [...found].filter(([file, short]) => short.length > (LEFT[file] ?? 0)).flatMap(([file, short]) => short.map(line => `${file}: ${line}`));
  assert.deepEqual(more, [], 'a waiting limit only ends a hang: wait with tests/helpers/until.ts, or say why on the line (// short-wait-ok: reason)');
  assert.deepEqual(Object.entries(LEFT).filter(([file, count]) => (found.get(file)?.length ?? 0) < count), [], 'fewer short waits than listed: lower the list');
});

/**
 * No "it must be fast" by the clock (2026-12-24): `assert.ok(Date.now() - started < 50)` measures the machine's load as much as the code, so it
 * goes red on a busy machine and says little when it is green. Judge by order (it answered without a promise, or before the timer was ticked),
 * by counts, or on a mocked clock (tests/helpers/no-clock.ts); how fast something is goes to scripts/dev/speed.ts (量基线).
 * A lower bound (it did wait) is not looked at: load only makes it longer. An upper bound that has to read the clock says why on its line:
 * `// clock-ok: reason`.
 */
const CLOCK = String.raw`(?:(?:Date|performance)\.now\(\)|process\.hrtime(?:\.bigint)?\([^()]*\))`;
const SPENT = new RegExp(CLOCK + String.raw`\s*-\s*[\w$(]`);
/** The assigned expression that starts here: up to a `;`, or a `,` of its own level (so `t = now(), x = f(), ms = now() - t` is three). */
function assigned(rest: string): string {
  let depth = 0, at = 0;
  for (; at < rest.length; at++) {
    const c = rest[at]!;
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (--depth < 0) break; }
    else if (c === ';' || (depth === 0 && c === ',')) break;
  }
  return rest.slice(0, at);
}
const escaped = (name: string) => name.replaceAll('$', '\\$');
/** Names that hold a time spent: assigned from a difference of the clock or of two readings of it, or from such a name (`best = Math.min(best, now - t)`, `runs.push(…)`). */
function spentNames(lines: string[]): RegExp[] {
  const names = new Map<string, RegExp>(), readings = new Set<string>();
  const named = (name: string) => new RegExp(String.raw`(?<![.\w$])${escaped(name)}(?![\w$:])`);
  const bare = new RegExp('^' + CLOCK + String.raw`\s*$`);
  for (let pass = 0; pass < 3; pass++) for (const line of lines) {
    for (const match of line.matchAll(/\b([A-Za-z_$][\w$]*)(?:\.push\(|\s*=(?![=>])\s*)/g)) {
      const name = match[1]!, value = assigned(line.slice(match.index + match[0].length));
      if (bare.test(value)) readings.add(name);
      const apart = [...value.matchAll(/([A-Za-z_$][\w$]*)\s*-\s*([A-Za-z_$][\w$]*)/g)].some(([, x, y]) => readings.has(x!) && readings.has(y!));
      if (apart || SPENT.test(value) || [...names.values()].some(other => other.test(value))) names.set(name, named(name));
    }
  }
  const pairs = [...readings].flatMap(x => [...readings].filter(y => y !== x).map(y => new RegExp(String.raw`(?<![.\w$])${escaped(x)}\s*-\s*${escaped(y)}(?![\w$])`)));
  return [...names.values(), ...pairs];
}
export function clockBounds(text: string): string[] {
  const lines = text.split('\n'), names = spentNames(lines);
  const inline = new RegExp(CLOCK + String.raw`\s*-\s*[\w$.]+\)?[^,;]*?<`);
  const reversed = new RegExp(String.raw`[\w$)]\s*>=?\s*\(?\s*` + CLOCK + String.raw`\s*-`);
  const bounded = names.map(name => new RegExp(name.source + String.raw`[^,;&|]{0,20}?<`));
  return lines.filter(line => /\bassert\b/.test(line) && !/clock-ok: \S/.test(line) && (inline.test(line) || reversed.test(line) || bounded.some(bound => bound.test(line))));
}

test('the check catches an upper bound on time spent, and lets lower bounds, deadlines and a reason through', () => {
  for (const text of ["assert.ok(Date.now() - started < 50, 'at once');", 'assert.ok((performance.now() - started) / 200 < 2);',
    'const took = Date.now() - started;\n  assert.ok(took >= 100 && took < 2_000);', 'best = Math.min(best, performance.now() - t0);\n  assert.ok(best < 50);',
    'runs.push(performance.now() - start);\n  const median = runs[2];\n  assert.ok(median < 1000);',
    'const us = Number(process.hrtime.bigint() - t0) / 1000;\n  assert.ok(us < 25);', 'assert.ok(Date.now() - t0 < 2_000); // clock-ok:',
    // 复查: the three shapes the first version let through (two tests in the tree had the first one).
    'const started = performance.now(), speech = make(a, b), ms = performance.now() - started;\n  assert.ok(ms < 8000);',
    'const t1 = performance.now();\n  work();\n  const t2 = performance.now();\n  assert.ok(t2 - t1 < 5);',
    'assert.ok(50 > Date.now() - t0);']) assert.equal(clockBounds(text).length, 1, text);
  for (const text of ['assert.ok(Date.now() - began >= 140);', 'while (!done()) assert.ok(Date.now() < end, \'timed out\');', 'assert.ok(count < 50);',
    'const took = Date.now() - started;\n  assert.ok(list.took < 3);', 'assert.ok(Date.now() - t0 < 2_000); // clock-ok: the process under test has its own real clock']) assert.equal(clockBounds(text).length, 0, text);
});

test('no test says "it must be fast" by reading the clock', () => {
  const self = path.resolve(import.meta.filename);
  const found = files(root).filter(file => path.resolve(file) !== self)
    .flatMap(file => clockBounds(readFileSync(file, 'utf8')).map(line => `${path.relative(root, file).replaceAll('\\', '/')}: ${line.trim().slice(0, 140)}`));
  assert.deepEqual(found, [], 'judge by order, counts or a mocked clock (tests/helpers/no-clock.ts); speed goes to scripts/dev/speed.ts; or say why on the line (// clock-ok: reason)');
});

/**
 * One moment is one moment (2026-12-25). The app takes two looks at the clock more than 5 s apart for "the computer slept" (electron/mood/mood.ts) and drops
 * what was on its way; on a busy computer two neighbouring lines of a test can lie that far apart, and near midnight they are two days. So a test
 * that builds a CompanionService, itself or through a helper of ours, holds its own clock: `steadyClock();` near the top of the file is enough
 * (tests/helpers/steady-clock.ts; `const clock = steadyClock(1, 12)` with `clock.pass(ms)` when the hour or time going by matters).
 * tests/fixtures/real-clock-tests.json lists the older ones without a clock: each stayed green with 6 s between any two of its lines
 * (node scripts/dev/busy-tests.mjs --line). The list only gets shorter; a new test holds the clock instead.
 */
const BUILDS = /^(?!\s*(?:\/\/|\*)).*\bnew CompanionService\(/m;
const HOLDS = /\bsteadyClock\(|\bmock\.method\(Date\b|\bmock\.timers\.enable\(|\bDate\.now = /;
/** The test files that build one, directly or through helpers, with no clock of their own. `texts`: path from tests/ with `/`, to text. */
export function withoutClock(texts: Map<string, string>): string[] {
  const builds = new Map<string, boolean>();
  const own = (file: string): boolean => {
    if (builds.has(file)) return builds.get(file)!;
    builds.set(file, false); // a circle of imports ends here
    const text = texts.get(file) ?? '';
    if (HOLDS.test(text.replace(/^\s*(?:\/\/|\/?\*).*$/gm, ''))) return false; // said in a comment is not held; a helper that holds the clock holds it for those who use it
    const found = BUILDS.test(text) || [...text.matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)].some(([, spec]) => {
      const at = path.posix.join(path.posix.dirname(file), spec!);
      return [at, `${at}.ts`, `${at}.mjs`].some(name => texts.has(name) && !/\.test\./.test(name) && own(name));
    });
    builds.set(file, found);
    return found;
  };
  return [...texts.keys()].filter(file => /\.test\.(?:ts|mjs)$/.test(file) && own(file)).sort();
}
const testTexts = () => new Map(files(root).filter(file => path.resolve(file) !== path.resolve(import.meta.filename))
  .map(file => [path.relative(root, file).replaceAll('\\', '/'), readFileSync(file, 'utf8')]));

test('the check catches a CompanionService on the real clock, also through a helper, and lets a held clock through', () => {
  const at = (entries: Record<string, string>) => withoutClock(new Map(Object.entries(entries)));
  const make = "const service = new CompanionService(directory, () => {});", world = "import { world } from './helpers/world';\nawait world();";
  assert.deepEqual(at({ 'a.test.ts': make }), ['a.test.ts']);
  assert.deepEqual(at({ 'a.test.ts': `// steadyClock() would do\n${make}` }), ['a.test.ts']);
  assert.deepEqual(at({ 'a.test.ts': world, 'helpers/world.ts': make }), ['a.test.ts']);
  assert.deepEqual(at({ 'a.test.ts': world, 'helpers/world.ts': "import { inner } from './inner';", 'helpers/inner.ts': make }), ['a.test.ts']);
  assert.deepEqual(at({ 'a.test.ts': `steadyClock();\n${make}`, 'b.test.ts': `t.mock.method(Date, 'now', () => at);\n${make}`, 'c.test.ts': `// as new CompanionService( does\nassert.ok(1);`,
    'd.test.ts': world, 'helpers/world.ts': `steadyClock(1, 12);\n${make}` }), []);
});

/**
 * A test that holds its clock may not limit a wait by that clock (2026-12-26): steadyClock moves a millisecond a look, so "give up after 60 s" took a
 * quarter of an hour, and a broken privacy check looked like a slow computer (tests/i161-call-glance-held.test.ts). tests/helpers/until.ts keeps the real clock.
 */
export function limitedByHeldClock(text: string): string[] {
  const code = text.replace(/^\s*(?:\/\/|\/?\*).*$/gm, '');
  if (!HOLDS.test(code)) return [];
  const limits = [...code.matchAll(/\b(?:const|let|for \((?:const|let)) (\w+) = Date\.now\(\) \+/g)].map(found => found[1]);
  return code.split('\n').filter(line => limits.some(name => new RegExp(String.raw`Date\.now\(\)\s*[<>]=?\s*${name}\b|\b${name}\s*[<>]=?\s*Date\.now\(\)`).test(line)));
}

test('the check catches a wait limited by a clock the test holds still, and lets the shared wait and a real clock through', () => {
  const own = "async function until(check: () => boolean, ms = 60_000) {\n  const end = Date.now() + ms;\n  while (!check()) { if (Date.now() > end) throw new Error('late'); await wait(10); }\n}";
  assert.equal(limitedByHeldClock(`steadyClock();\n${own}`).length, 1);
  assert.equal(limitedByHeldClock(`steadyClock(1, 12);\nfor (const end = Date.now() + 60_000; !done && Date.now() < end;) await wait(5);`).length, 1);
  assert.deepEqual([own, `// steadyClock() would do\n${own}`, "steadyClock();\nawait until(() => done);", "steadyClock();\nconst later = Date.now() + 5_000;\nassert.equal(plan.at, later);"].flatMap(limitedByHeldClock), []);
});

test('no test limits a wait by a clock it holds still', () => {
  const found = [...testTexts()].flatMap(([file, text]) => limitedByHeldClock(text).map(line => `${file}: ${line.trim().slice(0, 140)}`));
  assert.deepEqual(found, [], 'wait through tests/helpers/until.ts: its limit runs on the real clock');
});

test('no new test builds a CompanionService on the real clock', () => {
  const listed = (JSON.parse(readFileSync(path.join(root, 'fixtures', 'real-clock-tests.json'), 'utf8')) as { files: string[] }).files;
  const found = withoutClock(testTexts());
  assert.deepEqual(found.filter(file => !listed.includes(file)), [], 'hold the clock: steadyClock(); from tests/helpers/steady-clock.ts, near the top of the file');
  assert.deepEqual(listed.filter(file => !found.includes(file)), [], 'these hold a clock now or are gone: take them off tests/fixtures/real-clock-tests.json');
});

/**
 * A fixed pause is not a wait (2026-12-25): `await sleep(30); assert.equal(sent.length, 1);` says "30 ms is enough for it to happen", and on a busy computer it is not.
 * Wait for the thing itself (tests/helpers/until.ts), then assert. A pause that shows that nothing (more) happens is right as it is: before an
 * assert that something is empty, 0, null, false or not there it is let through; any other says so on its line: `// pause-ok: reason`.
 * Looked at: a pause of 1 ms or more written with a number, or made by a sleeping helper of the same file or one it imports, whose next statement is an assert.
 * Not looked at: a pause inside a waiting loop on one line, and what the next assert after a negative one says.
 */
const NOTHING = /^assert\.(?:ok\(!|doesNotMatch|notEqual|ifError|(?:equal|strictEqual|deepEqual|deepStrictEqual)\([^;]*?,\s*(?:0|null|undefined|false|\[\]|'')\s*[,)])/;
export function sleepers(text: string): Map<string, number> {
  const helpers = new Map<string, number>();
  for (const [, name, head, argument] of text.matchAll(/(?:const|function) (\w+)\b([^\n]*?)setTimeout\(\s*[\w$]+\s*(?:,\s*([\w$]+))?\s*\)/g)) {
    if (/\b(?:for|while)\b/.test(head!)) continue; // it waits for something
    const inside = argument ?? '0', preset = new RegExp(`\\b${escaped(inside)} = ([0-9_]+)`).exec(head!);
    helpers.set(name!, /^[0-9_]+$/.test(inside) ? number(inside) : preset ? number(preset[1]!) : 0);
  }
  return helpers;
}
/** `imported`: the sleeping helpers this file takes from another one, by the name it uses. */
export function hopefulPauses(text: string, imported = new Map<string, number>()): string[] {
  const helpers = new Map([...imported, ...sleepers(text)]), lines = text.split(/\r?\n/), found: string[] = [];
  lines.forEach((line, at) => {
    if (/pause-ok: \S/.test(line) || /\b(?:for|while) \(/.test(line)) return;
    for (const pause of line.matchAll(/await (?:new Promise(?:<\w+>)?\(\s*\(?\w+\)?\s*=>\s*(?:\{\s*)?setTimeout\(\s*\w+\s*,\s*([0-9_]+)\s*\)[^;]*|(\w+)\(\s*([0-9_]*)\s*\));?/g)) {
      const ms = pause[1] ? number(pause[1]) : pause[3] && helpers.has(pause[2]!) ? number(pause[3]) : helpers.get(pause[2]!) ?? 0;
      if (ms < 1) continue;
      let next = line.slice(pause.index + pause[0].length).trim();
      if (!next || next.startsWith('//')) next = lines.slice(at + 1).find(other => other.trim() && !other.trim().startsWith('//'))?.trim() ?? '';
      if (/^assert\b/.test(next) && !NOTHING.test(next)) { found.push(line); break; }
    }
  });
  return found;
}

/** The sleeping helpers a test file imports from a file of ours. */
function importedSleepers(file: string, texts: Map<string, string>): Map<string, number> {
  const found = new Map<string, number>();
  for (const [, names, spec] of (texts.get(file) ?? '').matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]/g)) {
    const at = path.posix.join(path.posix.dirname(file), spec!), from = [at, `${at}.ts`, `${at}.mjs`].find(name => texts.has(name));
    const there = from ? sleepers(texts.get(from)!) : new Map<string, number>();
    for (const entry of names!.split(',')) {
      const [theirs, mine = theirs] = entry.trim().split(/\s+as\s+/);
      if (there.has(theirs!)) found.set(mine!, there.get(theirs!)!);
    }
  }
  return found;
}

test('the check catches a fixed pause before "it has happened", and lets "nothing happens", a real wait and a reason through', () => {
  const sleep = 'await new Promise(resolve => setTimeout(resolve, 30));';
  for (const text of [`${sleep}\nassert.equal(sent.length, 1);`, `${sleep} assert.deepEqual(seen, ['clear']);`, `${sleep}\n\n// it came\nassert.ok(change, 'it came');`,
    `const settle = () => new Promise(resolve => setTimeout(resolve, 5));\nawait act(); await settle();\nassert.equal(cards.length, 1);`,
    `const wait = (ms = 10) => new Promise(r => setTimeout(r, ms));\nawait wait();\nassert.match(text(), /好/u);`, `const wait = (ms: number) => new Promise(r => setTimeout(r, ms));\nawait wait(1_700);\nassert.equal(on.state, 'ready');`,
    `${sleep} // pause-ok:\nassert.equal(sent.length, 1);`]) assert.equal(hopefulPauses(text).length, 1, text);
  const theirs = new Map([['helpers/h.ts', 'export const wait = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms));'], ['a.test.ts', "import { wait as nap } from './helpers/h';\nawait nap(30);\nassert.equal(sent.length, 1);"]]);
  assert.equal(hopefulPauses(theirs.get('a.test.ts')!, importedSleepers('a.test.ts', theirs)).length, 1, 'a sleeping helper of another file');
  for (const text of [`${sleep}\nassert.equal(sent.length, 0);`, `${sleep}\nassert.deepEqual(sent, [], 'nothing went out');`, `${sleep}\nassert.ok(!done);`, `${sleep}\nassert.equal(host.busy, false);`,
    "await until(() => sent.length > 0);\nassert.equal(sent.length, 1);", `for (const end = Date.now() + 60_000; !done && Date.now() < end;) ${sleep}\nassert.ok(done);`,
    'await new Promise(resolve => setTimeout(resolve, 0));\nassert.equal(sent.length, 1);', `${sleep} // pause-ok: no second one\nassert.equal(sent.length, 1);`, `${sleep}\nsend('b');\nassert.equal(sent.length, 1);`,
    'const until = async (check) => { while (!check()) await new Promise(r => setTimeout(r, 5)); };\nawait until(ready);\nassert.equal(sent.length, 1);']) assert.deepEqual(hopefulPauses(text), [], text);
});

test('no test pauses for a fixed time and then says that something has happened', () => {
  const texts = testTexts();
  const found = [...texts].flatMap(([file, text]) => hopefulPauses(text, importedSleepers(file, texts)).map(line => `${file}: ${line.trim().slice(0, 160)}`));
  assert.deepEqual(found, [], 'wait for the thing itself (tests/helpers/until.ts), or say on the line why the pause is right (// pause-ok: reason)');
});

/**
 * Lines that ask this repository's own git for something. A package is built from a frozen copy that is no repository: git lists nothing there, and the
 * test is red, or passes without having looked (the first package after 2026-12-23 stopped on one). Read the folders (tests/helpers/source-files.ts).
 * A repository the test made itself (`cwd:` a folder of its own) is fine; otherwise say why on the line: `// own-git-ok: reason`.
 */
function ownGit(text: string): string[] {
  return text.split('\n').filter(line => /['"]git['"], \[[^\]]*['"](?:ls-files|ls-tree|log|show|rev-parse|grep|diff|status|archive)['"]/.test(line)
    && !/\bcwd: (?!REPO|ROOT|process)/.test(line) && !/own-git-ok: \S/.test(line));
}

test('the check catches a test that lists files with this repository\'s git, and lets a repository of its own through', () => {
  for (const line of ["const list = execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' });", "spawnSync('git', ['-C', '.', 'rev-parse', 'HEAD'])", "execFileSync('git', ['log', '-1'], { cwd: REPO }); // own-git-ok:"])
    assert.equal(ownGit(line).length, 1, line);
  for (const line of ["execFileSync('git', ['status', '--porcelain'], { cwd: root })", "execFileSync('git', ['log', '-1'], { cwd: REPO }); // own-git-ok: it is about the repository", "execFileSync('git', ['init', '-q'], { cwd: dir })"])
    assert.equal(ownGit(line).length, 0, line);
});

test('no test needs this repository\'s own git', () => {
  const self = path.resolve(import.meta.filename);
  const found = files(root).filter(file => path.resolve(file) !== self)
    .flatMap(file => ownGit(readFileSync(file, 'utf8')).map(line => `${path.relative(root, file).replaceAll('\\', '/')}: ${line.trim().slice(0, 140)}`));
  assert.deepEqual(found, [], 'read the folders with tests/helpers/source-files.ts, or say why on the line (// own-git-ok: reason)');
});

/**
 * A test that makes its temporary folder inside the source tree: a check that reads the sources at that moment lists a file and finds it gone
 * (2026-12-26: four tests made theirs in tests/owned-temp, and test-affected was red with nothing wrong). They go to os.tmpdir().
 */
function tempInSources(text: string): string[] {
  const own = [...text.matchAll(/\b(?:const|let) (\w+) = [^;\n]*\bimport\.meta\.(?:url|dirname)\b/g)].map(match => match[1]!);
  return text.split('\n').filter(line => { const base = /\bmkdtemp(?:Sync)?\(\s*(?:path\.)?join\(\s*([\w.]+)(?!\w*,\s*['"]\.local['"])/.exec(line)?.[1]; return base !== undefined && (base.startsWith('import.meta') || own.includes(base)); });
}

test('the check catches a temporary folder made inside the source tree, and lets the system\'s own through', () => {
  for (const text of ["const root = fileURLToPath(new URL('./owned/x/', import.meta.url));\nconst dir = await mkdtemp(path.join(root, 'case-'));", "mkdtempSync(path.join(import.meta.dirname, 'case-'))"])
    assert.equal(tempInSources(text).length, 1, text);
  for (const text of ["const dir = await mkdtemp(path.join(os.tmpdir(), 'case-'));", "const root = path.resolve(import.meta.dirname, '..');\nconst dir = mkdtempSync(path.join(tmpdir(), 'case-'));", "const root = path.resolve(import.meta.dirname, '..');\nconst dir = mkdtempSync(path.join(root, '.local', 'case-'));"])
    assert.equal(tempInSources(text).length, 0, text);
});

test('no test makes its temporary folder inside the source tree', () => {
  const self = path.resolve(import.meta.filename);
  const found = files(root).filter(file => path.resolve(file) !== self)
    .flatMap(file => tempInSources(readFileSync(file, 'utf8')).map(line => `${path.relative(root, file).replaceAll('\\', '/')}: ${line.trim().slice(0, 140)}`));
  assert.deepEqual(found, [], 'make it under os.tmpdir()');
});

/**
 * What runs after a test runs in the order it was asked for, and stops at the first that fails. A folder removed before the thing that writes into it is
 * closed: now and then a file is in use, the removal fails, nothing is closed, and the test's process never ends (2026-12-27: a whole suite waited ten
 * minutes for one file whose nine tests had passed; 5 runs of 360). Closing first, removing after; or a removal that lets a failure go (`.catch(`).
 */
const REMOVES = /\brm(?:dir)?(?:Sync)?\(/, CLOSES = /dispose|flush|\.(?:stop|close|end|kill|shutdown|quit)\(/;
type AfterTest = { line: number; what: 'removes' | 'closes' };
function removedBeforeClosed(text: string): number[] {
  if (!REMOVES.test(text) || !CLOSES.test(text)) return [];
  const source = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true), found: number[] = [], removers = new Set<string>();
  const lineOf = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const kind = (node: ts.Node): AfterTest['what'] | null => {
    if (!ts.isCallExpression(node) || !/^(?:\w+\.)?after$/.test(node.expression.getText(source))) return null;
    const own = node.getText(source);
    return CLOSES.test(own) ? 'closes' : REMOVES.test(own) && !/\.catch\(|\bcatch\b/.test(own) ? 'removes' : null;
  };
  const named = (node: ts.Node, name: string): void => { // a function of this file that asks for the removal on its caller's behalf
    const own = ts.isFunctionDeclaration(node) && node.name ? node.name.text
      : ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isFunctionLike(node.initializer) ? node.name.text : name;
    if (own && kind(node) === 'removes') removers.add(own);
    ts.forEachChild(node, child => named(child, own));
  };
  named(source, '');
  const visit = (node: ts.Node, asked: AfterTest[]): void => {
    if (ts.isFunctionLike(node)) { const mine: AfterTest[] = []; ts.forEachChild(node, child => visit(child, mine)); look(mine); return; }
    const what = kind(node);
    if (what) asked.push({ line: lineOf(node), what });
    else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && removers.has(node.expression.text)) asked.push({ line: lineOf(node), what: 'removes' });
    ts.forEachChild(node, child => visit(child, asked));
  };
  const look = (asked: AfterTest[]) => { const at = asked.findIndex(one => one.what === 'removes'); if (at >= 0 && asked.slice(at).some(one => one.what === 'closes')) found.push(asked[at]!.line); };
  const top: AfterTest[] = []; ts.forEachChild(source, child => visit(child, top)); look(top);
  return found;
}

test('the check catches a folder removed before what writes into it is closed, also through a helper, and lets the right order through', () => {
  const remove = 't.after(() => rm(dir, { recursive: true }));', close = 't.after(() => host.dispose());';
  for (const text of [`test('x', async t => { ${remove} ${close} });`, `async function folder(t) { ${remove} return dir; }\ntest('x', async t => { const dir = await folder(t); ${close} });`])
    assert.equal(removedBeforeClosed(text).length, 1, text);
  for (const text of [`test('x', async t => { ${close} ${remove} });`, "test('x', async t => { t.after(async () => { await host.dispose(); await rm(dir); }); });", `test('x', async t => { ${remove} });\ntest('y', async t => { ${close} });`,
    `async function folder(t) { t.after(() => rm(dir, {}).catch(() => {})); return dir; }\ntest('x', async t => { await folder(t); ${close} });`])
    assert.deepEqual(removedBeforeClosed(text), [], text);
});

test('no test removes its folder before it closes what writes into it', () => {
  const self = path.resolve(import.meta.filename);
  const found = files(root).filter(file => path.resolve(file) !== self)
    .flatMap(file => removedBeforeClosed(readFileSync(file, 'utf8')).map(line => `${path.relative(root, file).replaceAll('\\', '/')}:${line}`));
  assert.deepEqual(found, [], 'ask for the closing first and for the removal after it');
});

/**
 * A test that has the chat start a real process (node playing Claude) says how long it waits for the first answer. The app gives up after 30 s; on a
 * busy computer starting node once took longer than that, and the test was red with nothing wrong (2026-12-25). A test about that very limit names its own.
 */
function firstAnswerLimitLeft(text: string): string[] {
  // A call of its own, streamClaude(task, signal, emit, binary, args, limits): from the program's arguments on, a real process is started.
  const single: string[] = [];
  if (text.includes('streamClaude(')) {
    const ast = ts.createSourceFile('t.ts', text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText(ast) === 'streamClaude' && node.arguments.length >= 5) {
        const limits = node.arguments[5], open = limits && ts.isObjectLiteralExpression(limits) && limits.properties.some(ts.isSpreadAssignment);
        if (!open && !limits?.getText(ast).includes('firstResponseTimeoutMs')) single.push(`line ${ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  }
  if (!/\bnew PersistentClaudeChat\(/.test(text)) return single;
  return [...single, ...[...text.matchAll(/\bbinary: async \(\) => process\.execPath\b/g)].filter(({ index }) => !text.slice(index, index + 700).split('});')[0]!.includes('firstResponseTimeoutMs'))
    .map(({ index }) => `line ${text.slice(0, index).split('\n').length}`)];
}

test('the check catches a chat process with the app\'s own first-answer limit, and lets a stated one through', () => {
  const make = (more: string) => `const chat = new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, binaryArgs: [script],${more} log: () => {} });`;
  assert.deepEqual(firstAnswerLimitLeft(`\n${make('')}\nconst other = { firstResponseTimeoutMs: 180_000 };`), ['line 2'], 'another object\'s limit does not count');
  assert.deepEqual(firstAnswerLimitLeft(make(' firstResponseTimeoutMs: 180_000,')), []);
  assert.deepEqual(firstAnswerLimitLeft('const task = { binary: async () => process.execPath };'), [], 'not a chat process');
  const single = (more: string) => `await streamClaude(task, signal, () => {}, process.execPath, [script]${more});`;
  assert.deepEqual(firstAnswerLimitLeft(`\n${single('')}\n${single(', { quietFolder: root }')}`), ['line 2', 'line 3']);
  assert.deepEqual(firstAnswerLimitLeft(single(', { firstResponseTimeoutMs: 180_000 }')), []);
});

test('no test starts a chat process with the app\'s own first-answer limit', () => {
  const self = path.resolve(import.meta.filename);
  const found = files(root).filter(file => path.resolve(file) !== self)
    .flatMap(file => firstAnswerLimitLeft(readFileSync(file, 'utf8')).map(line => `${path.relative(root, file).replaceAll('\\', '/')}: ${line}`));
  assert.deepEqual(found, [], 'add firstResponseTimeoutMs: 180_000 next to binary, or as the last argument of streamClaude');
});

test('a known fault that is left (todo) says why: a package counts it, it does not count as a failure', () => {
  const bare = (text: string) => /\btodo: *(?:true|''|""|``)/.test(text) || /\.todo\(/.test(text);
  assert.equal(bare("test('x', { todo: " + "true }, () => {});"), true);
  assert.equal(bare("test('x', { todo: 'left as it is: never seen' }, () => {});"), false);
  const self = path.resolve(import.meta.filename);
  const found = files(root).filter(file => path.resolve(file) !== self && bare(readFileSync(file, 'utf8'))).map(file => path.relative(root, file).replaceAll('\\', '/'));
  assert.deepEqual(found, [], 'write the reason: todo: \'left as it is: …\'');
});

test('no test starts a browser of its own: the shared one waits long enough for a starved machine', () => {
  const self = path.resolve(import.meta.filename), shared = path.join(root, 'helpers', 'test-browser.ts');
  const found = files(root).filter(file => ![self, shared].includes(path.resolve(file)) && /\b(?:chromium|firefox|webkit)\.launch\(/.test(readFileSync(file, 'utf8')))
    .map(file => path.relative(root, file).replaceAll('\\', '/'));
  assert.deepEqual(found, [], 'use testBrowser() from tests/helpers/test-browser.ts');
});

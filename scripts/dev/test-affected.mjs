#!/usr/bin/env node
// Run only the tests a change can affect (docs/claude/2026-11-16-test-affected.md). The full suite (scripts/dev/test-all.mjs) stays
// the gate before builds and merges of big work; this is for small fixes.
//   node scripts/dev/test-affected.mjs                 changes of this branch vs its merge-base with main (plus the working tree)
//   node scripts/dev/test-affected.mjs --base <ref>    changes vs <ref> (working tree included)
//   node scripts/dev/test-affected.mjs --files a,b     exactly these changed files
//   node scripts/dev/test-affected.mjs --part <id>     tests that touch a part (ids in structure-parts.mjs); with a change input, the overlap
//   node scripts/dev/test-affected.mjs --owned <part>[,<part>]  tests owned by those parts (scripts/dev/test-parts.json); with a change input, the overlap
//   node scripts/dev/test-affected.mjs --list         only print the selection, run nothing
//   node scripts/dev/test-affected.mjs --core         at most CORE_LIMIT of the selection, the closest to the change first
// How a test is chosen: it imports (transitively) a changed file, or a path in it or in a helper it uses names that file; fixtures,
// goldens, data and helpers also by file name; a stylesheet or page: the tests that read it or render it (test-readers.mjs).
// It never turns into the full suite by itself: when the choice is nearly everything it runs nothing, exits TOO_MANY_EXIT and
// prints the two choices (the full suite, or --core).
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildInventory, resolveImport } from './structure-inventory.mjs';
import { GROUP_IDS as PART_IDS, PARTS } from './structure-parts.mjs';
import { folderReaders, isPageFile, listedFolders, namesFile, ownAndHelpers, readableByName, readersByName, readReadFacts, segmentRuns } from './test-readers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const TEST_FILE = /^tests\/[^/]+\.test\.(?:ts|mjs)$/;

const norm = (p) => p.replace(/\\/g, '/').replace(/^\.\//, '');

export const CORE_LIMIT = 150;
/** Exit code for "nearly everything: nothing was run". 0 passed, 1 failed, 2 bad arguments. */
export const TOO_MANY_EXIT = 3;

/** A reason (Chinese) when this change can touch every test, else null. */
export function fullRunReason(changed) {
  for (const raw of changed) {
    const f = norm(raw);
    if (f === 'package.json' || f === 'pnpm-lock.yaml') return `${f} 变了（依赖或脚本）`;
    if (/^tsconfig[^/]*$/.test(f)) return `${f} 变了（编译设置）`;
    if (f === 'scripts/dev/test-all.mjs') return '测试入口 scripts/dev/test-all.mjs 变了';
  }
  return null;
}

const LITERAL_RE = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const JOIN_RE = /\b(?:join|resolve)\(([^()]*)\)/g;
const PATHISH = /^[\w@.\-/\\]+$/;

/** Path-like string literals in a test file's text, normalised (no leading ./ or ../, forward slashes, no trailing /). Literals with
 *  a "/" only; the pieces of path.join(root, 'electron', 'main.ts') are joined into 'electron/main.ts'. */
export function sourcePathLiterals(text) {
  const out = new Set();
  const clean = (s) => norm(s).replace(/^(?:\.\.\/)+/, '').replace(/^\.\//, '').replace(/\/+$/, '');
  const add = (s) => { const c = clean(s); if (c.includes('/') && PATHISH.test(c) && !c.startsWith('/') && !/^[A-Za-z]:/.test(c)) out.add(c); };
  for (const m of text.matchAll(LITERAL_RE)) { if (m[1] !== '`' || !m[2].includes('${')) add(m[2]); }
  for (const m of text.matchAll(JOIN_RE)) {
    const parts = [...m[1].matchAll(LITERAL_RE)].map((l) => l[2]);
    if (parts.length >= 2) add(parts.join('/'));
  }
  return [...out];
}

const WALK_RE = /\b(?:walk\w*|readdirSync|readdir|filesUnder|collect\w*|list\w*|scan\w*)\(\s*(?:(?:path\.)?(?:join|resolve)\(\s*\w+\s*,\s*)?(['"])(tests|electron|src|shared|scripts|docs|handbook|assets)\1\s*\)/g;

/** The top-level folders a test walks whole (walk('tests'), readdirSync(path.join(root, 'src'), …)): it reads every file under one, so a
 *  change anywhere in that folder chooses it. Without this a name written into a new test passed here and failed in the candidate's full
 *  run (tests/edition-literals.test.ts, 12-04). Kept apart from the literals: a walk says nothing about which part owns the test
 *  (scripts/dev/test-parts.mjs reads the literals). */
export function walkedFolders(text) {
  return [...new Set([...text.matchAll(WALK_RE)].map((m) => m[2]))];
}

export const WIRING_SOURCE_HELPER = 'tests/helpers/wiring-source.ts';

/** Pure: tests that reach tests/helpers/wiring-source.ts by imports read the wiring through it, so they read electron/main.ts and every
 *  electron/wiring/*.ts file without naming them. Returns { test: [those files] } for such tests only. */
export function wiringReaders(graph, tests) {
  const wiring = ['electron/main.ts', ...Object.keys(graph).filter((f) => /^electron\/wiring\/[^/]+\.ts$/.test(f)).sort()];
  return readersThrough(graph, tests, WIRING_SOURCE_HELPER, wiring);
}

export const RENDERER_SOURCE_HELPER = 'tests/helpers/renderer-source.ts';

/** The same for the renderer (overhaul step 5): tests that reach tests/helpers/renderer-source.ts read src/main.ts and src/wiring/*.ts. */
export function rendererReaders(graph, tests) {
  const wiring = ['src/main.ts', ...Object.keys(graph).filter((f) => /^src\/wiring\/[^/]+\.ts$/.test(f)).sort()];
  return readersThrough(graph, tests, RENDERER_SOURCE_HELPER, wiring);
}

function readersThrough(graph, tests, helper, files) {
  const out = {};
  for (const test of tests) {
    const seen = new Set([test]);
    const queue = [test];
    let reads = false;
    while (queue.length && !reads) for (const to of graph[queue.pop()] ?? []) { if (to === helper) { reads = true; break; } if (!seen.has(to)) { seen.add(to); queue.push(to); } }
    if (reads) out[test] = files;
  }
  return out;
}

/** Does a literal name this repo-relative path, or a folder holding it? */
export function literalNames(literal, file) {
  return file === literal || file.endsWith(`/${literal}`) || file.startsWith(`${literal}/`) || file.includes(`/${literal}/`);
}

/** Does this test import a file of the part directly, or name one by a string literal? */
export function touchesPart(test, part, { graph, literals = {}, partOf }) {
  if ((graph[test] ?? []).some((t) => partOf(t) === part)) return true;
  const files = Object.keys(graph).filter((f) => partOf(f) === part);
  return (literals[test] ?? []).some((l) => files.some((f) => literalNames(l, f)));
}

/**
 * The pure selection. graph: {file: [imported files]} for every source, script and test file; literals: {test: [path literals]};
 * reads: {file: what readReadFacts found}; tests: the test files that can run; changed: repo-relative changed paths.
 * Returns { full, reason, selected: Map(test -> [changed files that reach it]), distance: Map(test -> steps from the change),
 * unmatched: [changed files no test reaches], notRendered: tests that only import a module holding a changed stylesheet or page }.
 */
export function selectAffected({ graph, literals = {}, walked = {}, reads = {}, tests, changed, part = null, partOf = () => null }) {
  const { names = {}, words = {}, pageTests = new Set(), listers = new Set() } = reads;
  const files = [...new Set(changed.map(norm))];
  const reason = fullRunReason(files);
  const inPart = (test) => !part || touchesPart(test, part, { graph, literals, partOf });
  const reverse = new Map();
  for (const [from, tos] of Object.entries(graph)) for (const to of tos) { if (!reverse.has(to)) reverse.set(to, []); reverse.get(to).push(from); }
  const testSet = new Set(tests);
  // what each test names: its own paths and the paths in the helpers it loads
  const loaded = new Map(tests.map((t) => [t, ownAndHelpers(t, graph)]));
  const helperPaths = reads.helperLiterals ?? {};
  const helperWalks = reads.helperWalks ?? {};
  const walks = new Map(tests.map((t) => [t, [...(walked[t] ?? []), ...loaded.get(t).flatMap((f) => helperWalks[f] ?? [])]]));
  const named = new Map(tests.map((t) => [t, [...new Set([...(literals[t] ?? []), ...loaded.get(t).flatMap((f) => helperPaths[f] ?? [])])]]));
  const selected = new Map();
  const distance = new Map();
  const unmatched = [];
  const skipped = new Set();
  for (const file of files) {
    // steps from the changed file to everything that loads it: importers, and for data and shared test files whoever names it
    const reach = new Map([[file, 0]]);
    const queue = [file];
    const step = (to, d) => { if (!reach.has(to)) { reach.set(to, d); queue.push(to); } };
    if (readableByName(file)) {
      let by = readersByName(file, names, graph);
      if (!by.length && !(reverse.get(file) ?? []).length) by = folderReaders(file, words);
      for (const r of by) step(r, 1);
    }
    // a file that can touch every test still has tests that read it by name: those are the close ones
    if (fullRunReason([file])) {
      const base = path.posix.basename(file);
      for (const [r, l] of Object.entries(names)) if (r !== file && /^(?:tests|scripts)\//.test(r) && l.some((x) => namesFile(x, base))) step(r, 1);
    }
    for (let i = 0; i < queue.length; i++) for (const up of reverse.get(queue[i]) ?? []) step(up, reach.get(queue[i]) + 1);
    const runs = new Map();
    for (const [r, d] of reach) for (const run of segmentRuns(r)) if (!(runs.get(run) <= d)) runs.set(run, d);
    const found = new Map();
    const hit = (test, d) => { if (!(found.get(test) <= d)) found.set(test, d); };
    for (const t of tests) {
      if (reach.has(t)) hit(t, reach.get(t));
      for (const l of named.get(t)) if (runs.has(l)) hit(t, runs.get(l) + 1);
      // a walk reads every file under the folder: the repository-wide checks, one step away like anything that reads the file
      if (walks.get(t).some((folder) => file.startsWith(`${folder}/`))) hit(t, 1);
    }
    // a stylesheet or page: only the tests that read it, or that bundle and render it
    if (isPageFile(file)) {
      for (const t of [...found.keys()]) {
        const direct = t === file || pageTests.has(t) || walks.get(t).some((folder) => file.startsWith(`${folder}/`))
          || loaded.get(t).some((f) => (graph[f] ?? []).includes(file) || (names[f] ?? []).some((l) => namesFile(l, file)))
          || named.get(t).some((l) => namesFile(l, file))
          // a folder names the page only for a test that lists folders
          || (loaded.get(t).some((f) => listers.has(f)) && named.get(t).some((l) => literalNames(l, file)));
        if (direct) found.set(t, 1);
        else { found.delete(t); skipped.add(t); }
      }
    }
    if (!found.size) unmatched.push(file);
    for (const [t, d] of found) {
      if (!selected.has(t)) selected.set(t, []);
      selected.get(t).push(file);
      if (!(distance.get(t) <= d)) distance.set(t, d);
    }
  }
  if (reason) for (const t of tests) if (testSet.has(t) && !selected.has(t)) selected.set(t, ['*']);
  if (part) for (const t of [...selected.keys()]) if (!inPart(t)) selected.delete(t);
  return { full: !!reason, reason, selected, distance, unmatched, notRendered: [...skipped].filter((t) => !selected.has(t)).sort() };
}

/** Pure: the selection ordered by closeness to the change: fewest steps, named after a changed file, reached by more of them. */
export function rankByCloseness(sel) {
  const stems = [...new Set([...sel.selected.values()].flat())].filter((f) => f !== '*').map((f) => path.posix.basename(f).replace(/\..*$/, '').toLowerCase());
  const key = (t) => {
    const name = path.posix.basename(t).toLowerCase();
    const why = sel.selected.get(t).filter((f) => f !== '*').length;
    return [sel.distance?.get(t) ?? Number.MAX_SAFE_INTEGER, stems.some((s) => s.length > 3 && name.includes(s)) ? 0 : 1, -why];
  };
  const keys = new Map([...sel.selected.keys()].map((t) => [t, key(t)]));
  return [...keys.keys()].sort((a, b) => { const x = keys.get(a), y = keys.get(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (a < b ? -1 : 1); });
}

/** Pure: the tests (sorted) whose owner is one of `owners`, from the test-parts.json map { test: { owner, parts } }. */
export function ownedTests(map, owners) {
  return Object.keys(map).filter((t) => owners.includes(map[t].owner)).sort();
}

function readTestParts() {
  const file = path.join(HERE, 'test-parts.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { console.error('没有 scripts/dev/test-parts.json，先生成：node scripts/dev/test-parts.mjs --write'); process.exit(2); }
}

// ---------------------------------------------------------------------------------------------------------------------------

function git(args) { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }

/** Changed files: vs `base` (default: the merge-base with main on a branch, else HEAD), working tree and untracked files included. */
export function changedFiles(base) {
  let ref = base;
  if (!ref) {
    let branch = '';
    try { branch = git(['rev-parse', '--abbrev-ref', 'HEAD']); } catch { /* not a repo */ }
    ref = 'HEAD';
    if (branch && branch !== 'main' && branch !== 'HEAD') { try { ref = git(['merge-base', 'HEAD', 'main']); } catch { ref = 'HEAD'; } }
  }
  const names = new Set();
  for (const line of git(['diff', '--name-only', ref]).split('\n')) if (line.trim()) names.add(line.trim());
  for (const line of git(['ls-files', '--others', '--exclude-standard']).split('\n')) if (line.trim()) names.add(line.trim());
  return { files: [...names], ref };
}

function parseArgs(argv) {
  const o = { base: null, files: null, part: null, owned: null, list: false, core: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list') o.list = true;
    else if (a === '--core') o.core = true;
    else if (a === '--base') o.base = argv[++i];
    else if (a === '--files') o.files = (argv[++i] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--part') o.part = argv[++i];
    else if (a === '--owned') o.owned = (argv[++i] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    else { console.error(`不认识的参数 ${a}`); process.exit(2); }
  }
  if (o.part && !PART_IDS.includes(o.part)) { console.error(`没有这个部分 ${o.part}，可选：${PART_IDS.join(' ')}`); process.exit(2); }
  const bad = (o.owned ?? []).filter((id) => ![...PART_IDS, 'none'].includes(id));
  if (o.owned && (!o.owned.length || bad.length)) { console.error(`没有这个部分 ${bad.join(',') || '(空)'}，可选：${[...PART_IDS, 'none'].join(' ')}`); process.exit(2); }
  return o;
}

/** The graph test-affected needs, from the inventory: imports of every file, test literals, plus edges to files that no longer exist. */
export async function loadGraph(root = ROOT, extraPaths = []) {
  const inv = buildInventory(root);
  const graph = {};
  const literals = {};
  const walked = {};
  const tests = [];
  for (const rec of inv.records.values()) {
    graph[rec.path] = rec.imports.map((i) => i.to);
    if (TEST_FILE.test(rec.path)) {
      tests.push(rec.path);
      const text = fs.readFileSync(path.join(root, rec.path), 'utf8');
      literals[rec.path] = sourcePathLiterals(text);
      const folders = walkedFolders(text);
      if (folders.length) walked[rec.path] = folders;
    }
  }
  // a test that reads the wiring through tests/helpers/wiring-source.ts reads main.ts and every wiring file
  for (const [test, files] of Object.entries(wiringReaders(graph, tests))) literals[test] = [...new Set([...(literals[test] ?? []), ...files])];
  // ... and one that reads the renderer through tests/helpers/renderer-source.ts reads src/main.ts and every src/wiring file
  for (const [test, files] of Object.entries(rendererReaders(graph, tests))) literals[test] = [...new Set([...(literals[test] ?? []), ...files])];
  // imports that resolve only to a deleted or renamed changed file still count as edges to it
  const gone = extraPaths.map(norm).filter((p) => !inv.records.has(p));
  if (gone.length) {
    const fileSet = new Set([...inv.records.keys(), ...gone]);
    for (const u of inv.unresolved) { const to = resolveImport(u.from, u.spec, fileSet); if (to && gone.includes(to)) graph[u.from].push(to); }
  }
  const partOf = (f) => inv.records.get(f)?.part ?? null;
  const { edges, ...reads } = readReadFacts(root, graph, tests, gone);
  for (const [from, tos] of Object.entries(edges)) graph[from] = [...new Set([...graph[from], ...tos])];
  // paths named and folders walked by helpers, fixtures and check scripts: a test that loads one reads them (kept apart from
  // literals and walked, which decide part ownership)
  reads.helperLiterals = {};
  reads.helperWalks = {};
  for (const file of Object.keys(graph)) {
    if (!/^(?:tests\/(?:helpers|fixtures)|scripts)\/.*\.(?:ts|mts|mjs|cjs|js)$/.test(file)) continue;
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    const found = sourcePathLiterals(text);
    if (found.length) reads.helperLiterals[file] = found;
    const folders = [...walkedFolders(text), ...listedFolders(text)];
    if (folders.length) reads.helperWalks[file] = folders;
  }
  return { graph, literals, walked, reads, tests: tests.sort(), partOf, total: tests.length };
}

function summary(sel, total, changed, opts) {
  const n = sel.selected.size;
  const lines = [];
  if (!changed.length && opts.part) lines.push(`部分 ${opts.part}（${PARTS[opts.part].name}）：选了 ${n} / ${total} 个测试文件，它们直接引用这个部分的文件。`);
  else {
    lines.push(`${sel.full ? `${sel.reason}，和全部测试有关：` : ''}选了 ${n} / ${total} 个测试文件${opts.part ? `（部分 ${opts.part}：${PARTS[opts.part].name}）` : ''}，因为 ${changed.length} 个改动文件：`);
    const byChange = new Map();
    for (const [, why] of sel.selected) for (const f of why) byChange.set(f, (byChange.get(f) ?? 0) + 1);
    for (const f of changed) if (byChange.has(f)) lines.push(`  ${f} -> ${byChange.get(f)} 个测试`);
    if (sel.unmatched.length && !sel.full) lines.push(`没有测试碰到：${sel.unmatched.join('、')}（文档、素材或没人引用的文件；类型检查另跑）`);
    if (sel.notRendered?.length) lines.push(`没选 ${sel.notRendered.length} 个：只引用了带着这份样式或页面的模块，不读也不渲染它。`);
  }
  if (total > n) lines.push(`没选的共 ${total - n} 个：按 import 和读文件都和这次选择无关${opts.part || opts.owned ? '，或不在指定的部分里' : ''}。`);
  return lines.join('\n');
}

/** Windows takes at most 32767 characters of command line; the rest is for node, the tsx path and the reporter flags. */
export const MAX_LIST_CHARS = 28_000;

/**
 * Pure: what to do with a selection. { run: files } or { refuse: one line }; never "run everything". Nearly everything means a
 * change that touches all tests, or a list too long for one command line (about a third of the suite). --core takes the closest.
 */
export function runPlan(sel, total, { core = false } = {}) {
  const all = [...sel.selected.keys()].sort();
  if (core) {
    // tests chosen only because the change touches everything ('*') are no closer than one another: never fill the list with them
    const ranked = rankByCloseness(sel).filter((t) => !sel.selected.get(t).includes('*'));
    if (!ranked.length && all.length) return { refuse: `--core 挑不出和改动有远近之分的测试（相关的 ${all.length} / ${total} 个），一个都没跑：请跑全套 node scripts/dev/test-all.mjs。` };
    const run = [];
    let chars = 0;
    for (const f of ranked) { if (run.length >= CORE_LIMIT || chars + f.length + 3 > MAX_LIST_CHARS) break; run.push(f); chars += f.length + 3; }
    return { run: run.sort(), left: all.length - run.length };
  }
  const tooLong = all.reduce((n, f) => n + f.length + 3, 0) > MAX_LIST_CHARS;
  if (sel.full || tooLong) return { refuse: `接近全套（${sel.full ? sel.reason : '一条命令放不下'}）：相关的有 ${all.length} / ${total} 个测试文件，一个都没跑。` };
  return { run: all, left: 0 };
}

/** The lines under a refusal: the two ways on. argv is what this run was given. */
export function choices(argv) {
  return ['两个选择：',
    '  全套（过重活门）：node scripts/dev/test-all.mjs',
    `  只跑最相关的（不超过 ${CORE_LIMIT} 个）：node scripts/dev/test-affected.mjs ${[...argv.filter((a) => a !== '--core'), '--core'].join(' ')}`].join('\n');
}

/** test-all with exactly these files, under the same gate as the full suite. Resolves to 0 or 1. */
function spawnRunner(files) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(HERE, 'test-all.mjs'), ...files], { cwd: ROOT, stdio: 'inherit', env: process.env });
    child.on('exit', (code, signal) => {
      const ok = (code ?? (signal ? 1 : 0)) === 0;
      console.log(ok ? `通过：${files.length} 个测试文件。小改动够了；合并大活、打包前仍跑全量 test-all。` : `失败：${files.length} 个测试文件里有没过的（退出码 ${code ?? signal}）。`);
      resolve(ok ? 0 : 1);
    });
  });
}

/** The command. Returns the exit code; the runner is handed in so a test can see what would be run. */
export async function run(argv, { runner = spawnRunner, log = console.log } = {}) {
  const opts = parseArgs(argv);
  let changed = [];
  let basis = '';
  // a name typed wrong must not read as "nothing to run": a file that is not there has to be one git once knew (a deletion)
  const unknown = (opts.files ?? []).map(norm).filter((f) => !fs.existsSync(path.join(ROOT, f)) && !git(['ls-files', '--', f]) && !git(['log', '-1', '--format=%h', '--', f]));
  if (unknown.length) { log(`没有这个文件，git 里也从来没有：${unknown.join('、')}。一个测试都没跑。`); return 2; }
  const ownerOnly = opts.owned && !opts.part && !opts.files && !opts.base;
  if (opts.files) { changed = opts.files.map(norm); basis = '指定的文件'; }
  else if (ownerOnly) { /* no change input: every test the parts own */ }
  else if (!opts.part || opts.base) { const c = changedFiles(opts.base); changed = c.files.map(norm); basis = `相对 ${c.ref.slice(0, 8)}`; }
  const g = await loadGraph(ROOT, changed);
  let sel;
  if (ownerOnly) {
    const owned = ownedTests(readTestParts(), opts.owned).filter((t) => g.tests.includes(t));
    sel = { full: false, reason: null, selected: new Map(owned.map((t) => [t, [`归 ${opts.owned.join('、')}`]])), unmatched: [] };
  } else if (opts.part && !opts.files && !opts.base) {
    sel = { full: false, reason: null, selected: new Map(g.tests.filter((t) => touchesPart(t, opts.part, g)).map((t) => [t, [`部分 ${opts.part}`]])), unmatched: [] };
  } else {
    if (!changed.length) { log(`没有改动（${basis}），不用跑测试。`); return 0; }
    sel = selectAffected({ graph: g.graph, literals: g.literals, walked: g.walked, reads: g.reads, tests: g.tests, changed, part: opts.part, partOf: g.partOf });
  }
  if (opts.owned && !ownerOnly) {
    const keep = new Set(ownedTests(readTestParts(), opts.owned));
    for (const t of [...sel.selected.keys()]) if (!keep.has(t)) sel.selected.delete(t);
    sel.full = false;
  }
  log(ownerOnly ? `归 ${opts.owned.join('、')} 的测试：选了 ${sel.selected.size} / ${g.total} 个测试文件。` : summary(sel, g.total, changed, opts));
  const plan = runPlan(sel, g.total, { core: opts.core });
  if (opts.core && plan.left) log(sel.distance
    ? `--core：按离改动远近取 ${plan.run.length} 个；另有 ${plan.left} 个更远或分不出远近的没跑。`
    : `--core：没有改动可比远近，按文件名取前 ${plan.run.length} 个；另有 ${plan.left} 个没跑。`);
  if (opts.list) {
    for (const f of plan.run ?? [...sel.selected.keys()].sort()) log(`  ${f}`);
    if (plan.refuse) log(opts.core ? plan.refuse : `${plan.refuse}\n${choices(argv.filter((a) => a !== '--list'))}`);
    return 0;
  }
  if (plan.refuse) { log(opts.core ? plan.refuse : `${plan.refuse}\n${choices(argv)}`); return TOO_MANY_EXIT; }
  if (!plan.run.length) { log('没有要跑的测试。'); return 0; }
  return runner(plan.run);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await run(process.argv.slice(2));

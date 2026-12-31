// scripts/dev/test-affected.mjs: choosing the tests a change can affect. Pure parts only, on a small fixture graph.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fullRunReason, literalNames, loadGraph, MAX_LIST_CHARS, rendererReaders, selectAffected, sourcePathLiterals, touchesPart, walkedFolders, wiringReaders } from '../scripts/dev/test-affected.mjs';
import * as ta from '../scripts/dev/test-affected.mjs';

const graph = {
  'shared/util.ts': [],
  'shared/foundation/mood.ts': ['shared/util.ts'],
  'electron/main.ts': ['shared/foundation/mood.ts'],
  'electron/lonely.ts': [],
  'src/ui.ts': ['shared/util.ts'],
  'tests/mood.test.ts': ['shared/foundation/mood.ts'],
  'tests/ui.test.ts': ['src/ui.ts'],
  'tests/slice.test.ts': [],
  'tests/join.test.ts': [],
  'tests/other.test.ts': [],
};
const literals = {
  'tests/slice.test.ts': ['electron/main.ts'],
  'tests/join.test.ts': ['electron/lonely.ts'],
};
const tests = Object.keys(graph).filter((f) => f.startsWith('tests/'));
const partOf = (f) => ({ 'shared/foundation/mood.ts': 'mood', 'src/ui.ts': 'stage', 'electron/main.ts': 'core' }[f] ?? null);

test('a shared util reaches every test that imports it, directly or through other files', () => {
  const r = selectAffected({ graph, literals, tests, changed: ['shared/util.ts'] });
  assert.equal(r.full, false);
  // slice.test.ts reads electron/main.ts, which imports shared/foundation/mood.ts, which imports the util: reached through a literal plus imports
  assert.deepEqual([...r.selected.keys()].sort(), ['tests/mood.test.ts', 'tests/slice.test.ts', 'tests/ui.test.ts']);
  assert.deepEqual(r.selected.get('tests/mood.test.ts'), ['shared/util.ts']);
});

test('a test that only slices a source file by its path is chosen when that file changes', () => {
  const r = selectAffected({ graph, literals, tests, changed: ['electron/main.ts'] });
  assert.deepEqual([...r.selected.keys()].sort(), ['tests/slice.test.ts']);
  const none = selectAffected({ graph, literals, tests, changed: ['docs/readme.md'] });
  assert.equal(none.selected.size, 0);
  assert.deepEqual(none.unmatched, ['docs/readme.md']);
});

test('a changed test file runs itself; a changed file nobody uses is reported, not silently dropped', () => {
  const r = selectAffected({ graph, literals, tests, changed: ['tests/other.test.ts', 'src\\ui.ts'] });
  assert.deepEqual([...r.selected.keys()].sort(), ['tests/other.test.ts', 'tests/ui.test.ts']);
  assert.deepEqual(selectAffected({ graph, literals, tests, changed: ['shared/orphan.ts'] }).unmatched, ['shared/orphan.ts']);
});

test('changes that can touch every test run everything and say why', () => {
  for (const f of ['package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'tsconfig.node.json', 'scripts/dev/test-all.mjs']) {
    assert.ok(fullRunReason([f]).includes(f), f);
    const r = selectAffected({ graph, literals, tests, changed: [f, 'shared/util.ts'] });
    assert.equal(r.full, true);
    assert.equal(r.selected.size, tests.length);
  }
  assert.equal(fullRunReason(['electron/main.ts', 'docs/a.md', 'scripts/dev/heavy.mjs']), null);
  assert.equal(fullRunReason(['tests/helpers/x.ts', 'tests/fixtures/y.json']), null, 'shared test files are followed to their readers');
});

test('source path literals: plain, with ../, joined pieces; not URLs, absolute paths or templates', () => {
  const text = [
    "readFileSync('electron/main.ts')",
    "readFile(new URL('../src/main.ts', import.meta.url))",
    "path.join(root, 'shared', 'mood', 'core.ts')",
    "path.resolve(here, '..', 'electron')",
    "const a = 'https://example.com/a/b.ts'; const b = '/etc/x/y'; const c = `src/${name}/z.ts`; const d = 'just words'",
  ].join('\n');
  const found = sourcePathLiterals(text);
  assert.ok(found.includes('electron/main.ts'));
  assert.ok(found.includes('src/main.ts'));
  assert.ok(found.includes('shared/mood/core.ts'));
  assert.ok(!found.some((l) => l.includes('example.com') || l.startsWith('/') || l.includes('$')));
  assert.ok(!found.includes('just words'));
});

test('a test that walks a whole top-level folder is chosen when anything under that folder changes', async () => {
  const text = [
    "walk('tests');",
    "for (const entry of readdirSync(path.join(root, 'src'), { recursive: true })) {}",
    "const files = filesUnder('electron').filter(Boolean);",
    "const scripts = await readdir(path.join(root, 'scripts'));",
    "const tmp = readdirSync(dir); const word = 'tests'; walk(somewhere); readdirSync(path.join(tmp, 'out'));",
  ].join('\n');
  assert.deepEqual(walkedFolders(text).sort(), ['electron', 'scripts', 'src', 'tests']);
  assert.deepEqual(walkedFolders("const a = 'tests'; readdirSync(tmp); join(root, 'src')"), [], 'a folder name that is not walked is not one');
  const graph = { 'tests/scan.test.ts': [], 'tests/new.test.mjs': [], 'tests/other.test.ts': [], 'src/a.ts': [] };
  const tests = ['tests/scan.test.ts', 'tests/new.test.mjs', 'tests/other.test.ts'];
  const walked = { 'tests/scan.test.ts': walkedFolders("walk('tests')") };
  const chosen = selectAffected({ graph, walked, tests, changed: ['tests/new.test.mjs'] });
  assert.deepEqual([...chosen.selected.keys()].sort(), ['tests/new.test.mjs', 'tests/scan.test.ts']);
  assert.deepEqual([...selectAffected({ graph, walked, tests, changed: ['src/a.ts'] }).selected.keys()], [], 'another folder is not its');
  // the repository itself: a changed test file brings the check that reads every test file (it failed in a candidate's full run, not here)
  const real = await loadGraph();
  const picked = selectAffected({ graph: real.graph, literals: real.literals, walked: real.walked, tests: real.tests, changed: ['tests/look-launch.test.mjs'] });
  assert.ok(picked.selected.has('tests/edition-literals.test.ts'), 'the names-in-tests check runs when a test file changes');
  assert.ok(!real.literals['tests/edition-literals.test.ts'].includes('tests'), 'a walk is not a literal: part ownership does not read it');
});

test('a literal names a file, a file ending, or a folder holding it', () => {
  assert.equal(literalNames('electron/main.ts', 'electron/main.ts'), true);
  assert.equal(literalNames('src/main.ts', 'electron/main.ts'), false);
  assert.equal(literalNames('electron/mood', 'electron/mood/a.ts'), true);
  assert.equal(literalNames('electron/moo', 'electron/mood/a.ts'), false);
});

test('--part: tests that import a file of the part, alone or overlapped with a change', () => {
  assert.equal(touchesPart('tests/mood.test.ts', 'mood', { graph, literals, partOf }), true);
  assert.equal(touchesPart('tests/ui.test.ts', 'mood', { graph, literals, partOf }), false);
  assert.equal(touchesPart('tests/slice.test.ts', 'core', { graph, literals, partOf }), true, 'by literal');
  const r = selectAffected({ graph, literals, tests, changed: ['shared/util.ts'], part: 'stage', partOf });
  assert.deepEqual([...r.selected.keys()], ['tests/ui.test.ts']);
});

test('a test that reads the wiring through tests/helpers/wiring-source.ts is chosen when main.ts or any wiring file changes', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wiring-readers-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    'electron/main.ts': 'export const main = 1;\n',
    'electron/wiring/x-wiring.ts': 'export const x = 1;\n',
    'electron/other.ts': 'export const o = 1;\n',
    'tests/helpers/wiring-source.ts': 'export const wiringSource = () => "";\n',
    'tests/helpers/indirect.ts': "import { wiringSource } from './wiring-source';\nexport const i = wiringSource;\n",
    'tests/reads.test.ts': "import { wiringSource } from './helpers/wiring-source';\nwiringSource();\n",
    'tests/reads-indirect.test.ts': "import { i } from './helpers/indirect';\ni();\n",
    'tests/plain.test.ts': "import '../electron/other';\n",
  };
  for (const [p, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), t); }
  const g = await loadGraph(root);
  assert.deepEqual(Object.keys(wiringReaders(g.graph, g.tests)).sort(), ['tests/reads-indirect.test.ts', 'tests/reads.test.ts']);
  const pick = (changed) => [...selectAffected({ graph: g.graph, literals: g.literals, tests: g.tests, changed }).selected.keys()].sort();
  assert.deepEqual(pick(['electron/wiring/x-wiring.ts']), ['tests/reads-indirect.test.ts', 'tests/reads.test.ts']);
  assert.deepEqual(pick(['electron/main.ts']), ['tests/reads-indirect.test.ts', 'tests/reads.test.ts']);
  assert.deepEqual(pick(['electron/other.ts']), ['tests/plain.test.ts'], 'an unrelated file does not select them');
});

test('a test that reads the renderer through tests/helpers/renderer-source.ts is chosen when src/main.ts or any src/wiring file changes', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'renderer-readers-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    'src/main.ts': 'export const main = 1;\n',
    'src/wiring/x-wiring.ts': 'export const x = 1;\n',
    'src/other.ts': 'export const o = 1;\n',
    'tests/helpers/renderer-source.ts': 'export const rendererSource = () => "";\n',
    'tests/reads.test.ts': "import { rendererSource } from './helpers/renderer-source';\nrendererSource();\n",
    'tests/plain.test.ts': "import '../src/other';\n",
  };
  for (const [p, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), t); }
  const g = await loadGraph(root);
  assert.deepEqual(Object.keys(rendererReaders(g.graph, g.tests)), ['tests/reads.test.ts']);
  const pick = (changed) => [...selectAffected({ graph: g.graph, literals: g.literals, tests: g.tests, changed }).selected.keys()].sort();
  assert.deepEqual(pick(['src/wiring/x-wiring.ts']), ['tests/reads.test.ts']);
  assert.deepEqual(pick(['src/main.ts']), ['tests/reads.test.ts']);
  assert.deepEqual(pick(['src/other.ts']), ['tests/plain.test.ts'], 'an unrelated file does not select it');
});

/** A throw-away repository with these files; the choice for a list of changed files. */
async function repo(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'affected-readers-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [p, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), t); }
  const g = await loadGraph(root);
  return (changed) => {
    const sel = selectAffected({ graph: g.graph, literals: g.literals, walked: g.walked, reads: g.reads, tests: g.tests, changed: [changed] });
    return { sel, chosen: [...sel.selected.keys()].sort() };
  };
}
const q = (s) => `'${s}'`;

test('a golden, a fixture, a helper or a generated list selects the tests that really read it, not everything', async t => {
  const pick = await repo(t, {
    'tests/fixtures/shape-golden.json': '{}',
    'tests/fixtures/sets/one.txt': 'x',
    'tests/helpers/golden.ts': `export const golden = () => read(join(here, '..', 'fixtures', ${q('shape-golden.json')}));\n`,
    'tests/helpers/unused.ts': 'export const u = 1;\n',
    'scripts/dev/list.json': '[]',
    'scripts/dev/list-reader.mjs': `export const list = () => read(join(HERE, ${q('list.json')}));\n`,
    'tests/through-helper.test.ts': "import './helpers/golden';\n",
    'tests/direct.test.ts': `read(join(here, ${q('fixtures')}, ${q('shape-golden.json')}));\n`,
    'tests/folder.test.ts': `for (const n of names) read(join(here, ${q('fixtures')}, ${q('sets')}, n));\n`,
    'tests/list.test.ts': "import '../scripts/dev/list-reader.mjs';\n",
    'tests/unrelated.test.ts': 'export {};\n',
  });
  const golden = pick('tests/fixtures/shape-golden.json');
  assert.equal(golden.sel.full, false);
  assert.deepEqual(golden.chosen, ['tests/direct.test.ts', 'tests/through-helper.test.ts']);
  assert.deepEqual(pick('tests/helpers/golden.ts').chosen, ['tests/through-helper.test.ts']);
  assert.deepEqual(pick('tests/fixtures/sets/one.txt').chosen, ['tests/folder.test.ts'], 'a name built at run time: who names the folder');
  assert.deepEqual(pick('scripts/dev/list.json').chosen, ['tests/list.test.ts']);
  const unused = pick('tests/helpers/unused.ts');
  assert.deepEqual([unused.chosen, unused.sel.unmatched], [[], ['tests/helpers/unused.ts']], 'nobody reads it: said, not replaced by everything');
});

test('a source file read through a helper or a check script selects the test that loads them', async t => {
  const pick = await repo(t, {
    'electron/read-by-path.ts': 'export const a = 1;\n',
    'electron/surface.ts': 'export const b = 1;\n',
    'src/scanned.ts': 'export const c = 1;\n',
    'tests/helpers/slice.ts': `export const s = () => read(${q('electron/read-by-path.ts')});\n`,
    'scripts/dev/surface.mjs': `export const entry = ${q('electron/surface.ts')};\n`,
    'scripts/dev/scan.mjs': `export const files = () => execFileSync('git', ['ls-files', '--', ${q('src/')}]);\n`, // own-git-ok: the text of a made-up script
    'tests/slice.test.ts': "import './helpers/slice';\n",
    'tests/surface.test.ts': "import '../scripts/dev/surface.mjs';\n",
    'tests/scan.test.ts': "import '../scripts/dev/scan.mjs';\n",
  });
  assert.deepEqual(pick('electron/read-by-path.ts').chosen, ['tests/slice.test.ts']);
  assert.deepEqual(pick('electron/surface.ts').chosen, ['tests/surface.test.ts']);
  assert.deepEqual(pick('src/scanned.ts').chosen, ['tests/scan.test.ts']);
});

test('a stylesheet or page selects the tests that read or render it, not every importer of the module holding it', async t => {
  const pick = await repo(t, {
    'src/base.css': 'a{}',
    'src/page.css': '@import "./base.css";\n',
    'src/page.ts': "import './page.css';\nexport const p = 1;\n",
    'src/other.html': '<p></p>',
    'tests/renders.test.ts': "import { chromium } from 'playwright';\nimport '../src/page';\n",
    'tests/bundles.test.ts': "import { build } from 'esbuild';\nimport '../src/page';\nbuild({ bundle: true });\n",
    'tests/reads.test.ts': `read(${q('src/base.css')});\n`,
    'tests/only-imports.test.ts': "import '../src/page';\n",
    'tests/one-slice.test.ts': "import { transformSync } from 'esbuild';\nimport '../src/page';\n",
    'tests/html.test.ts': `read(join(root, ${q('src')}, ${q('other.html')}));\n`,
  });
  const base = pick('src/base.css');
  assert.deepEqual(base.chosen, ['tests/bundles.test.ts', 'tests/reads.test.ts', 'tests/renders.test.ts']);
  assert.deepEqual(base.sel.notRendered, ['tests/one-slice.test.ts', 'tests/only-imports.test.ts'], 'what was left out is named');
  assert.deepEqual(pick('src/page.css').chosen, ['tests/bundles.test.ts', 'tests/renders.test.ts']);
  assert.deepEqual(pick('src/other.html').chosen, ['tests/html.test.ts']);
  assert.ok(pick('src/page.ts').chosen.includes('tests/only-imports.test.ts'), 'code still selects its importers');
});

test('a stylesheet of the real app selects the browser tests of its page', async () => {
  const real = await loadGraph();
  const sel = selectAffected({ graph: real.graph, literals: real.literals, walked: real.walked, reads: real.reads, tests: real.tests, changed: ['src/settings/home.css'] });
  for (const t of ['tests/home-panel.test.mjs', 'tests/control-chat-layout.test.mjs', 'tests/ui-theme-scan.test.ts']) assert.ok(sel.selected.has(t), t);
  assert.ok(sel.selected.size < 60, `${sel.selected.size} tests for one stylesheet`);
  assert.ok(sel.distance.get('tests/home-panel.test.mjs') === 1, 'a render is as close as a read, so --core keeps it');
});

const picked = (entries, extra = {}) => ({ full: false, reason: null, unmatched: [], selected: new Map(entries.map(([t]) => [t, ['src/a.ts']])), distance: new Map(entries), ...extra });
const many = (n) => Array.from({ length: n }, (_, i) => [`tests/some-part-of-the-app-${String(i).padStart(4, '0')}.test.ts`, 2]);

test('nearly everything is never run by itself; --core takes the closest, and says what it left', () => {
  assert.ok(ta.runPlan, 'there is a plan step between choosing and running');
  assert.deepEqual(ta.runPlan(picked([['tests/b.test.ts', 2], ['tests/a.test.ts', 1]]), 2000), { run: ['tests/a.test.ts', 'tests/b.test.ts'], left: 0 });
  const long = ta.runPlan(picked(many(1307)), 2000);
  assert.equal(long.run, undefined);
  assert.match(long.refuse, /1307 \/ 2000 .*一个都没跑/);
  assert.ok(!long.refuse.includes('\n'), 'one line');
  assert.equal(ta.runPlan(picked(many(3), { full: true, reason: 'package.json 变了' }), 3).run, undefined);
  const core = ta.runPlan(picked([...many(1307), ['tests/z-near.test.ts', 1]]), 2000, { core: true });
  assert.equal(core.run.length, ta.CORE_LIMIT);
  assert.ok(core.run.includes('tests/z-near.test.ts'), 'the closest first');
  assert.equal(core.left, 1308 - ta.CORE_LIMIT);
  assert.ok(MAX_LIST_CHARS < 32_767, 'the Windows limit, with room for node and its flags');
});

test('the command: a change that touches everything exits with its own code, runs nothing and offers the two choices', async () => {
  assert.ok(ta.run, 'the command can be driven with a stand-in runner'); // before this existed, the command started the full suite here
  const out = [];
  const ran = [];
  const io = { log: (l) => out.push(l), runner: async (files) => { ran.push(files); return 0; } };
  assert.equal(await ta.run(['--files', 'package.json'], io), ta.TOO_MANY_EXIT);
  assert.equal(ran.length, 0);
  assert.ok(![0, 1, 2].includes(ta.TOO_MANY_EXIT));
  assert.match(out.join('\n'), /一个都没跑[\s\S]*node scripts\/dev\/test-all\.mjs[\s\S]*--files package\.json --core/);
  assert.equal(await ta.run(['--files', 'package.json', '--core'], io), 0);
  assert.equal(ran.length, 1);
  assert.ok(ran[0].length > 0 && ran[0].length <= ta.CORE_LIMIT, `${ran[0].length} files`);
  assert.equal(await ta.run(['--files', 'package.json', '--list'], io), 0);
  assert.equal(ran.length, 1, '--list runs nothing');
});

test('an import written inside a string (an esbuild stdin entry) is an edge: stylesheet, fixture and module', async t => {
  const pick = await repo(t, {
    'src/style.css': 'a{}',
    'src/Panel.ts': 'export const Panel = 1;\n',
    'tests/fixtures/harness.ts': 'export {};\n',
    'tests/entry.test.ts': `import { build } from 'esbuild';\nbuild({ bundle: true, stdin: { contents: "import '../src/style.css'; import './fixtures/harness'; import { Panel } from '../src/Panel';", resolveDir: here } });\n`,
    'tests/from-root.test.ts': `build({ stdin: { contents: ${q('export * from "./src/Panel";')}, resolveDir: root } });\n`,
    'tests/unrelated.test.ts': 'export {};\n',
  });
  assert.deepEqual(pick('src/style.css').chosen, ['tests/entry.test.ts']);
  assert.deepEqual(pick('tests/fixtures/harness.ts').chosen, ['tests/entry.test.ts']);
  assert.deepEqual(pick('src/Panel.ts').chosen, ['tests/entry.test.ts', 'tests/from-root.test.ts']);
});

test('the real browser tests that bundle a string entry are chosen by what that entry imports', async () => {
  const real = await loadGraph();
  const chosen = (changed) => selectAffected({ graph: real.graph, literals: real.literals, walked: real.walked, reads: real.reads, tests: real.tests, changed: [changed] }).selected;
  const style = chosen('src/settings/style.css');
  for (const t of ['tests/control-chat-layout.test.mjs', 'tests/capability-coverage.test.ts']) assert.ok(style.has(t), t);
  assert.ok(chosen('tests/fixtures/soft-layer-page-harness.ts').has('tests/soft-layer-page.test.ts'));
  assert.ok(chosen('src/memory/HerDayPanel.ts').has('tests/her-day-page-panel.test.ts'));
});

test('--core for a change that touches everything takes the tests that read the file, never the alphabet', async t => {
  const pick = await repo(t, {
    'package.json': '{}',
    'tsconfig.json': '{}',
    'tests/helpers/version.ts': `export const v = () => read(join(root, ${q('package.json')}));\n`,
    'tests/a-unrelated.test.ts': 'export {};\n',
    'tests/x-helper.test.ts': "import './helpers/version';\n",
    'tests/z-direct.test.ts': `read(join(root, ${q('package.json')}));\n`,
  });
  const { sel } = pick('package.json');
  assert.equal(sel.full, true);
  assert.deepEqual(ta.runPlan(sel, 3, { core: true }), { run: ['tests/x-helper.test.ts', 'tests/z-direct.test.ts'], left: 1 });
  const none = ta.runPlan(pick('tsconfig.json').sel, 3, { core: true });
  assert.equal(none.run, undefined, 'nothing to rank: it does not pass off a slice of the alphabet as the closest');
  assert.match(none.refuse, /一个都没跑.*test-all/);
});

test('--core for package.json on the real repository holds the version check', async () => {
  const out = [];
  const ran = [];
  await ta.run(['--files', 'package.json', '--core'], { log: (l) => out.push(l), runner: async (files) => { ran.push(...files); return 0; } });
  assert.ok(ran.includes('tests/version-shown.test.ts'), `${ran.length} files`);
});

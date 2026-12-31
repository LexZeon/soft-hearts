// Who reads a changed file, for scripts/dev/test-affected.mjs (docs/claude/2026-12-21-test-affected-readers.md): a test reads what
// it imports, what a path in it names (or in a helper, fixture or check script it loads), what those walk, and, for shared test files,
// generated lists, stylesheets and pages, what names the file.
// Pure except readReadFacts.
import fs from 'node:fs';
import path from 'node:path';
import { resolveImport } from './structure-inventory.mjs';

const LITERAL_RE = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const FILE_NAME = /^[\w@.\-/\\]*[\w@\-]\.[A-Za-z][A-Za-z0-9]{0,7}$/;
const PAGE_TOOL = /(?:from\s*|import\(\s*|import\s+|require\(\s*)['"](?:playwright(?:-core)?|@playwright\/test|vite|jsdom|happy-dom|electron|\.\/helpers\/test-browser(?:\.ts)?)['"]/;
const CODE = /\.(?:ts|tsx|mts|mjs|cjs|js)$/;
const SHARED_TEST_FILE = /^tests\/(?:helpers|fixtures)\//;
const TOOL_FILE = /^(?:tests\/(?:helpers|fixtures)|scripts)\//;
export const isPageFile = (f) => /\.(?:css|html)$/.test(f);

/** File-name-like string literals ('x.json', 'fixtures/x.json'), whether or not they hold a "/". */
export function fileNameLiterals(text) {
  const out = new Set();
  for (const m of text.matchAll(LITERAL_RE)) {
    if (!FILE_NAME.test(m[2])) continue;
    out.add(m[2].replace(/\\/g, '/').replace(/^(?:\.\.?\/)+/, ''));
  }
  return [...out];
}

/** Every run of whole segments of a path: exactly the strings literalNames(run, file) accepts. */
export function segmentRuns(file) {
  const s = file.split('/');
  const out = [];
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j <= s.length; j++) out.push(s.slice(i, j).join('/'));
  return out;
}

/** Does a file-name literal name this file? Its last segment is the file's name and any folders before it agree. */
export const namesFile = (literal, file) => file === literal || file.endsWith(`/${literal}`);

/** May a file be taken to load `file` just because it names it? Shared test files, the generated lists under scripts/, pages and
 *  stylesheets. Not documents (every README.md has the same name) and not other code, which imports or a path reaches. */
export function readableByName(file) { return SHARED_TEST_FILE.test(file) || isPageFile(file) || (file.startsWith('scripts/') && !CODE.test(file) && !file.endsWith('.md')); }
function readerAllowed(reader, file) {
  if (reader === file) return false;
  if (file.startsWith('tests/') || file.startsWith('scripts/')) return reader.startsWith('tests/') || reader.startsWith('scripts/');
  // a page or stylesheet of the app: lists of source paths in scripts (structure-parts.mjs) are not loading it
  return !reader.startsWith('scripts/');
}
export function readersByName(file, names, graph = {}) {
  const base = file.slice(file.lastIndexOf('/') + 1);
  // a name several files have ('index.html') names none of them: the literal has to say the folder too
  const shared = Object.keys(graph).filter((f) => f === base || f.endsWith(`/${base}`)).length > 1;
  return Object.keys(names).filter((r) => readerAllowed(r, file) && names[r].some((l) => (l === base ? !shared || file === base : l.endsWith(`/${base}`) && namesFile(l, file))));
}

/** Readers of the folder of a fixture whose name is built at run time: who names the folder itself. */
export function folderReaders(file, words) {
  if (!SHARED_TEST_FILE.test(file)) return [];
  const folder = file.split('/').at(-2);
  return Object.keys(words).filter((r) => r.startsWith('tests/') && words[r].includes(folder));
}

/** Folders a script lists through git: the 'src/' or 'shared/voice/' specs on the line of an ls-files call. */
export function listedFolders(text) {
  const lines = text.split('\n').filter((l) => l.includes('ls-files'));
  return [...new Set(lines.flatMap((l) => [...l.matchAll(/['"]((?:electron|shared|src|tests|scripts)(?:\/[\w-]+)*)\/['"]/g)].map((m) => m[1])))];
}

/** Does this file render a page: a browser or a vite server, or an esbuild bundle (a transpile of one slice of source is not). */
export function rendersPages(text) { return PAGE_TOOL.test(text) || (/['"]esbuild['"]/.test(text) && /\bbundle\s*:\s*true/.test(text)); }

/** The test and the helpers, fixtures and check scripts it loads, by import (not the app's own code). */
export function ownAndHelpers(test, graph) {
  const seen = new Set([test]);
  const queue = [test];
  while (queue.length) for (const to of graph[queue.pop()] ?? []) if (TOOL_FILE.test(to) && CODE.test(to) && !seen.has(to)) { seen.add(to); queue.push(to); }
  return [...seen];
}

/** Stylesheet @import and page src/href edges, which the import parser does not see. */
export function pageEdges(file, text, fileSet) {
  const specs = file.endsWith('.css')
    ? [...text.matchAll(/@import\s+(?:url\()?\s*['"]([^'"\n]+)['"]/g)].map((m) => m[1])
    : [...text.matchAll(/\b(?:src|href)\s*=\s*['"]([^'"\n#?]+)['"]/g)].map((m) => m[1]);
  return specs.filter((s) => !/^[a-z]+:/i.test(s))
    .map((s) => path.posix.normalize(s.startsWith('/') ? s.slice(1) : path.posix.join(path.posix.dirname(file), s)))
    .filter((to) => fileSet.has(to));
}

// import / from / require of a relative path, also with escaped quotes
const SPECIFIER = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*\\?(['"])(\.\.?\/[^'"\\\n]*)\\?\1/g;

/** Imports written anywhere in a test-side file, strings and templates included: an esbuild `stdin: { contents: "import '../src/a.css'" }`
 *  entry, a page script. The import parser sees none of them. Resolved against the file's folder, else the repository root. */
export function writtenImports(file, text, fileSet) {
  const found = [...text.matchAll(SPECIFIER)].map((m) => resolveImport(file, m[2], fileSet) ?? resolveImport('root', m[2], fileSet));
  return [...new Set(found.filter((to) => to && to !== file))];
}

/**
 * What the sources say about reading: names {file: [file-name literals]} of every code file, words {file: [short literals]} of the
 * test side, pageTests (tests that bundle or render, themselves or through a helper), and the extra graph edges of pages
 * and of imports written in strings (gone: changed files that no longer exist).
 */
export function readReadFacts(root, graph, tests, gone = []) {
  const names = {};
  const words = {};
  const renders = new Set();
  const listers = new Set();
  const fileSet = new Set(Object.keys(graph));
  const edges = {};
  const known = new Set([...fileSet, ...gone]);
  for (const file of fileSet) {
    if (!CODE.test(file) && !isPageFile(file)) continue;
    let text;
    try { text = fs.readFileSync(path.join(root, file), 'utf8'); } catch { continue; }
    if (isPageFile(file)) { const to = pageEdges(file, text, fileSet); if (to.length) edges[file] = to; continue; }
    if (/^(?:tests|scripts)\//.test(file)) { const to = writtenImports(file, text, known); if (to.length) edges[file] = to; }
    const found = fileNameLiterals(text);
    if (found.length) names[file] = found;
    if (/\breaddir(?:Sync)?\b/.test(text)) listers.add(file);
    if (file.startsWith('tests/')) {
      words[file] = [...new Set([...text.matchAll(LITERAL_RE)].map((m) => m[2]).filter((w) => /^[\w.-]+$/.test(w)))];
      if (rendersPages(text)) renders.add(file);
    }
  }
  const all = { ...graph };
  for (const [from, tos] of Object.entries(edges)) all[from] = [...new Set([...all[from], ...tos])];
  const pageTests = new Set(tests.filter((t) => ownAndHelpers(t, all).some((f) => renders.has(f))));
  return { names, words, pageTests, listers, edges };
}

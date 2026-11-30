// I-246 step 1, proof 1 ("words unchanged"): every user-visible sentence of this edition that names the product, its folders, its
// shortcuts or the agent, collected from the code that shows it. tests/edition-words.test.ts compares the result with
// tests/fixtures/edition-words-golden.json (recorded BEFORE the edition file existed) byte for byte, and runs the same collector under a
// made-up test edition (tests/helpers/edition-override-hook.mjs) to show which Claude-edition names are still written into the code.
//
//   node node_modules/tsx/dist/cli.mjs tests/helpers/edition-words.ts --print [--full]   JSON to stdout
//   node node_modules/tsx/dist/cli.mjs tests/helpers/edition-words.ts --write     re-record the golden (only when a sentence really changes)
//
// Sections:
//   ui        the copy tables rendered through the real t(), zh-CN and en (not grepped: what the windows put on screen). The golden keeps
//             the keys that name the edition; --full adds every other key (4000+), which step 1 compared once by hand (its record).
//   exports   string values exported by every shared/ module and by the identity, profile and channel modules, deep inside plain data.
//   channel   what the user's agent is given: the internal channel's tool list and initialize reply, the copyable registration text.
//   rendered  every string expression in electron/, shared/, src/ and the user-path scripts rendered with the real values of the name constants
//             (a template `${ASSISTANT_NAME} 助手` becomes "Claude 助手"), kept when it names the edition; per file, sorted. Host messages,
//             dialogs and notices that never go through t() are built this way, so they are covered without starting Electron.
//   launchers the output lines (not comments) of the install-path PowerShell and .cmd launchers that name the edition, as written.
//   data      the edition names in package.json and the channel catalog.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const GOLDEN_FILE = 'tests/fixtures/edition-words-golden.json';
/** The Claude edition's names (product, folders, ids, agent). A string that holds one of these is collected. */
export const EDITION_TOKENS = /Claude|soft hearts next|soft-hearts-next|soft-hearts-claude|io\.softhearts\.next/;
/** The modules whose exported values name the edition. Their own source is read through `exports`, not `rendered`. */
const NAME_MODULES = ['shared/foundation/assistant-name.ts', 'scripts/lib/app-identity.mjs', 'electron/profile.ts', 'scripts/agent-channel-wire.mjs',
  'electron/safety/agent-channel/credentials.ts', 'electron/safety/agent-channel/setup-text.ts'];
/** Optional name modules: picked up when they exist (the edition file's loader, I-246). */
const OPTIONAL_NAME_MODULES = /^shared\/foundation\/edition[\w-]*\.(?:mjs|ts)$/;
/**
 * The scripts a user's install, start, update or agent runs, whose words a user can see. The repository's own tools (scripts/dev, the
 * smoke runs, probes, measuring and release scripts, the maintainer's experience and pre-trial folders) are not part of the app, and
 * some name the maintainer's private folders on purpose, so they are not collected (this golden is exported with the tests). A new
 * script on a user's path is added here.
 */
const USER_PATH_SCRIPTS = ['scripts/agent-channel-wire.mjs', 'scripts/build-electron.mjs', 'scripts/claude-discovery.mjs', 'scripts/codex-discovery.mjs',
  'scripts/dev.mjs', 'scripts/package.mjs', 'scripts/pin-delivery.mjs', 'scripts/prepare-bundled-assets.mjs', 'scripts/setup-platform.mjs', 'scripts/setup.mjs',
  'scripts/soft-hearts-assistant-mcp.mjs', 'scripts/soft-hearts-mcp.mjs', 'scripts/soft-hearts-task-mcp.mjs', 'scripts/source-profile.mjs',
  'scripts/update-desktop.mjs', 'scripts/verify-bundled-assets.mjs', 'scripts/lib/desktop-profiles.mjs', 'scripts/lib/frozen-inputs.mjs'];
/** The PowerShell launchers of the install and start path (with the .cmd and .ps1 files at the top of the repository). */
const USER_PATH_LAUNCHERS = ['scripts/desktop-shortcut-offer.ps1', 'scripts/desktop-shortcut.ps1', 'scripts/setup.ps1', 'scripts/start-gate.ps1'];
const SKIP_DIRS =new Set(['node_modules', 'dist', 'dist-electron', 'build', 'out', 'release', '.git', '.local']);

const rel = (file: string) => path.relative(ROOT, file).replace(/\\/g, '/');
function walk(top: string, keep: (file: string) => boolean): string[] {
  const out: string[] = [];
  const visit = (dir: string) => {
    let entries;
    try { entries = readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const next = dir ? dir + '/' + entry.name : entry.name;
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) visit(next); }
      else if (entry.isFile() && keep(next)) out.push(next);
    }
  };
  visit(top);
  return out.sort();
}
const CODE = /\.(?:ts|mts|mjs|js|cjs)$/;
const isDeclaration = (file: string) => /\.d\.m?ts$/.test(file);
const importFile = (file: string) => import(pathToFileURL(path.join(ROOT, file)).href);

/** Deep strings that name the edition inside a value: { 'path': text }. Plain objects and arrays only; functions and classes skipped. */
function namedStrings(value: unknown, at: string, out: Record<string, string>, depth = 0): void {
  if (typeof value === 'string') { if (EDITION_TOKENS.test(value)) out[at] = value; return; }
  if (!value || typeof value !== 'object' || depth > 5) return;
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return;
  for (const [key, inner] of Object.entries(value)) namedStrings(inner, at + '.' + key, out, depth + 1);
}

async function collectExports(): Promise<Record<string, Record<string, string>>> {
  const files = [
    // The edition file's loader is the source of the names, not a sentence: its values reach the screen through the modules below.
    ...walk('shared', f => CODE.test(f) && !isDeclaration(f) && !OPTIONAL_NAME_MODULES.test(f)),
    ...NAME_MODULES.filter(f => !f.startsWith('shared/')),
  ];
  const out: Record<string, Record<string, string>> = {};
  for (const file of [...new Set(files)].sort()) {
    let mod: Record<string, unknown>;
    try { mod = await importFile(file); } catch { continue; }
    const found: Record<string, string> = {};
    for (const [name, value] of Object.entries(mod)) namedStrings(value, name, found);
    if (Object.keys(found).length) out[file] = Object.fromEntries(Object.entries(found).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  }
  return out;
}

async function collectUi(full: boolean): Promise<Record<string, Record<string, [string, string]>>> {
  const { builtInCopy, UI_LANGUAGES } = await import('../../shared/foundation/ui-languages');
  const { setUiLanguage, t } = await import('../../shared/foundation/ui-language');
  const keys = new Set<string>();
  for (const entry of UI_LANGUAGES) for (const key of Object.keys(builtInCopy(entry.id) ?? {})) keys.add(key);
  const named: Record<string, [string, string]> = {}, other: Record<string, [string, string]> = {};
  try {
    for (const key of [...keys].sort()) {
      setUiLanguage('zh-CN'); const zh = t(key);
      setUiLanguage('en'); const en = t(key);
      (EDITION_TOKENS.test(zh) || EDITION_TOKENS.test(en) || EDITION_TOKENS.test(key) ? named : other)[key] = [zh, en];
    }
  } finally { setUiLanguage('zh-CN'); }
  return full ? { named, other } : { named };
}

async function collectChannel(): Promise<Record<string, unknown>> {
  const shim = await importFile('scripts/soft-hearts-mcp.mjs');
  const catalog = shim.loadToolCatalog(path.join(ROOT, 'scripts'));
  const replies: unknown[] = [];
  const server = shim.createMcpServer({ catalog, connection: { request: async () => ({ ok: true }) }, respond: (r: unknown) => replies.push(r) });
  await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  const setup = await importFile('electron/safety/agent-channel/setup-text.ts');
  const launch = { command: 'C:\\app\\app.exe', args: ['C:\\app\\resources\\agent-channel\\soft-hearts-mcp.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } };
  // The edition's own two profile folders and a test folder (I-246 step 3: the development name goes with the edition file's folder).
  const { EDITION } = await importFile('shared/foundation/edition.mjs');
  const names = [`C:\\Users\\u\\AppData\\Roaming\\${EDITION.product.profileFolders.stable}`, `C:\\Users\\u\\AppData\\Roaming\\${EDITION.product.profileFolders.development}`, '/tmp/profile']
    .map(dir => setup.agentServerName(dir));
  return {
    tools: shim.toolList(catalog).map((tool: { name: string; title: string; description: string }) => [tool.name, tool.title, tool.description]),
    initialize: replies[0],
    serverNames: names,
    setupSnippets: names.map(name => setup.setupSnippets(launch, name)),
    registration: setup.registrationArguments(launch, names[0]),
  };
}

type Known = Map<string, unknown>;
async function knownNames(): Promise<Known> {
  const known: Known = new Map();
  const files = [...NAME_MODULES, ...walk('shared/foundation', f => OPTIONAL_NAME_MODULES.test(f))];
  for (const file of files) {
    let mod: Record<string, unknown>;
    try { mod = await importFile(file); } catch { continue; }
    for (const [name, value] of Object.entries(mod)) if (typeof value !== 'function' && !known.has(name)) known.set(name, value);
  }
  return known;
}

/** The value of `A` or `A.b.c` when A is a known name constant and the result is a string. */
function knownValue(node: ts.Node, known: Known): string | undefined {
  const parts: string[] = [];
  let cur: ts.Node = node;
  while (ts.isPropertyAccessExpression(cur)) { parts.unshift(cur.name.text); cur = cur.expression; }
  if (!ts.isIdentifier(cur) || !known.has(cur.text)) return undefined;
  let value = known.get(cur.text);
  for (const part of parts) value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined;
  return typeof value === 'string' ? value : undefined;
}
const isStringPiece = (node: ts.Node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node);
/** Renders a string expression: literals as written, known constants by value, anything else as ⟨its source⟩. */
function render(node: ts.Node, sf: ts.SourceFile, known: Known): string {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => render(span.expression, sf, known) + span.literal.text).join('');
  if (ts.isParenthesizedExpression(node)) return render(node.expression, sf, known);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken && isStringy(node, known))
    return render(node.left, sf, known) + render(node.right, sf, known);
  const value = knownValue(node, known);
  return value ?? '⟨' + node.getText(sf) + '⟩';
}
function isStringy(node: ts.Node, known: Known): boolean {
  if (isStringPiece(node)) return true;
  if (ts.isParenthesizedExpression(node)) return isStringy(node.expression, known);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return isStringy(node.left, known) || isStringy(node.right, known);
  return knownValue(node, known) !== undefined;
}
/** Not a value use: names being declared, imported, exported, used as property names or in types. */
function isNameOnly(node: ts.Node): boolean {
  const p = node.parent;
  if (!p) return true;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isImportSpecifier(p) || ts.isExportSpecifier(p) || ts.isImportClause(p) || ts.isNamespaceImport(p)) return true;
  if ((ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isParameter(p) || ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)
    || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isEnumMember(p) || ts.isBindingElement(p)) && (p as { name?: ts.Node }).name === node) return true;
  if (ts.isPropertyAccessExpression(p) && p.name === node) return true;
  if (ts.isTypeReferenceNode(p) || ts.isTypeQueryNode(p) || ts.isQualifiedName(p) || ts.isLiteralTypeNode(p) || ts.isExternalModuleReference(p)) return true;
  if (ts.isCallExpression(p) && p.expression.kind === ts.SyntaxKind.ImportKeyword) return true; // import('x')
  return false;
}

function renderedStrings(file: string, known: Known): string[] {
  const text = readFileSync(path.join(ROOT, file), 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.ts') || file.endsWith('.mts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const out: string[] = [];
  // Top down: the first string expression met is a whole one (a template, a + chain, a literal, a known constant); it is rendered
  // once, and only the parts inside it that are not strings (a t('…') inside `${}`) are searched further.
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (isStringy(node, known) && !isNameOnly(node)) {
      const shown = render(node, sf, known);
      if (EDITION_TOKENS.test(shown)) out.push(shown);
      inner(node);
      return;
    }
    ts.forEachChild(node, visit);
  };
  const inner = (node: ts.Node): void => {
    if (ts.isTemplateExpression(node)) for (const span of node.templateSpans) part(span.expression);
    else if (ts.isBinaryExpression(node)) { part(node.left); part(node.right); }
    else if (ts.isParenthesizedExpression(node)) part(node.expression);
  };
  const part = (node: ts.Node): void => { if (isStringy(node, known)) inner(node); else visit(node); };
  visit(sf);
  return out.sort();
}

async function collectRendered(): Promise<Record<string, string[]>> {
  const known = await knownNames();
  // The two name sources themselves are read through their exported values (exports); every other file is rendered.
  const own = new Set(['shared/foundation/assistant-name.ts', 'scripts/lib/app-identity.mjs']);
  const files = [...['electron', 'shared', 'src'].flatMap(top => walk(top, f => CODE.test(f) && !isDeclaration(f))), ...USER_PATH_SCRIPTS]
    .filter(f => !own.has(f) && !OPTIONAL_NAME_MODULES.test(f) && existsSync(path.join(ROOT, f)));
  const out: Record<string, string[]> = {};
  for (const file of files) {
    const found = renderedStrings(file, known);
    if (found.length) out[file] = found;
  }
  return out;
}

/** Output lines of the PowerShell and .cmd launchers (not comments) that name the edition. */
function collectLaunchers(): Record<string, string[]> {
  const files = [...USER_PATH_LAUNCHERS, ...readdirSync(ROOT).filter(f => /\.(?:cmd|ps1)$/i.test(f))].filter(f => existsSync(path.join(ROOT, f))).sort();
  const out: Record<string, string[]> = {};
  for (const file of files) {
    const lines = readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/).map(line => line.trim())
      .filter(line => line && !/^(?:#|rem\b|::)/i.test(line) && EDITION_TOKENS.test(line));
    if (lines.length) out[file] = lines;
  }
  return out;
}

function collectData(): Record<string, unknown> {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const catalog = JSON.parse(readFileSync(path.join(ROOT, 'shared/safety/agent-channel-catalog.json'), 'utf8'));
  return { package: { name: pkg.name, appId: pkg.build.appId, productName: pkg.build.productName, artifactName: pkg.build.artifactName }, catalogServer: catalog.server };
}

export async function collectEditionWords({ full = false } = {}): Promise<Record<string, unknown>> {
  const exports = await collectExports();
  const ui = await collectUi(full);
  return { ui, exports, channel: await collectChannel(), rendered: await collectRendered(), launchers: collectLaunchers(), data: collectData() };
}

/** Repository addresses are not edition names (the public export rewrites some of them and keeps others), so they are written as a mark. */
export const serialize = (words: unknown) => JSON.stringify(words, null, 1).replace(/https:\/\/github\.com\/[\w.\/-]+/g, '⟨repository url⟩') + '\n';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const words = await collectEditionWords({ full: process.argv.includes('--full') });
  if (process.argv.includes('--write')) {
    writeFileSync(path.join(ROOT, GOLDEN_FILE), serialize(words));
    console.error('written ' + GOLDEN_FILE);
  } else process.stdout.write(serialize(words));
  if (!existsSync(path.join(ROOT, GOLDEN_FILE))) process.exitCode = 1;
  setTimeout(() => process.exit(process.exitCode ?? 0), 50);
}

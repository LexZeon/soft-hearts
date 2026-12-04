#!/usr/bin/env node
// I-246 step 4 (the plan's step 4): tests that write the Claude edition's product names as literals ('soft-hearts-claude', 'soft hearts
// next', the channel server names, the shortcut names, the app id) break on every edition branch. This rewrites such literals in a
// test file to read the edition file instead (`${PRODUCT.profileFolders.stable}` with `const PRODUCT = EDITION.product`), and lists
// the tests that still hold them.
//
//   node scripts/dev/edition-literals.mjs --list                    the test files that still write the names, with counts
//   node scripts/dev/edition-literals.mjs --write tests/a.test.ts…  rewrite those files (string and template literals only)
//
// Not rewritten (they stay as they are, listed by --list): regular expressions, literal types, import paths, and the tests that pin the
// Claude edition's identity on purpose (KEEP below: there a literal is the point). Check a rewritten file under a made-up edition:
// node --import tests/helpers/edition-override-hook.mjs --import tsx --test <file> with SOFT_HEARTS_TEST_EDITION_FILE=tests/fixtures/edition-rename.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Longest first: a shortcut name before the product name inside it, a development folder before the stable one. */
export const NAME_TOKENS = Object.freeze([
  ['soft hearts next - 稳定版.lnk', 'shortcuts.stable'],
  ['soft hearts next - 最新开发版.lnk', 'shortcuts.development'],
  ['soft hearts next.lnk', 'shortcuts.source'],
  ['soft-hearts-claude-dev', 'profileFolders.development'],
  ['soft-hearts-claude', 'profileFolders.stable'],
  ['soft-hearts-next-dev', 'channelServers.development'],
  ['soft-hearts-next', 'channelServers.stable'],
  ['io.softhearts.next', 'appId'],
  ['soft hearts next', 'name'],
]);
const ANY = new RegExp(NAME_TOKENS.map(([token]) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));

/** Tests that pin the Claude edition's identity, or the real folders the guard protects: their literals stay. */
const PINNED = [
  'tests/edition-identity.test.ts', 'tests/edition-file.test.ts', 'tests/edition-words.test.ts', 'tests/app-identity.test.ts', 'tests/profile.test.ts',
  'tests/guard-paths-hook.test.mjs', 'tests/start-latest.test.ts', 'tests/desktop-profiles.test.mjs', 'tests/desktop-channels.test.mjs',
  'tests/source-profile.test.mjs', 'tests/public-snapshot.test.mjs', 'tests/real-disk.test.mjs', 'tests/test-env.test.mjs',
];

/** I-246 step 4, second batch of block 5: files whose literals stay, each with why. When unsure the rule is "keep, and say why".
 *  "The code under test writes the name itself" means a test that read the edition file would fail on an edition branch until that
 *  script reads it too (checked: these passed under tests/fixtures/edition-rename.json with the literal and failed once rewritten). */
export const KEEP_REASONS = Object.freeze({
  'tests/baseline.test.mjs': 'scripts/dev/baseline.mjs writes the executable and process names itself',
  'tests/experience-backup.test.mjs': 'scripts/experience/backup-profile.mjs writes the profile folder name itself',
  'tests/i134-replay.test.ts': 'the replay script\'s path guard writes the real profile folder names itself (a safety line: a test must not follow it)',
  'tests/i138-restart-drift.test.ts': 'the drift script\'s output-folder guard writes the real profile folder names itself (a safety line)',
  'tests/experience-archive.test.mjs': 'one regular expression over the text of scripts/experience/register-archive-task.ps1, which writes the task folder itself (a PowerShell launcher cannot read the edition file)',
  'tests/soak.test.mjs': 'scripts/dev/soak.mjs writes the executable name itself in the process tally',
  'tests/claude-env-launch.test.ts': 'scripts/setup.ps1 checks the package name literal in package.json',
  'tests/chat-acceptance-senses.test.mjs': 'pins that the acceptance run refuses the real profile folders by name (a safety line)',
  'tests/bundled-attribution.test.ts': 'the vendor folder under assets/bundled is repository content, not an edition name',
  'tests/pose-small-package.test.ts': 'the GitHub release URL of the repository, not an edition name',
  'tests/claude-smoke-fixture.test.ts': 'scripts/lib/claude-smoke-fixture.mjs writes its temp-folder prefix itself',
  'tests/experience-nightly-stable.test.mjs': 'scripts/experience/nightly-stable.mjs writes the shortcut and executable names itself',
  'tests/edition-fake.test.ts': 'made-up word fixtures for the edition-words checker; the literals are the checker\'s input',
  'tests/helpers/edition-leftovers.ts': 'collector of the names; the names are what it looks for',
  'tests/helpers/edition-words.ts': 'collector of the names; the names are what it looks for',
  'tests/helpers/bundled-motions.ts': 'the vendor folder under assets/bundled is repository content',
  'tests/helpers/app-stand-in/electron.ts': 'the stand-in mirrors the real app\'s userData folder; shared by many tests, and the folder it names is the development profile',
});

export const KEEP = Object.freeze(new Set([...PINNED, ...Object.keys(KEEP_REASONS)]));

/** A literal's text (without its delimiters) with the names as `${PRODUCT.…}`. Backticks and a literal `${` are escaped. */
export function templateText(text) {
  let out = text.replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
  for (const [token, field] of NAME_TOKENS) out = out.split(token).join(`\u0000${field}\u0001`);
  return out.replace(/\u0000([^\u0001]+)\u0001/g, (_, field) => `\${PRODUCT.${field}}`);
}

/** The rewritten source, or null when nothing in it names the edition. Pure (tests/edition-literals.test.ts). */
export function rewriteSource(file, source) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits = [];
  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isLiteralTypeNode(node)) return;
    const kind = node.kind;
    if ((kind === ts.SyntaxKind.StringLiteral || kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral || kind === ts.SyntaxKind.TemplateHead
      || kind === ts.SyntaxKind.TemplateMiddle || kind === ts.SyntaxKind.TemplateTail) && ANY.test(node.getText(sf))) {
      const raw = node.getText(sf), start = node.getStart(sf), end = node.getEnd();
      if (kind === ts.SyntaxKind.StringLiteral) {
        // A string literal's escapes mean the same inside a template; only \' and \" need no change.
        const body = templateText(raw.slice(1, -1));
        const property = node.parent && (ts.isPropertyAssignment(node.parent) || ts.isPropertySignature?.(node.parent)) && node.parent.name === node;
        const element = node.parent && ts.isElementAccessExpression(node.parent) && node.parent.argumentExpression === node;
        if (ts.isCallExpression(node.parent) && node.parent.expression.kind === ts.SyntaxKind.ImportKeyword) return;
        edits.push({ start, end, text: property && !element ? `[\`${body}\`]` : `\`${body}\`` });
      } else {
        // Template pieces: the delimiters stay, only the text between them changes (it is raw template text already).
        const open = kind === ts.SyntaxKind.TemplateMiddle || kind === ts.SyntaxKind.TemplateTail ? 1 : 1;
        const close = kind === ts.SyntaxKind.TemplateHead || kind === ts.SyntaxKind.TemplateMiddle ? 2 : 1;
        let inner = raw.slice(open, raw.length - close);
        for (const [token, field] of NAME_TOKENS) inner = inner.split(token).join(`\u0000${field}\u0001`);
        inner = inner.replace(/\u0000([^\u0001]+)\u0001/g, (_, field) => `\${PRODUCT.${field}}`);
        edits.push({ start, end, text: raw.slice(0, open) + inner + raw.slice(raw.length - close) });
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!edits.length) return null;
  let out = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  // The names' source: the edition file (imported once, after the last import).
  const relative = path.posix.relative(path.posix.dirname(file), 'shared/foundation/edition.mjs');
  const specifier = relative.startsWith('.') ? relative : `./${relative}`;
  const imports = [...out.matchAll(/^import [^;]*;\s*$/gm)];
  const at = imports.length ? imports.at(-1).index + imports.at(-1)[0].length : 0;
  const hasEdition = /\bimport\s*\{[^}]*\bEDITION\b[^}]*\}\s*from\s*['"][^'"]*edition\.mjs['"]/.test(out);
  const lines = `${hasEdition ? '' : `\nimport { EDITION } from '${specifier}';`}\n/** I-246 step 4: the product's names come from the edition file (scripts/dev/edition-literals.mjs). */\nconst PRODUCT = EDITION.product;`;
  return out.slice(0, at) + lines + out.slice(at);
}

function testFiles() {
  const out = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== 'fixtures') walk(rel); }
      else if (/\.(?:ts|mts|mjs)$/.test(entry.name)) out.push(rel);
    }
  };
  walk('tests');
  return out.sort();
}

function main(argv) {
  if (argv[0] === '--write') {
    for (const file of argv.slice(1)) {
      const rel = file.replace(/\\/g, '/');
      if (KEEP.has(rel)) { console.error(`${rel} 钉着 Claude 版的身份，不改。`); return 1; }
      const source = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const next = rewriteSource(rel, source);
      if (next === null) { console.log(`${rel}：没有要换的`); continue; }
      fs.writeFileSync(path.join(ROOT, rel), next);
      console.log(`${rel}：换好了`);
    }
    return 0;
  }
  const rows = [];
  for (const file of testFiles()) {
    const count = (fs.readFileSync(path.join(ROOT, file), 'utf8').match(new RegExp(ANY.source, 'g')) ?? []).length;
    if (count) rows.push([file, count, KEEP.has(file)]);
  }
  for (const [file, count, kept] of rows) console.log(`${String(count).padStart(4)}  ${file}${kept ? '  （钉身份，保留）' : ''}`);
  console.log(`还写着名字的测试文件：${rows.filter(row => !row[2]).length} 个（另有 ${rows.filter(row => row[2]).length} 个钉身份的保留）`);
  return 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exit(main(process.argv.slice(2)));

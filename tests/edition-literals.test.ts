// I-246 step 4 (the plan's step 4): tests read the product's names from the edition file instead of writing them
// (scripts/dev/edition-literals.mjs). The rewrite itself on made-up sources, and the number of names still written in tests, which
// may only go down (lower LEFT when more files are rewritten; the tests that pin the Claude edition's identity are not counted).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test, { describe } from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KEEP, KEEP_REASONS, NAME_TOKENS, rewriteSource, templateText } from '../scripts/dev/edition-literals.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Names still written in tests outside KEEP (2026-11-27, after the second batch (the rest; files that keep literals are listed with a reason in KEEP_REASONS)). Only goes down. */
const LEFT = 0;

test('改写：字符串和模板里的名字换成读版本文件，正则、类型和导入不动，对象的键变成计算键，导入只加一次', () => {
  const source = [
    "import assert from 'node:assert/strict';",
    "type Folder = 'soft-hearts-claude';",
    "const a = 'C:\\\\Users\\\\x\\\\soft-hearts-claude-dev';",
    'const b = `${a}\\\\soft hearts next.exe`;',
    "const c = { 'soft-hearts-next': 1, other: 'soft-hearts-next-dev' };",
    'assert.match(a, /soft-hearts-claude/);',
    "const d = 'no names here, a `tick` and ${not} a hole';",
    "const e = 'soft hearts next - 稳定版.lnk';",
  ].join('\n');
  const out = rewriteSource('tests/x.test.ts', source)!;
  assert.match(out, /^import assert from 'node:assert\/strict';\nimport \{ EDITION \} from '\.\.\/shared\/foundation\/edition\.mjs';\n/);
  assert.equal(out.match(/const PRODUCT = EDITION\.product;/g)?.length, 1);
  assert.match(out, /type Folder = 'soft-hearts-claude';/, 'a literal type stays');
  assert.match(out, /const a = `C:\\\\Users\\\\x\\\\\$\{PRODUCT\.profileFolders\.development\}`;/);
  assert.match(out, /const b = `\$\{a\}\\\\\$\{PRODUCT\.name\}\.exe`;/, 'a template keeps its own holes');
  assert.match(out, /\{ \[`\$\{PRODUCT\.channelServers\.stable\}`\]: 1, other: `\$\{PRODUCT\.channelServers\.development\}` \}/);
  assert.match(out, /assert\.match\(a, \/soft-hearts-claude\/\);/, 'a regular expression stays (listed, not rewritten)');
  assert.match(out, /const d = 'no names here/, 'a string without names is not touched');
  assert.match(out, /const e = `\$\{PRODUCT\.shortcuts\.stable\}`;/, 'a shortcut name is one name, not the product name plus words');
  assert.equal(rewriteSource('tests/y.test.ts', "const z = 'nothing';"), null);
  assert.equal(templateText('a `b` ${c}'), 'a \\`b\\` \\${c}', 'backticks and a literal ${ are escaped');
  assert.ok(NAME_TOKENS.every(([token], i) => NAME_TOKENS.slice(i + 1).every(([later]) => !token.includes(later) || token !== later)), 'longest first');
});

/** Rewritten tests that pass whole under a made-up edition with only the product names changed (tests/fixtures/edition-rename.json). */
const EDITION_PROOF = ['tests/i061-link-read.test.ts', 'tests/link-path-identity-x449.test.ts', 'tests/quit-wait-wiring.test.ts', 'tests/agent-channel-panel.test.ts', 'tests/claude-code-repoint.test.ts', 'tests/claude-code-repoint-c089.test.ts', 'tests/experience-daily-check.test.mjs', 'tests/pretrial.test.mjs'];

/**
 * One child test run per file, up to four at once (2026-12-14). One child for all eight files had grown past its 220 s limit under the
 * heavy gate: the files are bound by the processes they start (the fake claude of claude-code-repoint starts about a hundred), not by the
 * processor, so they overlap well, and a slow or hung file now fails under its own name instead of cutting off the others.
 */
const runProof = (file: string) => new Promise<{ status: number | null; out: string }>(resolve => {
  const { NODE_TEST_CONTEXT: _parent, ...env } = process.env; // the child is a test run of its own, not part of this one's report
  const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(root, 'tests/helpers/edition-override-hook.mjs')).href, '--import', 'tsx', '--test', '--test-reporter=tap', file], {
    cwd: root, windowsHide: true, env: { ...env, SOFT_HEARTS_TEST_EDITION_FILE: path.join(root, 'tests/fixtures/edition-rename.json') },
  });
  let out = '';
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { out += chunk; });
  const timer = setTimeout(() => { child.kill(); }, PROOF_LIMIT_MS);
  child.on('close', code => { clearTimeout(timer); resolve({ status: code, out }); });
  child.on('error', error => { clearTimeout(timer); resolve({ status: null, out: String(error) }); });
});
const PROOF_LIMIT_MS = 220_000;

describe('改写过的测试在只换了产品名字的假版本下照样全过', { concurrency: 4 }, () => {
  for (const file of EDITION_PROOF) {
    test(file, { timeout: PROOF_LIMIT_MS + 20_000 }, async () => {
      const run = await runProof(file);
      assert.equal(run.status, 0, run.out.slice(-3000));
      assert.match(run.out, /# fail 0|ℹ fail 0/);
    });
  }
});

test('留着字面的规则都带原因，文件还在，里面也确实还有名字（没有就删规则）', () => {
  for (const [file, why] of Object.entries(KEEP_REASONS)) {
    assert.ok(why.length > 10, `${file}: a reason`);
    const text = readFileSync(path.join(root, file), 'utf8');
    assert.ok(NAME_TOKENS.some(([token]) => text.includes(token)), `${file} no longer writes a name: drop its rule`);
  }
});

test('测试里还写着的名字只能变少（钉身份的测试不算）', () => {
  const pattern = new RegExp(NAME_TOKENS.map(([token]) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  let left = 0; const where: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== 'fixtures') walk(rel); }
      else if (/\.(?:ts|mts|mjs)$/.test(entry.name) && !KEEP.has(rel) && rel !== 'tests/edition-literals.test.ts') {
        const found = (readFileSync(path.join(root, rel), 'utf8').match(pattern) ?? []).length;
        if (found) { left += found; where.push(rel); }
      }
    }
  };
  walk('tests');
  assert.ok(left <= LEFT, `${left} names written in tests, more than ${LEFT}: read them from the edition file (node scripts/dev/edition-literals.mjs --write <file>): ${where.join(', ')}`);
});

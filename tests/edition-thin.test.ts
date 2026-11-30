// I-246 step 4 (the plan's step 4): the "is an edition branch thin?" check (scripts/dev/edition-thin.mjs) and the one command that
// re-records the goldens (scripts/dev/rerecord-goldens.mjs). Pure parts on made-up file lists; the scripts themselves on this branch.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EDITION } from '../shared/foundation/edition.mjs';
import { allowedFor, baselineFile, baselineOf, outsideFiles, patternRegex, thinVerdict, THIN_FILE } from '../scripts/dev/edition-thin.mjs';
import { GOLDENS, pickGoldens } from '../scripts/dev/rerecord-goldens.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(path.join(root, THIN_FILE), 'utf8'));
const mumi = { id: 'mumi', agents: { 'mumi-direct': {}, 'claude-code': {} } };

test('薄不薄：Claude 版（主线）报 0；一个版本分支只在允许范围外的共用文件才算数', () => {
  // on an edition branch the loaded edition is that edition; the Claude edition's rule is checked with its id.
  const main = { ...EDITION, id: 'claude' };
  assert.deepEqual(outsideFiles(['electron/brain/claude.ts', 'src/main.ts'], config.allowed, main), [], 'the Claude edition is the shared code');
  const changed = ['shared/foundation/edition.json', 'electron/brain/edition-blocks.ts', 'electron/brain/chat-slot/mumi-direct/slot.ts', 'electron/brain/small-call/mumi-direct.ts',
    'tests/mumi-direct-chat.test.ts', 'tests/fixtures/edition-words-golden.json', 'docs/claude/x.md', 'README.md',
    'electron/brain/claude.ts', 'electron/brain/chat-slot/claude-code/slot.ts', 'electron/wiring/chat-slot-wiring.ts', 'src/settings/layout.ts', 'electron/brain/chat-slot/mumi-direct/slot.ts'];
  assert.deepEqual(outsideFiles(changed, config.allowed, mumi), ['electron/brain/chat-slot/claude-code/slot.ts', 'electron/brain/claude.ts', 'electron/wiring/chat-slot-wiring.ts', 'src/settings/layout.ts'],
    'the Claude Code block is shared code even though claude-code is an agent of that edition; each file counts once');
});

test('薄不薄：只能变少；Claude 版的基线是 0', () => {
  assert.deepEqual(thinVerdict(['a', 'b'], { count: 2 }), { count: 2, baseline: 2, grew: false });
  assert.deepEqual(thinVerdict(['a', 'b', 'c'], { count: 2 }), { count: 3, baseline: 2, grew: true });
  assert.deepEqual(thinVerdict(['a'], undefined), { count: 1, baseline: 0, grew: true }, 'no baseline: anything outside is growth');
  assert.equal(config.baseline.claude.count, 0);
});

test('薄不薄：路径模式', () => {
  assert.ok(patternRegex('docs/**').test('docs/claude/a/b.md'));
  assert.ok(!patternRegex('docs/**').test('docsx/a.md'));
  assert.ok(patternRegex('tests/mumi-*').test('tests/mumi-chat.test.ts'));
  assert.ok(!patternRegex('tests/mumi-*').test('tests/helpers/mumi-chat.ts'));
  assert.ok(!patternRegex('README.md').test('READMExmd'));
  assert.equal(allowedFor(['electron/brain/chat-slot/{agent}/**'], mumi).length, 2);
  // Every literal path in the list exists on main (a typo would allow nothing).
  for (const pattern of config.allowed) if (!/[*{]/.test(pattern) && pattern !== 'CHANGELOG.md') assert.ok(existsSync(path.join(root, pattern)), pattern);
});

test('薄不薄：脚本在这个分支上报 0 并通过检查', () => {
  const run = spawnSync(process.execPath, ['scripts/dev/edition-thin.mjs', '--check'], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, run.stderr);
  // main reports 0; an edition branch passes its check (no more than its baseline).
  if (EDITION.id === 'claude') assert.match(run.stdout, /0 个/);
  else assert.match(run.stdout, new RegExp(`版本 ${EDITION.id}`));
});

test('金样一条命令重录：列出每一份金样、谁写它、谁对照；版本分支默认只重录带名字的；主线不许重录 edition-words', () => {
  for (const golden of GOLDENS) {
    assert.ok(existsSync(path.join(root, golden.file)), golden.file);
    assert.ok(existsSync(path.join(root, golden.test)), golden.test);
    assert.ok(existsSync(path.join(root, golden.args.at(-2)!)), golden.args.join(' '));
  }
  assert.deepEqual(pickGoldens({ editionId: 'mumi' }).map(golden => golden.id), ['edition-words', 'app-tools', 'claude-names']);
  assert.deepEqual(pickGoldens({ editionId: 'claude' }).map(golden => golden.id), ['app-tools', 'claude-names'], 'main never re-records the words it shows');
  assert.throws(() => pickGoldens({ editionId: 'claude', only: ['edition-words'] }), /不许重录/);
  assert.deepEqual(pickGoldens({ editionId: 'claude', only: ['edition-words'], mainToo: true }).map(golden => golden.id), ['edition-words']);
  assert.equal(pickGoldens({ all: true, editionId: 'mumi' }).length, GOLDENS.length);
  assert.throws(() => pickGoldens({ only: ['nope'] }), /没有这份金样/);
  const list = spawnSync(process.execPath, ['scripts/dev/rerecord-goldens.mjs'], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(list.status, 0, list.stderr);
  for (const golden of GOLDENS) assert.ok(list.stdout.includes(golden.file), golden.file);
});

test('薄不薄：每个版本都必改的身份副本、钉身份的测试、变异清单和它自己的通道客户端不算数；别的共用文件照算', () => {
  // I-246 shared pieces, item 11 (gem's gap 4): what gem and open counted that every edition has to change.
  const mustChange = ['package.json', 'start-soft-hearts.cmd', 'promote-to-stable.cmd', 'scripts/setup.ps1', 'scripts/desktop-shortcut.ps1', 'scripts/desktop-shortcut-offer.ps1',
    'scripts/start-latest.ps1', 'scripts/refresh-desktop-shortcuts.ps1', 'scripts/lib/edition-copy-lines.json', 'shared/safety/agent-channel-catalog.json',
    'tests/edition-identity.test.ts', 'tests/app-identity.test.ts', 'tests/profile.test.ts', 'tests/desktop-profiles.test.mjs', 'tests/desktop-channels.test.mjs',
    'tests/source-profile.test.mjs', 'tests/fixtures/journal-behaviour.json', 'scripts/dev/mutations/brain.json', 'scripts/dev/mutations/safety.json',
    'electron/safety/agent-channel/clients/edition-clients.ts', 'electron/safety/agent-channel/clients/mumi-direct.ts', 'scripts/editions/mumi/smoke-stand-in.mjs'];
  assert.deepEqual(outsideFiles(mustChange, config.allowed, mumi), []);
  // A shared seam it had to open still counts (a job for main), and so does the Claude edition's own link or a shared test.
  assert.deepEqual(outsideFiles([...mustChange, 'electron/safety/agent-channel/link-slot.ts', 'electron/safety/agent-channel/claude-code-link.ts', 'tests/chat-slot-contract.test.ts',
    'scripts/lib/edition-copies.mjs', 'scripts/dev/mutations/nested/x.json'], config.allowed, mumi),
  ['electron/safety/agent-channel/claude-code-link.ts', 'electron/safety/agent-channel/link-slot.ts', 'scripts/dev/mutations/nested/x.json', 'scripts/lib/edition-copies.mjs', 'tests/chat-slot-contract.test.ts']);
  assert.match(config.note, /What the number means/);
});

test('薄不薄（第五批）：版本的基线在它自己的文件夹里，改基线不算改共用文件；Claude 版的照旧在主线那份里', () => {
  assert.equal(baselineFile('claude'), THIN_FILE);
  assert.equal(baselineFile('mumi'), 'scripts/editions/mumi/edition-thin-baseline.json');
  for (const bad of ['../x', 'Mumi', '', 'a/b']) assert.throws(() => baselineFile(bad), /not an edition id/);
  assert.deepEqual(outsideFiles([baselineFile('mumi')], config.allowed, mumi), [], 'its own folder is allowed');
  const old = { baseline: { mumi: { count: 9 } } };
  assert.equal(baselineOf(old, 'mumi', () => ({ count: 2, reason: 'r' }))?.count, 2, 'its own file wins');
  assert.equal(baselineOf(old, 'mumi', () => null)?.count, 9, 'a branch from before: the old entry');
  assert.equal(baselineOf({ baseline: { claude: { count: 0 } } }, 'claude', () => ({ count: 99 }))?.count, 0, 'the Claude edition never reads an edition folder');
});

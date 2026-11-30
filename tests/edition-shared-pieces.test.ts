// I-246 shared pieces: one made-up edition (tests/fixtures/edition-direct.json: "Mumi", a direct agent that signs in with an API key,
// lacks tasks and the assistant, one model that takes pictures) proves that the names, the pages, the smoke's page list and stand-in,
// pictures, finding the program, the channel's shape, its setup file and the key panel all follow the edition file; the Claude edition
// (this process) shows what it showed before.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { probeSharedPieces } from './helpers/edition-shared-pieces-probe';
import { skipUnlessClaudeEdition } from './helpers/edition-skips';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALL_PAGES = ['chat', 'characters', 'appearance', 'memory', 'providers', 'agent', 'assistant', 'privacy'];

function under(file: string): Record<string, any> {
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'tests/helpers/edition-override-hook.mjs')).href, '--import', 'tsx',
    path.join(root, 'tests/helpers/edition-shared-pieces-probe.ts')], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 180_000, windowsHide: true,
    env: { ...process.env, SOFT_HEARTS_TEST_EDITION_FILE: path.join(root, file) },
  });
  assert.equal(run.status, 0, run.stderr.slice(-2000));
  return JSON.parse(run.stdout);
}

test('the Claude edition: the same names, every page, the fake Claude Code, pictures as before, Claude Code found the old way, no key panel', { skip: skipUnlessClaudeEdition() }, async () => {
  const claude = await probeSharedPieces();
  assert.equal(claude.edition, 'claude');
  assert.equal(claude.names.written, true);
  assert.equal(claude.names.loginHint, '需要重新登录一次：看一下说明，在终端运行 claude 完成登录，然后点「重试」。');
  assert.match(claude.names.channelHints.command, /^Claude Code：三方互通打开时会自动接上/);
  assert.deepEqual(claude.pages, ALL_PAGES);
  assert.deepEqual(claude.smokePages, ALL_PAGES);
  assert.equal(claude.smokeStandIn, 'scripts/lib/fake-claude.mjs');
  assert.deepEqual(claude.pictures, { chatModel: true, opus: true, haiku: true });
  assert.deepEqual(claude.program, { status: 'found', path: 'C:\\tools\\claude.exe' });
  assert.deepEqual(claude.channel, { mode: 'self', writesSetupFile: false });
  assert.deepEqual(claude.key, { panel: false, status: { stored: false, wanted: false } });
});

test('a made-up edition: its own names, no task or assistant page anywhere, its own stand-in asked for, its own picture list, its program, the install shape, the key panel', () => {
  const mumi = under('tests/fixtures/edition-direct.json');
  assert.equal(mumi.edition, 'mumi');
  assert.equal(mumi.names.written, false);
  assert.equal(mumi.names.loginHint, '需要重新登录一次：看一下说明，在终端运行 mumi 完成登录，然后点「重试」。');
  assert.equal(mumi.names.installHint, '请安装 Mumi Direct，并在终端运行一次 mumi 登录，然后点「重试」。');
  for (const text of Object.values(mumi.names.channelHints) as string[]) assert.doesNotMatch(text, /Claude/);
  assert.match(mumi.names.channelHints.command, /^Mumi Direct：第一次安装时由它接上/);
  const without = ALL_PAGES.filter(page => page !== 'agent' && page !== 'assistant');
  assert.deepEqual(mumi.pages, without);
  assert.deepEqual(mumi.smokePages, without, 'the smoke checks the same pages as the sidebar');
  assert.match(mumi.smokeStandIn, /^refused: 这一版的聊天块（mumi-direct）没有声明冒烟用的假程序/);
  assert.deepEqual(mumi.pictures, { chatModel: true, 'mumi-large': true, 'mumi-small': false, opus: false });
  assert.deepEqual(mumi.program, { status: 'found', path: 'C:\\tools\\mumi.exe' }, 'found by its own command');
  assert.deepEqual(mumi.channel, { mode: 'install', writesSetupFile: true });
  assert.deepEqual(mumi.key, { panel: true, status: { stored: false, wanted: true } });
});

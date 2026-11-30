// I-246 shared pieces, item 9: the packaged smoke follows the edition. Its top-level page list comes from the edition file's `lacks`
// (scripts/lib/control-navigation.mjs controlRootsFor), and its chat checks talk to the chat block's own stand-in
// (scripts/lib/smoke-stand-in.mjs): the fake Claude Code on the Claude edition, exactly as before; another edition's block declares its
// own in scripts/editions/<id>/smoke-stand-in.mjs, and without one the smoke stops at once with a plain sentence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ALL_CONTROL_ROOTS, CONTROL_PAGE_NEEDS, CONTROL_ROOTS, controlRootsFor } from '../scripts/lib/control-navigation.mjs';
import { CLAUDE_CODE_STAND_IN, checkStandIn, smokeChatStandIn, standInFile } from '../scripts/lib/smoke-stand-in.mjs';
import { FAKE_CLAUDE_MARKER, FAKE_CLAUDE_REPLY, readFakeClaudeLogs } from '../scripts/lib/fake-claude.mjs';
import { PAGE_NEEDS } from '../src/settings/control-navigation-state';
import { EDITION, parseEdition } from '../shared/foundation/edition.mjs';
import { skipUnlessClaudeCode, skipUnlessClaudeEdition } from './helpers/edition-skips';

const ROOT = path.resolve(import.meta.dirname, '..');
const fixture = (name: string) => parseEdition(JSON.parse(readFileSync(path.join(ROOT, 'tests/fixtures', name), 'utf8')));

test('the smoke\'s top-level pages: every page on the Claude edition; an edition that lacks tasks and the assistant has neither page', { skip: skipUnlessClaudeEdition() }, () => {
  assert.deepEqual({ ...CONTROL_PAGE_NEEDS }, { ...PAGE_NEEDS }, 'the same map as the sidebar');
  assert.deepEqual([...CONTROL_ROOTS], [...ALL_CONTROL_ROOTS], 'the Claude edition lacks nothing');
  assert.deepEqual([...CONTROL_ROOTS], ['chat', 'characters', 'appearance', 'memory', 'providers', 'agent', 'assistant', 'privacy']);
  for (const name of ['edition-test.json', 'edition-direct.json'])
    assert.deepEqual([...controlRootsFor(fixture(name))], ['chat', 'characters', 'appearance', 'memory', 'providers', 'privacy'], name);
  assert.deepEqual([...controlRootsFor(fixture('edition-rename.json'))], [...ALL_CONTROL_ROOTS]);
});

test('the Claude edition\'s stand-in is the fake Claude Code, unchanged', { skip: skipUnlessClaudeCode('chat') }, async () => {
  assert.equal(EDITION.slots.chat, 'claude-code');
  const standIn = await smokeChatStandIn();
  assert.equal(standIn, CLAUDE_CODE_STAND_IN);
  assert.equal(standIn.script, 'scripts/lib/fake-claude.mjs');
  assert.equal(standIn.marker, FAKE_CLAUDE_MARKER);
  assert.deepEqual(standIn.reply, FAKE_CLAUDE_REPLY);
  assert.equal(standIn.readLogs, readFakeClaudeLogs);
  // The smoke and its isolation take it from here (and default to the fake Claude Code when none is passed).
  const smoke = await readFile(path.join(ROOT, 'scripts/smoke.mjs'), 'utf8');
  assert.match(smoke, /const standIn = await smokeChatStandIn\(\);/);
  assert.match(smoke, /const reply = standIn\.reply\.join\(''\);/);
  assert.match(smoke, /proofSha256: process\.env\.MMD_TEST_PREPARED_SHA256, standIn \}\)/);
  assert.match(smoke, /\[\.\.\.CONTROL_ROOTS\]\);/, 'the page check compares with the edition\'s own list');
});

test('another edition: its block\'s declared stand-in, checked; none declared stops the smoke with a plain sentence', async t => {
  const mumi = fixture('edition-direct.json');
  assert.equal(standInFile(mumi), 'scripts/editions/mumi/smoke-stand-in.mjs');
  const root = await mkdtemp(path.join(tmpdir(), 'sh-stand-in-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await assert.rejects(smokeChatStandIn(mumi, root), /没有声明冒烟用的假程序：在 scripts\/editions\/mumi\/smoke-stand-in\.mjs 导出 SMOKE_STAND_IN/);
  await mkdir(path.join(root, 'scripts/editions/mumi'), { recursive: true });
  await writeFile(path.join(root, 'scripts/editions/mumi/fake-mumi.mjs'), '// a fake program\n');
  await writeFile(path.join(root, 'scripts/editions/mumi/smoke-stand-in.mjs'),
    "export const SMOKE_STAND_IN = { agent: 'mumi-direct', script: 'scripts/editions/mumi/fake-mumi.mjs', marker: '--soft-hearts-fake-mumi', reply: ['你好，', 'Mumi 在。'], readLogs: () => ({ spawns: [], turns: [] }) };\n");
  const standIn = await smokeChatStandIn(mumi, root);
  assert.equal(standIn.script, 'scripts/editions/mumi/fake-mumi.mjs');
  assert.deepEqual(standIn.reply, ['你好，', 'Mumi 在。']);
  const good = { script: 'scripts/x.mjs', marker: '--fake-x', reply: ['a'], readLogs: () => ({}) };
  for (const [what, bad] of [['no export', undefined], ['a script outside scripts/', { ...good, script: '../../evil.mjs' }], ['a climbing script', { ...good, script: 'scripts/../x.mjs' }],
    ['a marker that is not a flag', { ...good, marker: 'x' }], ['an empty reply', { ...good, reply: [] }], ['no log reader', { ...good, readLogs: 'x' }]] as const)
    assert.throws(() => checkStandIn(bad, 'x'), /冒烟用的假程序/, what);
});

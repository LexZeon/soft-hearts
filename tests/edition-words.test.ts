// I-246 step 1, proof 1: the edition file changes no word this edition shows. The golden was recorded before the edition file existed
// (tests/helpers/edition-words.ts says what it holds); the words collected now must be byte for byte the same.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { GOLDEN_FILE, collectEditionWords, serialize } from './helpers/edition-words';
import { skipUnlessClaudeEdition } from './helpers/edition-skips';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('every sentence that names the edition or its agent is what it was before the edition file', { skip: skipUnlessClaudeEdition() }, async () => {
  const golden = readFileSync(path.join(root, GOLDEN_FILE), 'utf8');
  const now = serialize(await collectEditionWords());
  if (now === golden) return;
  // Name the first section and key that moved, so a failure says where without dumping a megabyte.
  const was = JSON.parse(golden), is = JSON.parse(now);
  for (const section of Object.keys({ ...was, ...is })) {
    const a = was[section] ?? {}, b = is[section] ?? {};
    for (const key of Object.keys({ ...a, ...b }))
      assert.deepEqual(b[key], a[key], `${section} / ${key} changed (re-record only for a deliberate wording change: node node_modules/tsx/dist/cli.mjs tests/helpers/edition-words.ts --write)`);
  }
  assert.equal(now, golden);
});

// The golden is the Claude edition's record and pins its names (an edition branch keeps main's copy; I-246 fourth shared batch).
test('the collector sees the places that matter: the copy tables, the profile folders, the channel, the launchers', { skip: skipUnlessClaudeEdition() }, async () => {
  const words = JSON.parse(readFileSync(path.join(root, GOLDEN_FILE), 'utf8'));
  assert.ok(Object.keys(words.ui.named).length > 100, 'the copy-table keys that name the edition');
  assert.deepEqual(words.ui.named['Claude 助手'], ['Claude 助手', 'Claude assistant']);
  assert.ok(words.rendered['electron/profile.ts'].includes('soft-hearts-claude-dev'));
  assert.ok(words.rendered['electron/desktop-entry.ts'].includes('soft-hearts-claude'));
  assert.deepEqual(words.rendered['electron/desktop-shortcut.ts'], ['soft hearts next · 最新开发版', 'soft hearts next · 稳定版']);
  assert.deepEqual(words.channel.serverNames, ['soft-hearts-next', 'soft-hearts-next-dev', 'soft-hearts-next']);
  assert.ok(words.channel.tools.length >= 30 && /soft hearts next/.test(words.channel.initialize.result.instructions));
  assert.ok(words.launchers['start-soft-hearts.cmd'].length > 3 && words.launchers['scripts/setup.ps1'].length > 3);
  assert.equal(words.exports['scripts/lib/app-identity.mjs'].EXECUTABLE_NAME, 'soft hearts next.exe');
});

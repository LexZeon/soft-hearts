// I-246 fifth shared batch: an edition declares its chat block's contract worlds in tests/helpers/<edition id>-chat-worlds.ts, and the two
// shared contracts (tests/chat-slot-contract.test.ts, tests/chat-engine-contract.test.ts) play them without being changed.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { editionChatWorlds, editionChatWorldsFile } from './helpers/edition-chat-worlds';
import { outsideFiles } from '../scripts/dev/edition-thin.mjs';
import { readFileSync } from 'node:fs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('the file each edition declares its worlds in, allowed on its branch; never a path outside tests/helpers', () => {
  assert.equal(editionChatWorldsFile('mumi'), 'tests/helpers/mumi-chat-worlds.ts');
  for (const bad of ['../x', 'Mumi', '', 'a/b']) assert.throws(() => editionChatWorldsFile(bad), /not an edition id/);
  const config = JSON.parse(readFileSync(path.join(ROOT, 'scripts/dev/edition-thin.json'), 'utf8'));
  assert.deepEqual(outsideFiles([editionChatWorldsFile('mumi')], config.allowed, { id: 'mumi', agents: { 'mumi-direct': {} } }), [], 'an edition adds it without touching a shared file');
});

test('the Claude edition loads nothing; another edition its own file, or nothing when it has none; a wrong export fails loudly', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'sh-edition-worlds-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'tests', 'helpers'), { recursive: true });
  await writeFile(path.join(root, editionChatWorldsFile('claude')), 'throw new Error("never loaded");\n');
  assert.deepEqual(await editionChatWorlds({ id: 'claude' }, root), { slots: {}, engines: {} });
  assert.deepEqual(await editionChatWorlds({ id: 'nobody' }, root), { slots: {}, engines: {} });
  await writeFile(path.join(root, editionChatWorldsFile('mumi')), 'export const CHAT_SLOT_WORLDS = { "mumi-direct · 假": async () => null };\nexport const CHAT_ENGINE_WORLDS = { "mumi-direct · 引擎": () => null };\n');
  const worlds = await editionChatWorlds({ id: 'mumi' }, root);
  assert.deepEqual(Object.keys(worlds.slots), ['mumi-direct · 假']);
  assert.deepEqual(Object.keys(worlds.engines), ['mumi-direct · 引擎']);
  await writeFile(path.join(root, editionChatWorldsFile('bad')), 'export const CHAT_SLOT_WORLDS = { one: 1 };\n');
  await assert.rejects(editionChatWorlds({ id: 'bad' }, root), /must map names to functions/);
});

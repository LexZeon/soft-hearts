// c646-4: her keepsake ledger and her own time's ledger before the read at start has finished. What is not read yet is not "nothing": a
// character deletion refuses rather than finding nothing to copy, and no change is written over the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KeepsakeHost, type KeepsakeHostOptions } from '../electron/initiative/her-folder/keepsake';
import { OwnTimeHost, type OwnTimeHostOptions } from '../electron/initiative/own-time/host';

function ledger(t: import('node:test').TestContext, name: string, value: unknown): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'sh-not-read-yet-'));
  t.after(() => rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 30 }));
  const file = path.join(directory, name);
  writeFileSync(file, JSON.stringify(value));
  return file;
}
const saved = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as { quota?: string; characters: Record<string, unknown> };

const keepsakes = (file: string) => new KeepsakeHost({ file: () => file, characterId: () => 'gene', recordingTexts: () => null } as unknown as KeepsakeHostOptions);
const keepsakeFile = (t: import('node:test').TestContext) => ledger(t, 'her-keepsakes.json', { v: 1, specials: {}, characters: { gene: { special: 2, occasional: 3 } } });
const ownTime = (file: string) => new OwnTimeHost({ file: () => file, characterId: () => 'gene', subscription: () => null, personality: () => ({}), talkScale: () => 1 } as unknown as OwnTimeHostOptions);
const ownTimeFile = (t: import('node:test').TestContext) => ledger(t, 'her-own-time.json', { v: 1, quota: 'off', characters: { gene: { rows: [], untold: [], nextAt: 5 } } });

test('keepsakes: the bin does not take a ledger not read yet for an empty one, before the read or during it', async t => {
  const host = keepsakes(keepsakeFile(t));
  assert.throws(() => host.recycleCopy('gene'), /打不开/u);
  await host.load();
  assert.ok(host.recycleCopy('gene')?.character, 'read: there is a copy');
});

test('keepsakes: forgetting a character while the ledger is being read keeps the others', async t => {
  const file = keepsakeFile(t), host = keepsakes(file);
  const loading = host.load();
  await host.forgetCharacter('nobody');
  await loading;
  assert.ok(saved(file).characters.gene, 'the file still holds what it held');
});

test('her own time: the bin does not take a ledger not read yet for an empty one', async t => {
  const host = ownTime(ownTimeFile(t));
  assert.throws(() => host.recycleCopy('gene'), /打不开/u);
  const loading = host.load();
  assert.throws(() => host.recycleCopy('gene'), /打不开/u);
  await loading;
  assert.ok(host.recycleCopy('gene'));
});

test('her own time: a change made before the ledger is read reads it first and keeps what it holds', async t => {
  const file = ownTimeFile(t), host = ownTime(file);
  const loading = host.load();
  await host.setQuota('small', 'confirmed');
  await loading;
  await host.idle();
  assert.equal(saved(file).quota, 'small');
  assert.ok(saved(file).characters.gene);
});

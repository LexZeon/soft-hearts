// I-255 (electron/foundation/data-map-carry.ts): every row of the data map says whether it goes from the development profile to stable at a
// same-build upgrade ('hers'), stays ('app'), or is encrypted with the profile's own key and never goes ('bound'). A store that starts
// encrypting with the system's secure storage must be a 'bound' row, or this fails; docs/data-map.md shows the current lists.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DATA_MAP, type DataStoreRow } from '../electron/foundation/data-map';
import { carryRules, renderCarryMarkdown } from '../electron/foundation/data-map-carry';
import { skipUnlessClaudeEdition } from './helpers/edition-skips';

const ROOT = path.resolve(import.meta.dirname, '..');
const rows: readonly DataStoreRow[] = DATA_MAP;

async function sourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...await sourceFiles(rel));
    else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) out.push(rel);
  }
  return out;
}

test('every row says where it goes at a same-build upgrade', () => {
  for (const row of rows) assert.ok(['hers', 'app', 'bound'].includes(row.carry), `${row.id}: carry must be hers, app or bound`);
  const rules = carryRules();
  assert.equal(rules.hers.length + rules.app.length + rules.bound.length, rows.length, 'each row in exactly one list');
  for (const row of rows.filter(r => r.scope === 'outside-profile')) assert.ok(rules.app.some(r => r.id === row.id), `${row.id} is not under a profile: never carried`);
});

test('every store that encrypts with the profile\'s own key is a bound row (never carried)', async () => {
  const encrypting: string[] = [];
  for (const dir of ['electron', 'shared']) for (const file of await sourceFiles(dir)) if (/\.encryptString\(/.test(await readFile(path.join(ROOT, file), 'utf8'))) encrypting.push(file);
  assert.ok(encrypting.length >= 4, 'the scan finds the known encrypting stores');
  for (const file of encrypting) {
    const row = rows.find(r => r.owner === file || (r.owner.endsWith('/') && file.startsWith(r.owner)));
    assert.ok(row, `${file} encrypts but no data map row names it as owner`);
    assert.equal(row.carry, 'bound', `${row.id} holds ciphertext of the profile's own key: carry must be 'bound'`);
  }
});

test('docs/data-map.md shows the current carry lists', { skip: skipUnlessClaudeEdition() }, async () => {
  const doc = await readFile(path.join(ROOT, 'docs', 'data-map.md'), 'utf8');
  assert.ok(doc.replace(/\r\n/g, '\n').includes(renderCarryMarkdown()),
    'regenerate: node node_modules/tsx/dist/cli.mjs scripts/dev/data-map-table.ts --carry, and paste it under 「带到稳定版」 in docs/data-map.md');
});

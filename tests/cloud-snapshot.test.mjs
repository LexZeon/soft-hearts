import assert from 'node:assert/strict';
import test from 'node:test';
import { stops } from '../scripts/dev/cloud-snapshot.mjs';

const file = (name, text, size = text?.length ?? 10) => ({ file: name, size, text });
test('a snapshot for the cloud is stopped by a key, an address or a very large file, and names the place without the text', () => {
  const key = `sk-ant-${'a1'.repeat(15)}`, mail = ['someone', 'gmail.com'].join('@');
  const found = stops([file('docs/a.md', `x ${key} y`), file('handbook/b.md', `mail ${mail}`), file('assets/c.bin', null, 60 * 1024 * 1024), file('src/d.ts', 'const ordinary = 1;')]);
  assert.deepEqual(found.map(row => row.file), ['docs/a.md', 'handbook/b.md', 'assets/c.bin']);
  assert.ok(!JSON.stringify(found).includes(key) && !JSON.stringify(found).includes(mail), 'what was found is never printed');
});
test('made-up keys in tests and addresses in licences do not stop it', () => {
  assert.deepEqual(stops([file('tests/a.test.ts', `sk-ant-${'b2'.repeat(15)}`), file('assets/x/LICENSE.txt', ['author', 'gmail.com'].join('@'))]), []);
});

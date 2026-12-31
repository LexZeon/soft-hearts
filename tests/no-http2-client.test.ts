import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Node's HTTP/2 client can run away (84 GB in two minutes) when a request is stopped while its body is still leaving
// (docs/claude/2026-12-24-http2-runaway.md). The app is safe because Electron 45's fetch speaks HTTP/1.1 only.
const root = path.resolve(import.meta.dirname, '..');
const opensHttp2 = (text: string): boolean => /['"](?:node:)?http2['"]|\ballowH2\b/.test(text);

test('nothing in the app opens an HTTP/2 client', () => {
  assert.ok(opensHttp2("import http2 from 'node:http2'") && opensHttp2('new Agent({ allowH2: true })'), 'the look itself works');
  const found: string[] = []; let looked = 0;
  for (const folder of ['electron', 'shared', 'src']) {
    for (const entry of readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.(?:ts|mts|mjs|js)$/.test(entry.name)) continue;
      const file = path.join(entry.parentPath, entry.name); looked++;
      if (opensHttp2(readFileSync(file, 'utf8'))) found.push(path.relative(root, file));
    }
  }
  assert.ok(looked > 500, `only ${looked} files looked at`);
  assert.deepEqual(found, [], 'measure first: docs/claude/2026-12-24-http2-runaway.md');
});

test('a new Electron generation is measured before it is used', () => {
  const { devDependencies = {}, dependencies = {} } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as Record<string, Record<string, string>>;
  assert.match(devDependencies.electron ?? dependencies.electron ?? '', /^\^45\./,
    'its fetch may speak HTTP/2 by default: stop requests half-way in it first (docs/claude/2026-12-24-http2-runaway.md), then raise this number');
});

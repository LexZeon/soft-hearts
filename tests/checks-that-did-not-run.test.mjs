// 2026-12-25: the repository's own checks must not report a pass when they looked at nothing (the mutation check did: a work folder
// without node_modules made every mutation "caught"). docs/claude/2026-12-25-mutate-says-true.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (file) => import(pathToFileURL(path.join(ROOT, file)).href);
const IN_SNAPSHOT = !fs.existsSync(path.join(ROOT, 'scripts', 'pretrial')); // the public snapshot leaves maintainer tools out

test('size check: no source file found, or handlers that could not be counted, fail', async () => {
  const { checkSizes } = await load('scripts/dev/size-check.mjs');
  const debt = { limit: 100, slack: 10, hotspots: {}, pinned: {}, handlers: { file: 'electron/main.ts', count: 3 } };
  assert.deepEqual(checkSizes({ files: new Map(), handlers: 3, debt }).failures.map((f) => f.kind), ['nothing']);
  assert.deepEqual(checkSizes({ files: new Map([['src/a.ts', 1]]), handlers: null, debt }).failures.map((f) => f.kind), ['handlers']);
  assert.deepEqual(checkSizes({ files: new Map([['src/a.ts', 1]]), handlers: 3, debt }).failures, []);
});

test('hand-on check: seeing no hand-on at all is a failure', async () => {
  const { handOnExit } = await load('scripts/dev/hand-on-check.mjs');
  assert.equal(handOnExit({ count: 0, lost: [] }), 1);
  assert.equal(handOnExit({ count: 5, lost: [] }), 0);
  assert.equal(handOnExit({ count: 5, lost: [{}] }), 1);
});

test('layer check: without a committed baseline there is nothing to compare with, and that fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'layers-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/a.ts'), 'export const a = 1;\n');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/dev/structure-inventory.mjs'), '--check-layers', '--root', dir], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 1, `${r.stdout}${r.stderr}`);
});

test('affected tests: a named file that does not exist and that nothing reaches is a mistake, not "nothing to run"', async () => {
  const { run } = await load('scripts/dev/test-affected.mjs');
  const ran = [];
  const code = await run(['--files', 'electron/no-such-file-typed-wrong.ts'], { runner: (files) => { ran.push(files); return 0; }, log: () => {} });
  assert.equal(code, 2);
  assert.deepEqual(ran, []);
});

test('editions sync: a suite that ran no test is not a passed suite', { skip: IN_SNAPSHOT }, async () => {
  const { suiteVerdict } = await load('scripts/dev/editions-sync-core.mjs');
  assert.equal(suiteVerdict(0, 'ℹ tests 0\nℹ pass 0\nℹ fail 0\n').ok, false);
  assert.equal(suiteVerdict(0, '').ok, false);
  assert.equal(suiteVerdict(0, 'ℹ tests 3\nℹ pass 3\nℹ fail 0\n').ok, true);
  assert.equal(suiteVerdict(1, 'ℹ tests 3\nℹ pass 3\nℹ fail 0\n').ok, false);
});

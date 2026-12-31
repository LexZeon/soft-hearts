// 2026-12-27: 109,178 folders of our tests lay in the system's temporary folder. A run of many tests has a folder of its own, gone when it ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { clearDeadRuns, suiteTemp } from '../scripts/lib/suite-temp.mjs';

const root = path.resolve(import.meta.dirname, '..');
const place = t => { const base = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-temp-')); t.after(() => fs.rmSync(base, { recursive: true, force: true })); return base; };

test('what a run leaves goes with it, and nothing behind a folder link does', t => {
  const base = place(t), real = path.join(base, 'real');
  fs.mkdirSync(real); fs.writeFileSync(path.join(real, 'kept.txt'), 'x');
  const run = suiteTemp(base);
  assert.deepEqual(Object.values(run.env), [run.folder, run.folder, run.folder]);
  const left = path.join(run.folder, 'left-by-a-test', 'deep');
  fs.mkdirSync(left, { recursive: true });
  fs.writeFileSync(path.join(left, 'read-only.txt'), 'x'); fs.chmodSync(path.join(left, 'read-only.txt'), 0o444);
  fs.symlinkSync(real, path.join(left, 'link'), 'junction');
  run.clear();
  assert.deepEqual(fs.readdirSync(base), ['real']);
  assert.deepEqual(fs.readdirSync(real), ['kept.txt'], 'the link went, what it pointed to stayed');
});

test('what tsx has compiled is used again, and is still there afterwards', t => {
  const base = place(t);
  fs.mkdirSync(path.join(base, 'tsx-me')); fs.writeFileSync(path.join(base, 'tsx-me', 'one'), 'compiled');
  const run = suiteTemp(base);
  assert.equal(fs.readFileSync(path.join(run.folder, 'tsx-me', 'one'), 'utf8'), 'compiled');
  fs.writeFileSync(path.join(run.folder, 'tsx-me', 'two'), 'compiled'); // what this run compiles is there for the next
  run.clear();
  assert.deepEqual([fs.readdirSync(base), fs.readdirSync(path.join(base, 'tsx-me')).sort()], [['tsx-me'], ['one', 'two']]);
});

test('a killed run\'s folder goes at the next run; one that is running, and anything of another name, stays', t => {
  const base = place(t);
  for (const name of ['sh-suite-111-abcDEF', 'sh-suite-222-abcDEF', 'sh-suite-222', 'sh-suite-x-abcDEF', 'her-note-abcDEF']) fs.mkdirSync(path.join(base, name));
  assert.deepEqual(clearDeadRuns(base, pid => pid !== 222), ['sh-suite-222-abcDEF']);
  assert.deepEqual(fs.readdirSync(base).sort(), ['her-note-abcDEF', 'sh-suite-111-abcDEF', 'sh-suite-222', 'sh-suite-x-abcDEF']);
  const mine = suiteTemp(base);
  clearDeadRuns(base);
  assert.ok(fs.existsSync(mine.folder), 'this very process is alive');
});

test('a process started with it puts its temporary files there', t => {
  const run = suiteTemp(place(t));
  const seen = spawnSync(process.execPath, ['-p', 'require("node:os").tmpdir()'], { env: { ...process.env, ...run.env }, encoding: 'utf8' });
  assert.equal(seen.stdout.trim(), run.folder);
  run.clear();
});

test('the full suite and the package\'s tests both run in one', () => {
  for (const [file, given] of [['scripts/dev/test-all.mjs', '...temp.env'], ['scripts/update-desktop.mjs', "args[0] === '--test' ? temp.env"]]) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const part of ['suiteTemp()', given, 'temp.clear']) assert.ok(text.includes(part), `${file}: ${part}`);
  }
});

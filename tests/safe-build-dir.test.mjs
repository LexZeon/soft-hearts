// scripts/lib/safe-build-dir.mjs: the guard in front of the recursive delete of a dev script's build folder
// (scripts/unbound/wide-check.mjs --build-dir, scripts/unbound/showcase.mjs --out-build). Everything that gets deleted here is a fake
// folder made under the system temp folder; the real repository and home folder are only ever asked "may this be deleted?" (no deleting).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUILD_MARKER, checkBuildDirDeletable, markBuildDir } from '../scripts/lib/safe-build-dir.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODULE = pathToFileURL(path.join(REPO, 'scripts/lib/safe-build-dir.mjs')).href;

function world() {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-build-'));
  const home = path.join(top, 'home', 'someone');
  const repo = path.join(home, 'work', 'repo');
  fs.mkdirSync(path.join(repo, '.local'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'package.json'), '{}');
  return { top, home, repo, env: { repoRoot: repo, home }, done: () => fs.rmSync(top, { recursive: true, force: true }) };
}

test('refuses the repository, every parent of it, the home folder and a drive root (the "--build-dir ." disaster)', () => {
  const w = world();
  for (const dir of [w.repo, path.join(w.repo, '.'), path.join(w.repo, 'sub', '..'), path.dirname(w.repo), w.home, path.dirname(w.home), w.top, path.parse(w.top).root]) {
    const verdict = checkBuildDirDeletable(dir, w.env);
    assert.equal(verdict.ok, false, `must refuse ${dir}`);
    assert.match(verdict.reason, /不会删除/);
  }
  w.done();
});

test('the real repository and the real home folder are refused as well (only asked, never deleted)', () => {
  assert.equal(checkBuildDirDeletable(REPO, { repoRoot: REPO }).ok, false);
  assert.equal(checkBuildDirDeletable('.', { repoRoot: path.resolve('.') }).ok, false);
  assert.equal(checkBuildDirDeletable(path.join(REPO, '..'), { repoRoot: REPO }).ok, false);
  assert.equal(checkBuildDirDeletable(os.homedir(), { repoRoot: REPO }).ok, false);
});

test('refuses a folder with a .git and a folder holding other content, with a sentence that says why', () => {
  const w = world();
  const other = path.join(w.top, 'other-repo'); fs.mkdirSync(path.join(other, '.git'), { recursive: true });
  assert.match(checkBuildDirDeletable(other, w.env).reason, /\.git/);
  const docs = path.join(w.top, 'my-docs'); fs.mkdirSync(docs); fs.writeFileSync(path.join(docs, 'thesis.docx'), 'x');
  const verdict = checkBuildDirDeletable(docs, w.env);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, new RegExp(BUILD_MARKER));
  const inside = path.join(w.repo, 'src'); fs.mkdirSync(inside); fs.writeFileSync(path.join(inside, 'a.ts'), 'x');
  assert.equal(checkBuildDirDeletable(inside, w.env).ok, false, 'a folder of the repository with ordinary content');
  w.done();
});

test('allows a folder that does not exist, an empty one, one with the marker, and an old build output (main.cjs)', () => {
  const w = world();
  assert.equal(checkBuildDirDeletable(path.join(w.top, 'new'), w.env).ok, true);
  const empty = path.join(w.top, 'empty'); fs.mkdirSync(empty);
  assert.equal(checkBuildDirDeletable(empty, w.env).ok, true);
  const marked = path.join(w.repo, '.local', 'build'); fs.mkdirSync(marked); fs.writeFileSync(path.join(marked, 'index.html'), '<p>');
  assert.equal(checkBuildDirDeletable(marked, w.env).ok, false, 'content without a marker');
  markBuildDir(marked);
  assert.equal(checkBuildDirDeletable(marked, w.env).ok, true);
  const old = path.join(w.top, 'old'); fs.mkdirSync(old); fs.writeFileSync(path.join(old, 'main.cjs'), '//'); fs.writeFileSync(path.join(old, 'x.js'), '//');
  assert.equal(checkBuildDirDeletable(old, w.env).ok, true);
  w.done();
});

test('clearBuildDir exits 2 and deletes nothing for a refused folder, and deletes an allowed one', () => {
  const w = world();
  const run = (dir, repoRoot) => spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { clearBuildDir } from ${JSON.stringify(MODULE)}; clearBuildDir(${JSON.stringify(dir)}, { repoRoot: ${JSON.stringify(repoRoot)}, home: ${JSON.stringify(w.home)} }); console.log('cleared');`], { encoding: 'utf8' });
  const refused = run(w.repo, w.repo);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /不会删除/);
  assert.ok(fs.existsSync(path.join(w.repo, 'package.json')), 'the fake repository is untouched');
  const build = path.join(w.repo, '.local', 'b'); fs.mkdirSync(build); fs.writeFileSync(path.join(build, 'main.cjs'), '//');
  const allowed = run(build, w.repo);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.ok(!fs.existsSync(build));
  w.done();
});

test('both scripts call the guard instead of a bare recursive delete of their build folder', () => {
  for (const [file, name] of [['scripts/unbound/wide-check.mjs', 'buildDir'], ['scripts/unbound/showcase.mjs', 'dir']]) {
    const text = fs.readFileSync(path.join(REPO, file), 'utf8');
    assert.match(text, /clearBuildDir\(/, file);
    assert.doesNotMatch(text, new RegExp(`rmSync\\(${name},`), `${file}: a bare rmSync(${name}) is back`);
  }
});

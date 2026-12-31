// scripts/dev/repo-files.mjs: which files a repository check looks at, in the repository and in the frozen copy a package is built from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repoFiles } from '../scripts/dev/repo-files.mjs';

function folder(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soft-repo-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
  return dir;
}
const FILES = { 'src/a.ts': 'a', 'src/deep/b.css': 'b', 'src/node_modules/x/index.js': 'x', 'scripts/c.mjs': 'c', 'docs/d.md': 'd' };

test('a frozen copy that is no repository: every file on disk under the asked folders, packages left out, a missing folder is nothing', t => {
  assert.deepEqual(repoFiles(folder(t, FILES), ['src/', 'scripts/', 'shared/']), ['scripts/c.mjs', 'src/a.ts', 'src/deep/b.css']);
});

test('a frozen copy inside an ignored folder of a repository is still looked at (a package is built from one there)', t => {
  const outer = folder(t, { '.gitignore': '.local/\n', ...Object.fromEntries(Object.entries(FILES).map(([name, text]) => ['.local/copy/' + name, text])) });
  if (spawnSync('git', ['init', '-q'], { cwd: outer }).status !== 0) return t.skip('no git on this machine');
  assert.deepEqual(repoFiles(path.join(outer, '.local', 'copy'), ['src/']), ['src/a.ts', 'src/deep/b.css']);
});

test('in a repository: the tracked and the new files, not the ignored ones', t => {
  const dir = folder(t, { ...FILES, '.gitignore': 'node_modules/\nsrc/made.ts\n', 'src/made.ts': 'made' });
  if (spawnSync('git', ['init', '-q'], { cwd: dir }).status !== 0) return t.skip('no git on this machine');
  spawnSync('git', ['add', 'src/a.ts'], { cwd: dir });
  assert.deepEqual(repoFiles(dir, ['src/']).sort(), ['src/a.ts', 'src/deep/b.css']);
});

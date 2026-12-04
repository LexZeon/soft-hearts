// scripts/dev/leftover-test-apps.mjs: which processes in a process table are test apps nobody owns any more.
import assert from 'node:assert/strict';
import test from 'node:test';
import { leftoverTestApps, strictlyInside, userDataDirOf } from '../scripts/dev/leftover-test-apps.mjs';

import { EDITION } from '../shared/foundation/edition.mjs';
const windowsOnly = { skip: process.platform !== 'win32' && 'Windows only: the leftover-test-app scan reads the Windows process table and returns nothing elsewhere' };
/** I-246 step 4: the product's names come from the edition file (scripts/dev/edition-literals.mjs). */
const PRODUCT = EDITION.product;
const TMP = 'D:\\scratch\\Temp';
const row = (pid, ppid, name, commandLine, created) => ({ pid, ppid, name, commandLine, created });
const testProfile = `${TMP}\\soft-smoke-abc\\profile`;
const mainOf = (pid, ppid, created, name = 'electron.exe') => row(pid, ppid, name, `"D:\\app\\${name}" .`, created);
const rendererOf = (pid, ppid, created, profile = testProfile, name = 'electron.exe') => row(pid, ppid, name, `"D:\\app\\${name}" --type=renderer --user-data-dir="${profile}" --lang=en`, created);
const ends = table => leftoverTestApps(table, { tmp: TMP }).map(app => app.pid);

test('the user-data-dir parser reads quoted and bare values', windowsOnly, () => {
  assert.equal(userDataDirOf('x --user-data-dir="D:\\a b\\c" --y'), 'D:\\a b\\c');
  assert.equal(userDataDirOf('x --user-data-dir=D:\\a\\c --y'), 'D:\\a\\c');
  assert.equal(userDataDirOf('x --other'), null);
  assert.equal(strictlyInside('D:\\scratch\\Temp\\p', TMP), true);
  assert.equal(strictlyInside('D:\\scratch\\Temp', TMP), false);
  assert.equal(strictlyInside('D:\\scratch\\TempX\\p', TMP), false);
  assert.equal(strictlyInside('d:\\SCRATCH\\temp\\p', TMP), true, 'Windows paths are not case sensitive');
});

test('an orphan: the node that started the test app is gone', windowsOnly, () => {
  const table = [mainOf(200, 100, 2000), rendererOf(201, 200, 2100), rendererOf(202, 200, 2100)];
  assert.deepEqual(ends(table), [200]);
});

test('a running test whose node is alive is left alone', () => {
  const table = [row(100, 1, 'node.exe', 'node scripts/x-smoke.mjs', 1000), mainOf(200, 100, 2000), rendererOf(201, 200, 2100)];
  assert.deepEqual(ends(table), []);
});

test('an orphan behind a dead node with a surviving cmd.exe is found', windowsOnly, () => {
  const table = [row(150, 100, 'cmd.exe', 'cmd /c node x.mjs', 1500), mainOf(200, 150, 2000), rendererOf(201, 200, 2100)];
  assert.deepEqual(ends(table), [200], 'the shell between does not keep it alive; its parent (100) does not exist');
});

test('a cmd.exe between a live node and the app passes through', () => {
  const table = [row(100, 1, 'node.exe', 'node x.mjs', 1000), row(150, 100, 'cmd.exe', 'cmd /c x', 1500), mainOf(200, 150, 2000), rendererOf(201, 200, 2100)];
  assert.deepEqual(ends(table), []);
});

test('pid reuse: a process with the dead parent pid that started later is not the parent', windowsOnly, () => {
  const table = [row(100, 1, 'node.exe', 'node unrelated.mjs', 5000), mainOf(200, 100, 2000), rendererOf(201, 200, 2100)];
  assert.deepEqual(ends(table), [200], 'pid 100 was created after the app, so it is somebody else');
});

test('the user\'s own app (profile in AppData) is never listed, even with no parent', () => {
  const own = `C:\\Users\\someone\\AppData\\Roaming\\${PRODUCT.profileFolders.development}`;
  const table = [mainOf(300, 999, 2000, 'soft hearts.exe'), rendererOf(301, 300, 2100, own, 'soft hearts.exe')];
  assert.deepEqual(ends(table), []);
});

test('a tree with one profile outside the temporary folder is left alone', () => {
  const table = [mainOf(200, 100, 2000), rendererOf(201, 200, 2100), rendererOf(202, 200, 2100, `C:\\Users\\someone\\AppData\\Roaming\\${PRODUCT.profileFolders.stable}`)];
  assert.deepEqual(ends(table), []);
});

test('an MCP channel server and other programs are never listed', () => {
  const mcp = row(400, 1, 'electron.exe', `"D:\\app\\electron.exe" soft-hearts-mcp.mjs --user-data-dir="${testProfile}"`, 2000);
  const codex = row(410, 1, 'Codex.exe', `"D:\\Codex.exe" --user-data-dir="${TMP}\\codex"`, 2000);
  const node = row(420, 1, 'node.exe', `node --user-data-dir="${testProfile}"`, 2000);
  assert.deepEqual(ends([mcp, codex, node]), []);
});

test('a renderer whose main process is already gone is listed on its own', windowsOnly, () => {
  assert.deepEqual(ends([rendererOf(201, 200, 2100)]), [201]);
});

test('two orphan apps are each listed once (the main, not its children)', windowsOnly, () => {
  const second = `${TMP}\\soft-smoke-def\\profile`;
  const table = [mainOf(200, 100, 2000), rendererOf(201, 200, 2100), mainOf(300, 100, 2200, 'soft hearts.exe'), rendererOf(301, 300, 2300, second, 'soft hearts.exe')];
  assert.deepEqual(ends(table), [200, 300]);
});

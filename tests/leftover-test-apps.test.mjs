// scripts/dev/leftover-test-apps.mjs: which processes in a process table are test apps nobody owns any more.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leftoverRunFolders, leftoverTestApps, strictlyInside, SWEEP_GRACE_MS, testProfileRoots, testRunsDir, userDataDirOf, workFolders } from '../scripts/dev/leftover-test-apps.mjs';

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

// 2026-12-21: two test copies stood on the user's desktop for four hours; their profiles were in the test-build cache's _runs, where this did not look.
const RUNS = 'D:\\testbuilds\\_runs';
test('an orphan whose profile is in the test-build cache is found too, beside the ones in the temporary folder', windowsOnly, () => {
  const both = table => leftoverTestApps(table, { tmp: [TMP, RUNS] }).map(app => app.pid);
  const inCache = `${RUNS}\\20261221202902-51b3e4\\profile`;
  assert.deepEqual(both([mainOf(200, 100, 2000), rendererOf(201, 200, 2100, inCache), mainOf(300, 100, 2000), rendererOf(301, 300, 2100)]), [200, 300]);
  assert.deepEqual(both([row(100, 1, 'node.exe', 'node check.mjs', 1000), mainOf(200, 100, 2000), rendererOf(201, 200, 2100, inCache)]), [], 'a run whose starter lives');
  assert.deepEqual(both([mainOf(200, 100, 2000), rendererOf(201, 200, 2100, 'D:\\testbuilds\\47356b\\app\\x')]), [], 'only _runs, not the rest of the cache');
});
test('by default both folders are looked in', { skip: !testRunsDir() && 'the public snapshot has no test-build cache' }, () => {
  assert.deepEqual(testProfileRoots(), [os.tmpdir(), testRunsDir(), ...workFolders()]);
  assert.match(testRunsDir(), /_runs$/);
});

test('run folders nobody owns: the starter gone, not kept, not in use', windowsOnly, () => {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'soft-leftover-folders-')), started = Date.parse('2026-12-21T20:00:00Z');
  const make = (name, owner) => { fs.mkdirSync(path.join(runsDir, name, 'profile'), { recursive: true }); if (owner) fs.writeFileSync(path.join(runsDir, name, 'owner.json'), JSON.stringify({ startedAt: new Date(started).toISOString(), ...owner })); };
  try {
    make('gone', { pid: 11 }); make('kept', { pid: 11, keep: true }); make('kept-old', { keep: true }); make('running', { pid: 12 }); make('reused', { pid: 13 }); make('used', { pid: 11 }); make('new-no-owner');
    const table = [row(12, 1, 'node.exe', 'node a.mjs', started - 5_000), row(13, 1, 'node.exe', 'node b.mjs', started + 60_000), rendererOf(50, 49, started, path.join(runsDir, 'used', 'profile'))];
    const names = options => leftoverRunFolders({ runsDir, table, ...options }).map(folder => path.basename(folder)).sort();
    assert.deepEqual(names(), ['gone', 'reused']);
    assert.deepEqual(names({ now: Date.now() + 3_600_000 }), ['gone', 'new-no-owner', 'reused'], 'without an owner file: after half an hour');
    assert.deepEqual(names({ table: [] }), [], 'no process table: nothing is called an orphan');
  } finally { fs.rmSync(runsDir, { recursive: true, force: true }); }
});

const leftoverPids = table => leftoverTestApps(table, { tmp: TMP }).map(app => app.pid);
test('a process that already ended and is only not cleared away yet is not one left behind', windowsOnly, () => {
  const ended = { ...mainOf(200, 100, 2000), handles: 0 }, endedChild = { ...rendererOf(201, 200, 2100), handles: 0 };
  assert.deepEqual(leftoverPids([ended, endedChild]), []);
  assert.deepEqual(leftoverPids([{ ...mainOf(200, 100, 2000), handles: 300 }, { ...rendererOf(201, 200, 2100), handles: 90 }]), [200]);
});

test('a sweep nobody asked for leaves an app alone that was started a short while ago; asked for by hand it goes', () => {
  const now = 10_000_000, table = [mainOf(200, 100, now - 10 * 60_000), rendererOf(201, 200, now - 10 * 60_000 + 5)];
  assert.deepEqual(leftoverTestApps(table, { tmp: TMP, now, olderThanMs: SWEEP_GRACE_MS }), [], 'ten minutes old: somebody may be trying it');
  assert.deepEqual(leftoverTestApps(table, { tmp: TMP, now }).map(app => app.pid), [200], 'by hand: no grace');
  assert.deepEqual(leftoverTestApps(table, { tmp: TMP, now: now + SWEEP_GRACE_MS, olderThanMs: SWEEP_GRACE_MS }).map(app => app.pid), [200], 'long enough: left behind');
});

test('a picture window a finished sub-agent left in a work folder of the repository is found; the app installed beside those folders is not', windowsOnly, () => {
  const repo = 'D:\\code\\app', folders = workFolders(repo);
  assert.deepEqual(folders, [`${repo}\\.local`, `${repo}\\.claude\\worktrees`]);
  assert.deepEqual(workFolders(`${repo}\\.claude\\worktrees\\one`), folders, 'the same from inside a worktree');
  const at = profile => leftoverTestApps([mainOf(200, 100, 2000), rendererOf(201, 200, 2100, profile)], { tmp: folders }).map(app => app.pid);
  assert.deepEqual(at(`${repo}\\.claude\\worktrees\\one\\.local\\sheet\\ud-1`), [200]);
  assert.deepEqual(at(`${repo}\\.local\\compare\\profile`), [200]);
  assert.deepEqual(at(`${repo}\\release\\development\\profile`), [], 'nothing else in the repository counts');
});

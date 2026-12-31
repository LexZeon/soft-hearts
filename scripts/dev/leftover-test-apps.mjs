#!/usr/bin/env node
// Test apps left behind on the desktop (docs/claude/2026-11-30-no-leftover-test-windows.md). A smoke whose app hung was killed by an outer
// `timeout`, and the Electron it had launched stayed on screen with its dialog. This lists them, and with --go ends them.
//
//   node scripts/dev/leftover-test-apps.mjs          list (changes nothing)
//   node scripts/dev/leftover-test-apps.mjs --go     end each leftover test app with its own process tree
//
// A leftover test app is an electron / soft hearts process that
//   (a) is, or has a child (renderer, gpu) that is, started with --user-data-dir= strictly inside a folder only tests use: the temporary folder,
//       the test-build cache's _runs (scripts/test-env; 2026-12-21: two of those stood on the desktop for four hours, unseen by this), or a work
//       folder of this repository (.local, .claude/worktrees; 2026-12-25: 21 picture windows of finished sub-agents stood there for up to nine hours), and
//   (b) has nothing that started it still alive: walk the parent chain (cmd.exe shells in between are passed through); an ancestor counts
//       as alive only when it exists AND was created before the child (a reused pid does not).
// Run folders in _runs that nobody owns any more (their starter is gone, no program uses them, not kept on purpose) are listed too; --go
// removes them. Never touched: a tree with any --user-data-dir outside those folders (the user's own app, the dev and stable profiles), a process
// named anything else (Codex, a browser, the MCP channel servers whose command line has soft-hearts-mcp.mjs). The decision is a pure
// function over a process table; only readProcessTable and endTree touch the system.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Optional: the public snapshot leaves the test-build cache's tools out (then only the temporary folder counts).
const cache = await import('../test-env/lib.mjs').catch(() => null); // optional: left out of the public snapshot
/** Where the cache's test runs keep their profiles, or null. */
export const testRunsDir = () => (cache ? cache.buildPaths(cache.resolveRoot()).runsDir : null);
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

const APP_NAME = /^(?:electron|soft hearts[^\\/]*)\.exe$/i;
const SHELL_NAME = /^cmd\.exe$/i;
const MCP_SERVER = /soft-hearts-mcp\.mjs/i;
const sameKey = value => path.resolve(value).toLowerCase();

/** The --user-data-dir value of a command line (quoted or not), or null. */
export function userDataDirOf(commandLine) {
  const match = /--user-data-dir=(?:"([^"]*)"|(\S+))/.exec(commandLine ?? '');
  return match ? (match[1] ?? match[2]) : null;
}
/** The work folders of this repository, seen from the main checkout or from one of its worktrees: nothing the user runs keeps a profile there. */
export function workFolders(root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')) {
  const main = root.split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0];
  return [path.join(main, '.local'), path.join(main, '.claude', 'worktrees')];
}
/** The folders only test apps keep their profiles in: the temporary folder, the test-build cache's _runs and this repository's work folders. */
export const testProfileRoots = () => [os.tmpdir(), testRunsDir(), ...workFolders()].filter(Boolean);
/** Whether `folder` lies strictly inside `temp`. */
export function strictlyInside(folder, temp) {
  const relative = path.relative(sameKey(temp), sameKey(folder));
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Pure. `table`: [{ pid, ppid, name, commandLine, created, handles }] (created in ms since the epoch; `handles` 0: already ended, only not yet
 * cleared away by a busy Windows, so not left behind). Returns the test apps to end:
 * [{ pid, name, userDataDir, reason }], one per tree (the top electron process; ending it with /T takes the children along).
 * `olderThanMs`: one started more recently than this is left alone. Whoever tries the app often opens it with a script that ends at once and
 * works with it afterwards; it then looks left behind to every other line whose heavy command ends (2026-12-25: it happened to people trying the app).
 */
export function leftoverTestApps(table, { tmp = testProfileRoots(), olderThanMs = 0, now = Date.now() } = {}) {
  const folders = [tmp].flat(), ofTests = folder => folders.some(root => strictlyInside(folder, root));
  const byPid = new Map(table.map(row => [row.pid, row]));
  const children = new Map();
  for (const row of table) children.set(row.ppid, [...(children.get(row.ppid) ?? []), row]);
  /** The row's parent when it exists and was created before the row (a reused pid is somebody else). */
  const parentOf = row => { const parent = byPid.get(row.ppid); return parent && parent.pid !== row.pid && parent.created < row.created ? parent : null; };
  const isApp = row => APP_NAME.test(row.name ?? '') && !MCP_SERVER.test(row.commandLine ?? '');
  const tree = root => { const out = [root]; for (let i = 0; i < out.length; i++) out.push(...(children.get(out[i].pid) ?? []).filter(child => child.created > out[i].created && isApp(child))); return out; };

  const roots = new Map();
  for (const row of table) {
    const dir = isApp(row) && row.handles !== 0 ? userDataDirOf(row.commandLine) : null;
    if (!dir || !ofTests(dir)) continue;
    let top = row;
    for (let parent = parentOf(top); parent && isApp(parent); parent = parentOf(top)) top = parent;
    roots.set(top.pid, { top, dir });
  }
  const found = [];
  for (const { top, dir } of roots.values()) {
    // Safety: one profile outside the tests' folders anywhere in the tree and it is not a test app.
    const dirs = tree(top).map(row => userDataDirOf(row.commandLine)).filter(Boolean);
    if (dirs.some(value => !ofTests(value))) continue;
    let owner = parentOf(top);
    while (owner && SHELL_NAME.test(owner.name ?? '')) owner = parentOf(owner);
    if (now - top.created < olderThanMs) continue;
    if (owner) continue; // something that started it is alive (a node, a shell prompt, explorer, a wrapper)
    found.push({ pid: top.pid, name: top.name, userDataDir: dir, reason: 'nothing that started it is still alive' });
  }
  return found.sort((a, b) => a.pid - b.pid);
}

/** Younger than this, a run folder without an owner file may still be being set up. */
const FOLDER_GRACE_MS = 30 * 60_000;
/**
 * Run folders in the cache's _runs nobody owns any more: not kept on purpose, no program in `table` uses a profile in them, and the process that
 * made them is gone (a process of that number that started later is somebody else). An empty `table` (nothing could be read) lists nothing.
 */
export function leftoverRunFolders({ runsDir, table = [], now = Date.now(), io = fs }) {
  let names = [];
  if (!table.length || !runsDir) return [];
  try { names = io.readdirSync(runsDir); } catch { return []; }
  const used = table.map(row => userDataDirOf(row.commandLine)).filter(Boolean), byPid = new Map(table.map(row => [row.pid, row]));
  return names.map(name => path.join(runsDir, name)).filter(folder => {
    if (used.some(dir => strictlyInside(dir, folder) || sameKey(dir) === sameKey(folder))) return false;
    const owner = readJson(path.join(folder, 'owner.json'));
    if (owner?.keep) return false;
    if (owner?.pid) { const row = byPid.get(owner.pid); return !row || row.created > Date.parse(owner.startedAt) + 2_000; }
    try { return now - io.statSync(folder).mtimeMs > FOLDER_GRACE_MS; } catch { return false; }
  });
}

/** The system's process table (Windows). Rejects on failure. */
export function readProcessTable({ timeoutMs = 8000 } = {}) {
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid=[int]$_.ProcessId; ppid=[int]$_.ParentProcessId; name=$_.Name; commandLine=$_.CommandLine; handles=[int]$_.HandleCount; created=if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() } else { 0 } } } | ConvertTo-Json -Compress";
  const program = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  return new Promise((resolve, reject) => {
    execFile(program, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) => {
      if (error) return reject(error);
      try { const parsed = JSON.parse(stdout); resolve(Array.isArray(parsed) ? parsed : [parsed]); } catch (parseError) { reject(parseError); }
    });
  });
}

/** Ends one process with its children. Never throws; true when taskkill succeeded. */
export function endTree(pid) {
  try {
    execFileSync(path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return true;
  } catch { return false; }
}

/** What a command that sweeps by itself (heavy.mjs) leaves alone: an app somebody may still be trying. */
export const SWEEP_GRACE_MS = 45 * 60_000;

/** List (and with `end` true, end) the leftover test apps. Best effort: resolves to { apps, ended } and never rejects. */
export async function sweepLeftovers({ end = false, timeoutMs = 8000, olderThanMs = 0 } = {}) {
  if (process.platform !== 'win32') return { apps: [], ended: [] };
  try {
    const apps = leftoverTestApps(await readProcessTable({ timeoutMs }), { olderThanMs });
    return { apps, ended: end ? apps.filter(app => endTree(app.pid)).map(app => app.pid) : [] };
  } catch (error) { return { apps: [], ended: [], error: String(error?.message ?? error) }; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const go = process.argv.includes('--go');
  const result = await sweepLeftovers({ end: go });
  if (result.error) { console.error(`leftover-test-apps: ${result.error}`); process.exit(1); }
  if (!result.apps.length) console.log('No leftover test apps.');
  const runsDir = testRunsDir(), folders = process.platform === 'win32' ? leftoverRunFolders({ runsDir, table: await readProcessTable() }) : [];
  for (const folder of folders) {
    let said = 'leftover profile';
    if (go) said = await cache.removeTree(folder, runsDir).then(() => 'removed profile', error => `FAILED to remove (${error.message})`);
    console.log(`${said} ${folder}`);
  }
  for (const app of result.apps) console.log(`${go && result.ended.includes(app.pid) ? 'ended ' : go ? 'FAILED to end ' : 'leftover '}${app.name} pid ${app.pid}  ${app.userDataDir}`);
  if ((result.apps.length || folders.length) && !go) console.log('Add --go to end the apps and remove the profiles.');
}

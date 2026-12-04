#!/usr/bin/env node
// Test apps left behind on the desktop (docs/claude/2026-11-30-no-leftover-test-windows.md). A smoke whose app hung was killed by an outer
// `timeout`, and the Electron it had launched stayed on screen with its dialog. This lists them, and with --go ends them.
//
//   node scripts/dev/leftover-test-apps.mjs          list (changes nothing)
//   node scripts/dev/leftover-test-apps.mjs --go     end each leftover test app with its own process tree
//
// A leftover test app is an electron / soft hearts process that
//   (a) is, or has a child (renderer, gpu) that is, started with --user-data-dir= strictly inside the temporary folder, and
//   (b) has nothing that started it still alive: walk the parent chain (cmd.exe shells in between are passed through); an ancestor counts
//       as alive only when it exists AND was created before the child (a reused pid does not).
// Never touched: a tree with any --user-data-dir outside the temporary folder (the user's own app, the dev and stable profiles), a process
// named anything else (Codex, a browser, the MCP channel servers whose command line has soft-hearts-mcp.mjs). The decision is a pure
// function over a process table; only readProcessTable and endTree touch the system.
import { execFile, execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_NAME = /^(?:electron|soft hearts[^\\/]*)\.exe$/i;
const SHELL_NAME = /^cmd\.exe$/i;
const MCP_SERVER = /soft-hearts-mcp\.mjs/i;
const sameKey = value => path.resolve(value).toLowerCase();

/** The --user-data-dir value of a command line (quoted or not), or null. */
export function userDataDirOf(commandLine) {
  const match = /--user-data-dir=(?:"([^"]*)"|(\S+))/.exec(commandLine ?? '');
  return match ? (match[1] ?? match[2]) : null;
}
/** Whether `folder` lies strictly inside `temp`. */
export function strictlyInside(folder, temp) {
  const relative = path.relative(sameKey(temp), sameKey(folder));
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Pure. `table`: [{ pid, ppid, name, commandLine, created }] (created in ms since the epoch). Returns the test apps to end:
 * [{ pid, name, userDataDir, reason }], one per tree (the top electron process; ending it with /T takes the children along).
 */
export function leftoverTestApps(table, { tmp = os.tmpdir() } = {}) {
  const byPid = new Map(table.map(row => [row.pid, row]));
  const children = new Map();
  for (const row of table) children.set(row.ppid, [...(children.get(row.ppid) ?? []), row]);
  /** The row's parent when it exists and was created before the row (a reused pid is somebody else). */
  const parentOf = row => { const parent = byPid.get(row.ppid); return parent && parent.pid !== row.pid && parent.created < row.created ? parent : null; };
  const isApp = row => APP_NAME.test(row.name ?? '') && !MCP_SERVER.test(row.commandLine ?? '');
  const tree = root => { const out = [root]; for (let i = 0; i < out.length; i++) out.push(...(children.get(out[i].pid) ?? []).filter(child => child.created > out[i].created && isApp(child))); return out; };

  const roots = new Map();
  for (const row of table) {
    const dir = isApp(row) ? userDataDirOf(row.commandLine) : null;
    if (!dir || !strictlyInside(dir, tmp)) continue;
    let top = row;
    for (let parent = parentOf(top); parent && isApp(parent); parent = parentOf(top)) top = parent;
    roots.set(top.pid, { top, dir });
  }
  const found = [];
  for (const { top, dir } of roots.values()) {
    // Safety: one profile outside the temporary folder anywhere in the tree and it is not a test app.
    const dirs = tree(top).map(row => userDataDirOf(row.commandLine)).filter(Boolean);
    if (dirs.some(value => !strictlyInside(value, tmp))) continue;
    let owner = parentOf(top);
    while (owner && SHELL_NAME.test(owner.name ?? '')) owner = parentOf(owner);
    if (owner) continue; // something that started it is alive (a node, a shell prompt, explorer, a wrapper)
    found.push({ pid: top.pid, name: top.name, userDataDir: dir, reason: 'nothing that started it is still alive' });
  }
  return found.sort((a, b) => a.pid - b.pid);
}

/** The system's process table (Windows). Rejects on failure. */
export function readProcessTable({ timeoutMs = 8000 } = {}) {
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ pid=[int]$_.ProcessId; ppid=[int]$_.ParentProcessId; name=$_.Name; commandLine=$_.CommandLine; created=if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() } else { 0 } } } | ConvertTo-Json -Compress";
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

/** List (and with `end` true, end) the leftover test apps. Best effort: resolves to { apps, ended } and never rejects. */
export async function sweepLeftovers({ end = false, timeoutMs = 8000 } = {}) {
  if (process.platform !== 'win32') return { apps: [], ended: [] };
  try {
    const apps = leftoverTestApps(await readProcessTable({ timeoutMs }));
    return { apps, ended: end ? apps.filter(app => endTree(app.pid)).map(app => app.pid) : [] };
  } catch (error) { return { apps: [], ended: [], error: String(error?.message ?? error) }; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const go = process.argv.includes('--go');
  const result = await sweepLeftovers({ end: go });
  if (result.error) { console.error(`leftover-test-apps: ${result.error}`); process.exit(1); }
  if (!result.apps.length) console.log('No leftover test apps.');
  for (const app of result.apps) console.log(`${go && result.ended.includes(app.pid) ? 'ended ' : go ? 'FAILED to end ' : 'leftover '}${app.name} pid ${app.pid}  ${app.userDataDir}`);
  if (result.apps.length && !go) console.log('Add --go to end them.');
}

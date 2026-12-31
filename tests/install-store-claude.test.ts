// Fix 1 of the 0.2.1 install fixes (docs/claude/2026-11-26-install-small-fixes.md): the Microsoft Store version of the Claude desktop app keeps
// its claude.exe under LOCALAPPDATA\Claude-Data\<package>\claude-code\<version>\... and both the host's discovery and setup.ps1 recognise it
// (as the desktop app's copy: never run, newest version wins). Temporary folders with synthetic files only; no real Claude Code, no app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { discoverClaude, findStoreDesktopClaude, isDesktopBundledClaude } from '../scripts/claude-discovery.mjs';
import { EDITION } from '../shared/foundation/edition.mjs';
import { skipUnlessClaudeCode } from './helpers/edition-skips';

const ROOT = path.resolve(import.meta.dirname, '..');
const SETUP = path.join(ROOT, 'scripts', 'setup.ps1');
const windows = process.platform === 'win32';
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const skipPs = !windows || !existsSync(POWERSHELL);

// ---------------------------------------------------------------- 1. the Store copy

const LOCAL = 'C:\\Users\\a\\AppData\\Local';
const STORE = path.win32.join(LOCAL, 'Claude-Data', 'Claude_ExamplePackage', 'claude-code');
const OFFICIAL = 'C:\\Users\\a\\.local\\bin\\claude.exe';

/** Files and folders given as full paths; every parent folder exists too, as a real disk would have it. */
function fakeIo(files: string[], folders: string[] = []) {
  const all = new Set(files), dirs = new Set(folders);
  for (const entry of [...files, ...folders]) for (let at = path.win32.dirname(entry); at !== path.win32.dirname(at); at = path.win32.dirname(at)) dirs.add(at);
  return {
    stat: async (file: string) => {
      if (all.has(file)) return { isFile: () => true, isDirectory: () => false };
      if (dirs.has(file)) return { isFile: () => false, isDirectory: () => true };
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    },
    readdir: async (folder: string) => {
      if (!dirs.has(folder)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      const names = new Set<string>();
      for (const entry of [...dirs, ...all]) if (path.win32.dirname(entry) === folder) names.add(path.win32.basename(entry));
      return [...names].map(name => ({ name, isDirectory: () => dirs.has(path.win32.join(folder, name)), isFile: () => all.has(path.win32.join(folder, name)) }));
    },
    access: async (file: string) => { if (!all.has(file)) throw new Error('missing'); },
  };
}
const env = { USERPROFILE: 'C:\\Users\\a', LOCALAPPDATA: LOCAL, PATH: '' };
const exe = (version: string, hash?: string) => hash ? path.win32.join(STORE, version, hash, 'claude.exe') : path.win32.join(STORE, version, 'claude.exe');

test('the Store layout is recognised as the desktop app\'s copy by its path', () => {
  assert.ok(isDesktopBundledClaude(exe('2.1.345', 'ab12cd34')));
  assert.ok(isDesktopBundledClaude(exe('2.1.345')));
  assert.ok(!isDesktopBundledClaude(path.win32.join(LOCAL, 'Claude-Data', 'Claude_ExamplePackage', 'other', '2.1.345', 'claude.exe')));
  assert.ok(!isDesktopBundledClaude(OFFICIAL));
});

test('findStoreDesktopClaude: the newest version folder wins (numerically), a file that is not there is never returned', async () => {
  const files = [exe('2.1.9', 'aa'), exe('2.1.10', 'bb'), exe('2.0.99', 'cc')];
  // 2.1.11 has a folder but no claude.exe: it must not be returned, and it must not hide 2.1.10.
  const folders = [path.win32.join(STORE, '2.1.11', 'dd')];
  assert.equal(await findStoreDesktopClaude({ env, io: fakeIo(files, folders) }), exe('2.1.10', 'bb'));
  assert.equal(await findStoreDesktopClaude({ env, io: fakeIo([exe('2.1.9'), exe('2.1.3', 'aa')]) }), exe('2.1.9'), 'a claude.exe directly in the version folder counts');
  assert.equal(await findStoreDesktopClaude({ env, io: fakeIo([], [path.win32.join(STORE, '2.1.11', 'dd')]) }), null, 'an empty folder is not a copy');
  assert.equal(await findStoreDesktopClaude({ env, io: fakeIo([]) }), null);
  assert.equal(await findStoreDesktopClaude({ env: { ...env, LOCALAPPDATA: undefined }, io: fakeIo(files) }), null);
  assert.equal(await findStoreDesktopClaude({ env, io: { stat: fakeIo([]).stat } }), null, 'no readdir at all is just "not found"');
});

test('discovery: a Store copy alone says desktop-bundled (not missing); the earlier candidates still win; an empty Store folder stays missing', { skip: skipUnlessClaudeCode('chat') }, async () => {
  const files = [exe('2.1.345', 'ab12cd34')];
  assert.deepEqual(await discoverClaude({ platform: 'win32', env, io: fakeIo(files) }), { status: 'desktop-bundled', path: null });
  // Explicit override and PATH pointing at the Store copy: never returned either.
  assert.deepEqual(await discoverClaude({ platform: 'win32', env: { ...env, CLAUDE_PATH: files[0] }, io: fakeIo(files) }), { status: 'desktop-bundled', path: null });
  assert.deepEqual(await discoverClaude({ platform: 'win32', env: { ...env, PATH: path.win32.dirname(files[0]!) }, io: fakeIo(files) }), { status: 'desktop-bundled', path: null });
  // An official install (candidate list or PATH) still comes first.
  assert.deepEqual(await discoverClaude({ platform: 'win32', env, io: fakeIo([...files, OFFICIAL]) }), { status: 'found', path: OFFICIAL });
  assert.deepEqual(await discoverClaude({ platform: 'win32', env: { ...env, PATH: path.win32.dirname(files[0]!) }, io: fakeIo([...files, OFFICIAL]) }), { status: 'found', path: OFFICIAL });
  assert.deepEqual(await discoverClaude({ platform: 'win32', env, io: fakeIo([], [path.win32.join(STORE, '2.1.345', 'ab12cd34')]) }), { status: 'missing', path: null });
  assert.deepEqual(await discoverClaude({ platform: 'darwin', env, home: '/Users/a', io: fakeIo(files) }), { status: 'missing', path: null }, 'the Store layout is Windows only');
});

/** The Claude Code block of setup.ps1 (same slice tests/claude-env-launch.test.ts runs), run in Windows PowerShell with a synthetic LOCALAPPDATA. */
function runClaudeFunctions(body: string, local: string, extra: Record<string, string> = {}) {
  const text = readFileSync(SETUP, 'latin1');
  const block = text.slice(text.indexOf("# A parent Claude Code session's variables"), text.indexOf('function Get-WindowsArch'));
  const folder = mkdtempSync(path.join(tmpdir(), 'sh-install-ps-'));
  try {
    const script = path.join(folder, 'driver.ps1');
    writeFileSync(script, "$ErrorActionPreference = 'Stop'\r\nSet-StrictMode -Version Latest\r\n" + block + '\r\n' + body + '\r\n');
    const clean = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && !/^(?:CLAUDE|ANTHROPIC|LOCALAPPDATA|APPDATA|USERPROFILE|PATH)$/i.test(key) && !/^(?:CLAUDE|ANTHROPIC)/i.test(key))) as Record<string, string>;
    const run = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
      env: { ...clean, USERPROFILE: path.join(local, 'home'), APPDATA: path.join(local, 'roaming'), LOCALAPPDATA: path.join(local, 'local'),
        PATH: `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0`, ...extra },
      encoding: 'utf8', windowsHide: true, timeout: 180_000,
    });
    return { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

test('setup.ps1 (Windows PowerShell): the same Store search, same answers', { skip: skipPs }, () => {
  const owned = mkdtempSync(path.join(tmpdir(), 'sh store '));
  try {
    const code = path.join(owned, 'local', 'Claude-Data', 'Claude_ExamplePackage', 'claude-code');
    for (const [version, hash] of [['2.1.9', 'aa'], ['2.1.10', 'bb'], ['2.0.99', 'cc']] as const) {
      mkdirSync(path.join(code, version, hash), { recursive: true });
      writeFileSync(path.join(code, version, hash, 'claude.exe'), 'synthetic');
    }
    mkdirSync(path.join(code, '2.1.11', 'dd'), { recursive: true }); // newest folder, but no claude.exe in it
    const answer = (extra: Record<string, string> = {}) => runClaudeFunctions(
      "$r = Find-ClaudeExecutable; Write-Output ('S=' + $r.Status + '|' + $r.Path); Write-Output ('STORE=' + (Find-StoreBundledClaude))", owned, extra);
    const run = answer();
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /^S=desktop-bundled\|\s*$/m);
    assert.equal(run.stdout.match(/^STORE=(.*)$/m)?.[1]?.trim().toLowerCase(), path.join(code, '2.1.10', 'bb', 'claude.exe').toLowerCase(), 'newest existing version, compared as numbers');
    // An official install later in the search order still wins.
    mkdirSync(path.join(owned, 'home', '.local', 'bin'), { recursive: true });
    const official = path.join(owned, 'home', '.local', 'bin', 'claude.exe');
    writeFileSync(official, 'synthetic');
    assert.match(answer().stdout, new RegExp('^S=found\\|' + official.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&') + '\\s*$', 'm'));
    rmSync(official);
    // Only an empty folder: still missing, and nothing is returned for the missing file.
    rmSync(path.join(owned, 'local', 'Claude-Data'), { recursive: true, force: true });
    mkdirSync(path.join(owned, 'local', 'Claude-Data', 'Claude_ExamplePackage', 'claude-code', '2.1.11', 'dd'), { recursive: true });
    const empty = answer();
    assert.match(empty.stdout, /^S=missing\|\s*$/m);
    assert.match(empty.stdout, /^STORE=\s*$/m);
  } finally { rmSync(owned, { recursive: true, force: true }); }
});

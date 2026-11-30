import path from 'node:path';
import os from 'node:os';
import { constants } from 'node:fs';
import * as filesystem from 'node:fs/promises';
import { SLOT_AGENTS } from '../shared/foundation/edition.mjs';

// I-246 step 2: the program's name comes from the edition file's chat slot (shared/foundation/edition.json: `claude` in this edition).
const COMMAND = SLOT_AGENTS.chat.command;

// The Claude desktop app's own copy of Claude Code (its Code tab): <app data>\Claude\claude-code\<version>\...\claude.exe on Windows
// (also inside an MSIX package's LocalCache\Roaming, and the Microsoft Store version's %LOCALAPPDATA%\Claude-Data\<package>\claude-code\
// <version>\<hash>\claude.exe), ~/Library/Application Support/Claude/claude-code/<version>/ on macOS. It is
// not signed in on its own (the desktop app signs in through its local proxy) and its versioned folder goes away when the app
// updates, so the companion never uses it: the user installs the official Claude Code and signs in once
// (docs/claude/2026-11-25-claude-env-from-session.md).
const DESKTOP_BUNDLED = /[\\/](?:Claude|Claude-Data[\\/][^\\/]+)[\\/]claude-code[\\/]\d+\.\d+\.\d+[^\\/]*[\\/]/i;
export function isDesktopBundledClaude(file) {
  return typeof file === 'string' && DESKTOP_BUNDLED.test(file);
}

const versionParts = name => {
  const found = /^(\d+)\.(\d+)\.(\d+)/.exec(name);
  return found ? [Number(found[1]), Number(found[2]), Number(found[3])] : null;
};
const newerVersion = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
};

// The Microsoft Store version of the Claude desktop app keeps its own claude.exe under
// %LOCALAPPDATA%\Claude-Data\<package>\claude-code\<version>\[<hash>\]claude.exe. Returns the newest existing file (highest version
// folder; several packages are compared by version too), or null. A file that is not there is never returned. Metadata only; the
// caller only uses this to say "the desktop app's copy is what is here", never to run it (scripts/setup.ps1 Find-StoreBundledClaude
// does the same on Windows PowerShell).
export async function findStoreDesktopClaude(options = {}) {
  const env = options.env ?? process.env;
  const io = options.io ?? filesystem;
  if (!env.LOCALAPPDATA) return null;
  const join = path.win32.join;
  const entries = async folder => {
    try { return (await io.readdir(folder, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name); } catch { return []; }
  };
  const isFile = async file => {
    try { return (await io.stat(file)).isFile(); } catch { return false; }
  };
  let best = null;
  const root = join(env.LOCALAPPDATA, 'Claude-Data');
  for (const pack of await entries(root)) {
    const code = join(root, pack, 'claude-code');
    for (const versionName of await entries(code)) {
      const version = versionParts(versionName);
      if (!version || (best && newerVersion(version, best.version) <= 0)) continue;
      const direct = join(code, versionName, 'claude.exe');
      if (await isFile(direct)) { best = { version, file: direct }; continue; }
      for (const hash of (await entries(join(code, versionName))).sort().reverse()) {
        const nested = join(code, versionName, hash, 'claude.exe');
        if (await isFile(nested)) { best = { version, file: nested }; break; }
      }
    }
  }
  return best ? best.file : null;
}

// File metadata only: never execute a candidate or open account/config files.
// The companion always uses the user's own, unmodified Claude Code installation.
// Results: found (path), invalid-override (CLAUDE_PATH is not a file; no fallback), desktop-bundled (CLAUDE_PATH names the desktop
// app's copy, or that copy is the only Claude Code here; no fallback, nothing to run), missing.
export async function discoverClaude(options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const io = options.io ?? filesystem;
  const home = options.home ?? os.homedir();
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const executable = async file => {
    try {
      if (!(await io.stat(file)).isFile()) return false;
      await io.access(file, platform === 'win32' ? constants.F_OK : constants.X_OK);
      return true;
    } catch { return false; }
  };
  const directory = async folder => {
    try { return (await io.stat(folder)).isDirectory?.() === true; } catch { return false; }
  };
  if (env.CLAUDE_PATH) {
    if (!(await executable(env.CLAUDE_PATH))) return { status: 'invalid-override', path: null };
    return isDesktopBundledClaude(paths.resolve(env.CLAUDE_PATH))
      ? { status: 'desktop-bundled', path: null }
      : { status: 'found', path: paths.resolve(env.CLAUDE_PATH) };
  }
  const name = platform === 'win32' ? `${COMMAND}.exe` : COMMAND;
  let bundledSeen = false;
  for (const entry of (env.PATH ?? '').split(platform === 'win32' ? ';' : ':')) {
    const folder = entry.replace(/^"|"$/g, '');
    if (!folder) continue;
    const candidate = paths.resolve(folder, name);
    if (!(await executable(candidate))) continue;
    // A PATH entry into the desktop app's copy is skipped; an official install later on PATH or below still wins.
    if (isDesktopBundledClaude(candidate)) { bundledSeen = true; continue; }
    return { status: 'found', path: candidate };
  }
  // GUI launchers need not inherit the interactive shell PATH. Use a finite list
  // of official install locations; never start a shell or scan the home folder.
  const candidates = platform === 'win32'
    ? [
        paths.join(env.USERPROFILE || home, '.local', 'bin', name), // native installer
        ...(env.LOCALAPPDATA ? [paths.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', name)] : []),
        // npm global install links a .cmd shim; the native binary sits in the package.
        ...(env.APPDATA ? [paths.join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', name)] : []),
      ]
    : [
        paths.join(home, '.local', 'bin', name),
        ...(platform === 'darwin' ? [`/opt/homebrew/bin/${COMMAND}`] : []),
        `/usr/local/bin/${COMMAND}`,
        `/usr/bin/${COMMAND}`,
      ];
  for (const candidate of candidates) {
    if (await executable(candidate)) return { status: 'found', path: candidate };
  }
  // Nothing usable. Say so plainly when the desktop app's copy is what is here: a desktop-app user needs the official one too.
  // Evidence (metadata only): a PATH entry above, the parent session's CLAUDE_CODE_EXECPATH, or the desktop app's claude-code folder.
  if (bundledSeen) return { status: 'desktop-bundled', path: null };
  const execPath = env.CLAUDE_CODE_EXECPATH;
  if (execPath && isDesktopBundledClaude(execPath) && await executable(execPath)) return { status: 'desktop-bundled', path: null };
  const desktopFolder = platform === 'win32'
    ? (env.APPDATA ? paths.join(env.APPDATA, 'Claude', 'claude-code') : null)
    : platform === 'darwin' ? paths.join(home, 'Library', 'Application Support', 'Claude', 'claude-code') : null;
  if (desktopFolder && await directory(desktopFolder)) return { status: 'desktop-bundled', path: null };
  // The Microsoft Store version keeps its copy elsewhere: an actual claude.exe there is the same evidence (an empty folder is not).
  if (platform === 'win32' && await findStoreDesktopClaude({ env, io })) return { status: 'desktop-bundled', path: null };
  return { status: 'missing', path: null };
}

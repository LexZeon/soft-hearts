// I-246 shared pieces (item 2): where an agent's program is, found by the edition file's `agents.<id>.command`, for an agent whose block
// has no discovery of its own (the Claude Code one keeps scripts/claude-discovery.mjs, unchanged: ./index.ts). File metadata only: no
// candidate is ever run or opened, no shell is started and the home folder is not scanned; a finite list of places is looked at.
//
// The order: an override variable the block names (exactly that file; one that is not a file is "invalid-override", with no fallback),
// then PATH (`<command>.exe`, then the `<command>.cmd` npm links, on Windows), then the block's own places (Codex's
// `~/.codex/.sandbox-bin/codex.exe`, say), then the usual install places of command-line agents.
import { constants } from 'node:fs';
import * as filesystem from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** One more place a block says its program is often installed: a folder the app knows by name, then the path below it (the last part is the file). */
export interface AgentProgramPlace {
  /** 'applications': the Mac's own /Applications folder (a desktop app that ships its agent's command line inside itself); macOS only. */
  readonly under: 'home' | 'appData' | 'localAppData' | 'applications';
  readonly path: readonly string[];
  /** Only on these platforms (all when unset). */
  readonly platforms?: readonly NodeJS.Platform[];
}

export type AgentProgramFound =
  | { readonly status: 'found'; readonly path: string }
  | { readonly status: 'invalid-override' | 'desktop-bundled' | 'missing'; readonly path: null };

export interface AgentProgramIo {
  stat(file: string): Promise<{ isFile(): boolean }>;
  access(file: string, mode: number): Promise<void>;
}

export interface DiscoverProgramOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  home?: string;
  io?: AgentProgramIo;
}

const COMMAND = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const PART = /^[^\\/:*?"<>|\u0000-\u001f]{1,128}$/u;

/** The places a block declared, as full paths on this platform (unknown roots and odd parts are dropped, never guessed). */
export function placePaths(places: readonly AgentProgramPlace[], options: DiscoverProgramOptions = {}): string[] {
  const platform = options.platform ?? process.platform, env = options.env ?? process.env;
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const home = platform === 'win32' ? (env.USERPROFILE || options.home || os.homedir()) : (options.home ?? os.homedir());
  const roots = { home, appData: env.APPDATA, localAppData: env.LOCALAPPDATA, applications: platform === 'darwin' ? '/Applications' : undefined } as const;
  const out: string[] = [];
  for (const place of places) {
    if (place.platforms && !place.platforms.includes(platform)) continue;
    const root = roots[place.under];
    if (!root || !place.path.length || !place.path.every(part => PART.test(part) && part !== '..' && part !== '.')) continue;
    out.push(paths.join(root, ...place.path));
  }
  return out;
}

/** Finds `command` (the edition file's agents.<id>.command). */
export async function discoverAgentProgram(command: string, spec: { places?: readonly AgentProgramPlace[]; override?: string } = {},
  options: DiscoverProgramOptions = {}): Promise<AgentProgramFound> {
  if (!COMMAND.test(command)) return { status: 'missing', path: null };
  const platform = options.platform ?? process.platform, env = options.env ?? process.env, io = options.io ?? filesystem;
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const runnable = async (file: string) => {
    try {
      if (!(await io.stat(file)).isFile()) return false;
      await io.access(file, platform === 'win32' ? constants.F_OK : constants.X_OK);
      return true;
    } catch { return false; }
  };
  const override = spec.override ? env[spec.override] : undefined;
  if (override) return await runnable(override) ? { status: 'found', path: paths.resolve(override) } : { status: 'invalid-override', path: null };
  const names = platform === 'win32' ? [`${command}.exe`, `${command}.cmd`] : [command];
  for (const entry of (env.PATH ?? env.Path ?? '').split(platform === 'win32' ? ';' : ':')) {
    const folder = entry.replace(/^"|"$/g, '');
    if (!folder) continue;
    for (const name of names) {
      const candidate = paths.resolve(folder, name);
      if (await runnable(candidate)) return { status: 'found', path: candidate };
    }
  }
  const home = platform === 'win32' ? (env.USERPROFILE || options.home || os.homedir()) : (options.home ?? os.homedir());
  const usual = platform === 'win32'
    ? [
        paths.join(home, '.local', 'bin', `${command}.exe`),
        ...(env.LOCALAPPDATA ? [paths.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', `${command}.exe`)] : []),
        ...(env.APPDATA ? [paths.join(env.APPDATA, 'npm', `${command}.cmd`)] : []),
      ]
    : [
        paths.join(home, '.local', 'bin', command),
        ...(platform === 'darwin' ? [`/opt/homebrew/bin/${command}`] : []),
        `/usr/local/bin/${command}`,
        `/usr/bin/${command}`,
      ];
  for (const candidate of [...placePaths(spec.places ?? [], { ...options, platform, env }), ...usual])
    if (await runnable(candidate)) return { status: 'found', path: candidate };
  return { status: 'missing', path: null };
}

/**
 * I-272 (Mac step 1): an app started from the Dock or Finder on macOS gets launchd's short PATH (/usr/bin:/bin:/usr/sbin:/sbin), not
 * the shell's. An agent that is a Node script (`#!/usr/bin/env node`: what npm installs, DeepSeek Harness's `dsh`) then stops with
 * "env: node: No such file or directory" (seen on the Mac, 2026-12-03). So on macOS and Linux the program's own folder (npm links
 * `node` next to it) and the usual install folders are added to the END of PATH when missing: the user's own PATH order still wins,
 * and a terminal start, which already has them, is unchanged. Windows: the environment is returned as it is.
 */
export function withProgramFolders(env: NodeJS.ProcessEnv, program: string, options: { platform?: NodeJS.Platform; home?: string } = {}): NodeJS.ProcessEnv {
  const platform = options.platform ?? process.platform;
  if (platform === 'win32') return env;
  const home = options.home ?? env.HOME ?? os.homedir();
  const have = (env.PATH ?? '').split(':').filter(Boolean);
  const wanted = [path.posix.dirname(program), path.posix.join(home, '.local', 'bin'), ...(platform === 'darwin' ? ['/opt/homebrew/bin'] : []), '/usr/local/bin', '/usr/bin', '/bin'];
  const added = wanted.filter((folder, index) => path.posix.isAbsolute(folder) && !have.includes(folder) && wanted.indexOf(folder) === index);
  return added.length ? { ...env, PATH: [...have, ...added].join(':') } : env;
}

/**
 * I-272 step 1b: the word a terminal needs for an agent's program, in a line the user is given to copy. Its bare command when PATH
 * leads to the file the app found; otherwise that file's full path (a Mac whose only copy sits inside a desktop app: the bare word
 * is "command not found" in a terminal there). The app's own PATH is asked: after a Dock start that is the short one, and a program
 * in a folder only the shell's PATH has is then written out in full, which is longer and just as right. Windows: always the bare
 * command, as before (a quoted path is not a command in PowerShell).
 */
export function programWordForTerminal(command: string, found: string | null | undefined, options: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {}): string {
  const platform = options.platform ?? process.platform;
  if (platform === 'win32' || !found || !path.posix.isAbsolute(found)) return command;
  const folders = ((options.env ?? process.env).PATH ?? '').split(':').filter(Boolean);
  return folders.some(folder => path.posix.resolve(folder, command) === found) ? command : found;
}

/**
 * The environment of an agent program the shared code starts for a block with no environment of its own: the user's own, minus the
 * app's (ELECTRON_RUN_AS_NODE) and another agent's plumbing (every CLAUDE* and ANTHROPIC_* variable), with colours off.
 */
export function agentProgramEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    const upper = key.toUpperCase();
    if (upper === 'ELECTRON_RUN_AS_NODE' || upper.startsWith('CLAUDE') || upper.startsWith('ANTHROPIC_')) continue;
    env[key] = value;
  }
  env.NO_COLOR = '1';
  return env;
}

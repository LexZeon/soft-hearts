// I-246 step 7 (soft hearts open): where her chat finds `codex`. File metadata only: nothing is run or opened here.
//
// First the shared discovery (scripts/codex-discovery.mjs, frozen and pinned by the smoke: CODEX_PATH exactly, else PATH, else the
// Codex desktop app's own bin folder). When CODEX_PATH is not set and that finds nothing, the places this block declares for the shared
// program finder (CODEX_PROGRAM_ENTRY, plugged in through electron/brain/edition-blocks.ts EDITION_AGENT_PROGRAMS, so the internal
// channel's look finds the same copy): the one the Codex desktop app keeps in its home (`~/.codex/.sandbox-bin/codex.exe`, where a free
// Codex often lives, 11-27). A CODEX_HOME set somewhere else is this block's own business: its .sandbox-bin is looked at instead. A
// CODEX_PATH that points nowhere stays "not found" (the smoke relies on that: it never falls back to a real Codex).
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { discoverCodex } from '../../../../scripts/codex-discovery.mjs';
import type { AgentProgramEntry } from '../../agent-program';
import { placePaths } from '../../agent-program/discover';

/** How the shared program finder finds Codex (agent-program/index.ts): CODEX_PATH exactly, PATH, then the desktop app's home copy. */
export const CODEX_PROGRAM_ENTRY: AgentProgramEntry = Object.freeze({
  agent: 'codex',
  override: 'CODEX_PATH',
  places: Object.freeze([
    { under: 'home' as const, path: ['.codex', '.sandbox-bin', 'codex.exe'], platforms: ['win32' as const] },
    { under: 'home' as const, path: ['.codex', '.sandbox-bin', 'codex'], platforms: ['darwin' as const, 'linux' as const] },
  ]),
});

export const CODEX_NOT_FOUND_MESSAGE = '未找到 Codex。请安装官方 Codex（应用或命令行）并登录，或把 CODEX_PATH 设为 codex 程序的完整路径。';
export const CODEX_BAD_OVERRIDE_MESSAGE = 'CODEX_PATH 指向的 Codex 程序不存在或不能运行。';

export interface CodexLocateOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  /** The shared discovery (a test seam). */
  discover?: () => Promise<{ status: string; path: string | null }>;
  /** Whether a file is a program that can run (a test seam). */
  runnable?: (file: string) => Promise<boolean>;
}

const runnableFile = (platform: NodeJS.Platform) => async (file: string): Promise<boolean> => {
  try {
    if (!(await stat(file)).isFile()) return false;
    await access(file, platform === 'win32' ? constants.F_OK : constants.X_OK);
    return true;
  } catch { return false; }
};

/** The `codex` program her chat starts; throws the block's own words when there is none. */
export async function locateCodex(options: CodexLocateOptions = {}): Promise<string> {
  const env = options.env ?? process.env, platform = options.platform ?? process.platform;
  const found = await (options.discover ?? (() => discoverCodex()))();
  if (found.status === 'found' && found.path) return found.path;
  if (found.status === 'invalid-override' || env.CODEX_PATH) throw new Error(CODEX_BAD_OVERRIDE_MESSAGE);
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const candidates = env.CODEX_HOME
    ? [paths.join(env.CODEX_HOME, '.sandbox-bin', platform === 'win32' ? 'codex.exe' : 'codex')]
    : placePaths(CODEX_PROGRAM_ENTRY.places ?? [], { platform, env, home: options.home ?? os.homedir() });
  for (const candidate of candidates) if (await (options.runnable ?? runnableFile(platform))(candidate)) return candidate;
  throw new Error(CODEX_NOT_FOUND_MESSAGE);
}

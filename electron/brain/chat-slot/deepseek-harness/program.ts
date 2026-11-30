// deep edition: where DeepSeek Harness's `dsh` is, as one entry of the shared agent-program table (electron/brain/edition-blocks.ts
// EDITION_AGENT_PROGRAMS takes it from here). A leaf module: the block finds the program with the shared discovery directly
// (../../agent-program/discover.ts), so it never imports the table's index, which imports edition-blocks.ts back.
import type { AgentProgramEntry } from '../../agent-program';

/**
 * DeepSeek Harness's desktop install puts `dsh.cmd` under its program folder and not on PATH (measured 2026-11-28):
 * `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd`. PATH (`dsh.exe`, `dsh.cmd`) is looked at first.
 */
export const HARNESS_PROGRAM_ENTRY: AgentProgramEntry = Object.freeze({
  agent: 'deepseek-harness',
  // Exactly that file when set (no fallback when it is not a file), like CLAUDE_PATH. The packaging smoke and the pretrial point it at
  // their inert placeholder, which only their interposer turns into the fake Harness.
  override: 'DSH_PATH',
  places: Object.freeze([Object.freeze({ under: 'localAppData' as const, path: Object.freeze(['Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd']),
    platforms: Object.freeze(['win32' as const]) })]),
});

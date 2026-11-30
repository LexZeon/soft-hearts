// I-246 fifth shared batch: which source files are an edition's own chat block (electron/brain/chat-slot/<agent>/, one folder per agent
// its edition file names). Two shared scans read it instead of each edition listing its own files in them:
//   - tests/agent-key.test.ts: the API key module is imported only by the brain's public page and by an edition block's own files
//     (the reader chatAgentKey exists for: a block that talks to its agent's interface directly, deep's DeepSeek fallback);
//   - tests/claude-env-from-session.test.ts: an edition block starts its own program (never Claude Code), so it is a process start the
//     scan accepts without a line in OTHER_PROCESSES, and the Claude Code environment rule does not apply to it (its own tests hold its env).
// Never a block file: the Claude Code block (shared code, the Claude edition's own), the host's shared files directly under chat-slot/
// (engine.ts, launch.ts, ...), and a folder of an agent this edition file does not name. On the Claude edition there is none.
import { EDITION, type Edition } from '../../shared/foundation/edition.mjs';

export const CLAUDE_CODE_BLOCK = 'claude-code';

/** The agent whose edition block `file` (a repository path, forward slashes) belongs to, or null when it is not one. */
export function editionBlockAgent(file: string, edition: Pick<Edition, 'agents'> = EDITION): string | null {
  const match = /^electron\/brain\/chat-slot\/([a-z0-9][a-z0-9-]{0,39})\/[^]+$/.exec(file);
  if (!match) return null;
  const agent = match[1];
  if (agent === CLAUDE_CODE_BLOCK || !Object.hasOwn(edition.agents ?? {}, agent)) return null;
  return agent;
}

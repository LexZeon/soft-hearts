// I-246 shared pieces (item 2): how the app finds and starts an agent's program, by the agent the edition file plugs into a slot.
// The internal channel's look (electron/safety/agent-channel/electron-wiring.ts) asks here, and a block's own launcher may too
// (chat-slot/launch.ts provideChatLaunch). One entry per agent id:
//   - the Claude Code entry is built in and is exactly what the app did before: scripts/claude-discovery.mjs, claudeEnvironment, and the
//     start gate with its short hold (I-202);
//   - an edition adds its own in electron/brain/edition-blocks.ts (EDITION_AGENT_PROGRAMS): extra install places, an override variable,
//     its own environment;
//   - an agent with no entry is found by its command alone (./discover.ts) and gets agentProgramEnvironment.
// The table is read when asked (agentPrograms()), never at import, so a block that imports this module from edition-blocks.ts makes no
// import-order trap.
import { discoverClaude } from '../../../scripts/claude-discovery.mjs';
import { claudeEnvironment } from '../claude-env';
import { CLAUDE_START_GATE, claudeStartGate } from '../claude-start-gate';
import { EDITION_AGENT_PROGRAMS } from '../edition-blocks';
import { agentProgramEnvironment, discoverAgentProgram, type AgentProgramFound, type AgentProgramPlace, type DiscoverProgramOptions } from './discover';

export { commandShellLine, needsCommandShell } from './command-shell';
export { agentProgramEnvironment, discoverAgentProgram, placePaths, programWordForTerminal, withProgramFolders, type AgentProgramFound, type AgentProgramPlace, type DiscoverProgramOptions } from './discover';

/** One agent's program: where it is, what environment it runs in, and the gate each run passes. Every field but `agent` is optional. */
export interface AgentProgramEntry {
  /** The edition file's agent id. */
  readonly agent: string;
  /** An environment variable naming the program exactly (no fallback when it names nothing). */
  readonly override?: string;
  /** More places the program is often installed (after PATH, before the usual ones). */
  readonly places?: readonly AgentProgramPlace[];
  /** The agent's own discovery, used instead of the generic one (Claude Code). */
  readonly discover?: (options: DiscoverProgramOptions) => Promise<AgentProgramFound>;
  /** The environment its processes get (default agentProgramEnvironment). */
  readonly environment?: (source: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
  /** A gate a short run (a look, a version) passes first; unset: none. */
  readonly gate?: () => Promise<{ release(): void }>;
}

/** Built into the shared code: the Claude Code entry, unchanged from before this table. */
const SHARED_AGENT_PROGRAMS: readonly AgentProgramEntry[] = Object.freeze([{
  agent: 'claude-code',
  discover: options => discoverClaude(options),
  environment: source => claudeEnvironment(source),
  gate: () => claudeStartGate.enter({ holdMs: CLAUDE_START_GATE.idleHoldMs }),
}]);

/** Every entry this build has, one per agent id (a second one for an agent is a mistake, not an override). */
export function agentPrograms(extra: readonly AgentProgramEntry[] = EDITION_AGENT_PROGRAMS): readonly AgentProgramEntry[] {
  const all = [...SHARED_AGENT_PROGRAMS, ...extra];
  const seen = new Set<string>();
  for (const entry of all) {
    if (seen.has(entry.agent)) throw new Error(`找程序的方式登记了两次：${entry.agent}`);
    seen.add(entry.agent);
  }
  return Object.freeze(all);
}

const entryFor = (agent: string, table: readonly AgentProgramEntry[]) => table.find(entry => entry.agent === agent) ?? null;

/** Where this agent's program is (`agent`: the edition file's agent, with its id and command). File metadata only. */
export async function findAgentProgram(agent: { readonly id: string; readonly command: string }, options: DiscoverProgramOptions = {},
  table: readonly AgentProgramEntry[] = agentPrograms()): Promise<AgentProgramFound> {
  const entry = entryFor(agent.id, table);
  if (entry?.discover) return entry.discover(options);
  return discoverAgentProgram(agent.command, { places: entry?.places, override: entry?.override }, options);
}

/** The environment this agent's processes get. */
export function agentEnvironment(agent: string, source: NodeJS.ProcessEnv = process.env, table: readonly AgentProgramEntry[] = agentPrograms()): NodeJS.ProcessEnv {
  const entry = entryFor(agent, table);
  return entry?.environment ? entry.environment(source) : agentProgramEnvironment(source);
}

/** The gate a short run of this agent's program passes first, or undefined. */
export function agentRunGate(agent: string, table: readonly AgentProgramEntry[] = agentPrograms()): (() => Promise<{ release(): void }>) | undefined {
  return entryFor(agent, table)?.gate;
}

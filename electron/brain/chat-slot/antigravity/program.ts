// soft hearts gem: where the user's agy is, as an entry of the shared program table (../../agent-program, I-246 shared pieces item 2),
// plugged in by ../../edition-blocks.ts EDITION_AGENT_PROGRAMS. The shared discovery looks at PATH (agy.exe, then an npm agy.cmd), then
// the place Google's installer puts it on Windows, then the usual places of command-line agents; file metadata only, nothing is run.
// The internal channel's look (electron/safety/agent-channel/electron-wiring.ts) and her chat (process.ts findAgy) both find agy here,
// and both run it with the same environment.
//
// No import of process.ts or anything that imports the program table: agent-program/index.ts reads EDITION_AGENT_PROGRAMS from
// edition-blocks.ts, which imports this file, so this file stays a leaf.
import type { AgentProgramEntry } from '../../agent-program';
import { AGY_AGENT } from './descriptor';

/** agy's environment: the user's own (its Google login lives in their profile), minus the app's and other agents' plumbing. */
export function agyEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    const upper = key.toUpperCase();
    if (upper === 'ELECTRON_RUN_AS_NODE' || upper.startsWith('SH_AGY_') || upper.startsWith('SOFT_HEARTS_') || upper.startsWith('ANTHROPIC_') || upper.startsWith('CLAUDE')) continue;
    out[key] = value;
  }
  return out;
}

/** The entry: Google's installer's place on Windows (%LOCALAPPDATA%\agy\bin\agy.exe), and agy's own environment. */
export const AGY_PROGRAM: AgentProgramEntry = Object.freeze({
  agent: AGY_AGENT,
  places: Object.freeze([{ under: 'localAppData' as const, path: Object.freeze(['agy', 'bin', 'agy.exe']), platforms: Object.freeze(['win32' as const]) }]),
  environment: (source: NodeJS.ProcessEnv) => agyEnvironment(source),
});

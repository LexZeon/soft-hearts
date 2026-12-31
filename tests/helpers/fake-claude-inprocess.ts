// The fake `claude mcp ...` without a process: the same logic as tests/fixtures/fake-claude-mcp.mjs (both run runFake from
// tests/fixtures/fake-claude-core.mjs), over a state kept in memory. A real process start can stall for seconds on a busy machine
// (tests/claude-code-repoint.test.ts started ~100 of them and hit its time limit), so matrices and parser variety run here, and
// only the cases about the real spawn (pipes, exit codes, a hang cut off by the clock) start the fixture.
import type { ClaudeCodeRunner, ClaudeRun } from '../../electron/safety/agent-channel/claude-code-link';
import { runFake, type FakeClaudeState } from '../fixtures/fake-claude-core.mjs';

export type { FakeClaudeState };

/** What spawnClaudeRunner reports when its time limit cuts a command off (electron/safety/agent-channel/claude-code-link.ts). */
export const CUT_OFF_ERROR = '没有在时限内结束';

export function inProcessClaude(initial: Partial<FakeClaudeState>) {
  let state: FakeClaudeState = { servers: [], commands: {}, ...structuredClone(initial), calls: [] };
  const runner: ClaudeCodeRunner = async args => {
    const result = runFake([...args], state);
    // A hang is the process that did its change and then never ends: the runner's limit cuts it off, as spawnClaudeRunner reports it.
    if (result.hang) return { code: null, stdout: result.stdout, stderr: result.stderr, error: CUT_OFF_ERROR } satisfies ClaudeRun;
    return { code: result.code, stdout: result.stdout, stderr: result.stderr } satisfies ClaudeRun;
  };
  const read = async () => structuredClone(state);
  /** The next start: failures gone, everything else as the last run left it. */
  const heal = async () => { state = { ...state, failAdd: [], failRemove: [], hang: [] }; };
  return { runner, read, heal };
}

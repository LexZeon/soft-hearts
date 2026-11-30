// soft hearts gem: what keeps agy's tools from running in her chat, and what this block therefore reports to the board.
//
// agy always lists its ~60 built-in tools in its init event (call_mcp_tool, run_command, view_file, search_web, generate_image, the
// browser ones, ...) and the list cannot be emptied. What makes them unusable here is three things together, and the start report says
// "no usable tools" only while all three hold:
//   1. the session runs the tool-less custom agent (agent-file.ts: `tools: []`); its init names that agent (`init.agent`);
//   2. agy was started with a session-only deny list (`--settings <file>`) holding every rule in AGY_DENY_RULES, read back from the file
//      right before agy started (process.ts); mcp(*) is the one that keeps her chat away from the internal channel even when the
//      user's agy has the soft hearts channel registered (it is, since install: I-242);
//   3. its permission mode is not one that runs tools without asking.
// When any of them fails the report lists every tool agy named, and the board refuses the session (board.ts: tools at start).
// The third line is the stream: the first step that is not plain conversation (a tool step, or a kind this block has never seen) is
// reported with toolWanted and the agy process ends with its tree (line.ts); nothing it writes afterwards is read.
//
// Measured on agy 1.5.18 (2026-11-26): read_file and command really were refused by the deny list; whether the browser, image,
// schedule, inbox and subagent tools fall under these rules is not verified (the record says so). Rule 1 and the stream cut cover them.

/** agy's deny-rule spelling for each action kind (deny > ask > allow). Verified on agy 1.5.18 for read_file and command. */
export const AGY_DENY_RULES: readonly string[] = Object.freeze(['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)']);

/** The settings object passed to agy with `--settings` (session only, never saved by agy). */
export function agySettings(): { permissions: { deny: string[] } } {
  return { permissions: { deny: [...AGY_DENY_RULES] } };
}

/** The deny rules a settings text really holds (empty when it is not the settings shape). */
export function denyRulesIn(settingsText: string): string[] {
  try {
    const deny = (JSON.parse(settingsText) as { permissions?: { deny?: unknown } })?.permissions?.deny;
    return Array.isArray(deny) ? deny.filter((rule): rule is string => typeof rule === 'string') : [];
  } catch { return []; }
}

/** Step types that are plain conversation. Anything else ends the turn as a tool (except agy's own error step). */
export const CONVERSATION_STEPS: ReadonlySet<string> = new Set(['user_input', 'agent_response', 'checkpoint']);
/** agy's own error step (seen once for real on 2026-11-27): not a tool; the turn ends as the other side's failure. */
export const AGY_ERROR_STEP = 'error_message';

/** A permission mode that runs tools without asking. */
const PERMISSIVE_MODE = /skip|bypass|danger|yolo/i;

/** What one init event says, as untrusted data: the tool names (cleaned), the model, the agent, the permission mode. */
export interface AgyInit {
  readonly tools: readonly string[];
  readonly model: string | null;
  readonly agent: string | null;
  readonly permissionMode: string | null;
}

export function readInit(raw: unknown): AgyInit {
  const init = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const tools = (Array.isArray(init.tools) ? init.tools : []).filter((name): name is string => typeof name === 'string').slice(0, 300)
    .map(name => name.replace(/[^\w.-]/g, '').slice(0, 80) || 'unnamed');
  const word = (value: unknown, pattern: RegExp) => typeof value === 'string' && pattern.test(value) ? value : null;
  return { tools, model: word(init.model, /^[\w.:-]{1,80}$/), agent: word(init.agent, /^[\w.-]{1,80}$/), permissionMode: word(init.permission_mode, /^[\w.-]{1,80}$/) };
}

/**
 * The tools this session can use, for the board's start report: none while the three things above hold; otherwise every tool agy named
 * (at least one entry, so an init that names no tools but fails a rule is still refused).
 */
export function usableTools(init: AgyInit, startedWith: { agent: string; deny: readonly string[] }): readonly string[] {
  const ours = init.agent === startedWith.agent;
  const denied = AGY_DENY_RULES.every(rule => startedWith.deny.includes(rule));
  const asks = !(init.permissionMode && PERMISSIVE_MODE.test(init.permissionMode));
  if (ours && denied && asks) return [];
  return init.tools.length ? [...init.tools] : ['unknown'];
}

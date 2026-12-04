// soft hearts deep: a small DeepSeek Harness plugin, shipped with the app (package.json extraResources -> resources/deepseek-harness)
// and loaded only by the app's own chat process through chat-only.yml (`dsh --profile acp --patch chat-only.yml`). It never runs in
// the user's own Harness windows and it changes nothing on disk. Each line it writes on stderr starts with "SHCHAT " and is one JSON
// object; electron/brain/chat-slot/deepseek-harness/resident.ts reads them.
//
// For every agent (one ACP session = one agent), at creation, with Harness's documented agent-scoped prompt contributions
// (@deepseek-ai/dsh-system-prompt README: "registering through agent.ctx affects that agent alone and shadows a same-named global"):
//   0. (first) no tools: every global tool hidden from the agent and every call refused (closeTools; 2026-12-04, after an MCP client
//      in the user's own acp layer was measured reaching the model: docs/claude/2026-12-04-deep-acp-mcp.md).
//   1. her persona: the section `deployment:persona-prefix` reads the app's prompt for this session from
//      $SH_PERSONAS/<session id>.txt (written by the app right after session/new, removed when the session closes), literally
//      (`interpolate: false`, so a `{{...}}` in a card is text). Said once per session: {"type":"persona","session":id,"ok":true|false}.
//   2. no working directory: Harness's working-directory service adds a required context "Current working directory: <path>"
//      that `includeRuntimeContext: false` does not remove (measured: she could say a temp path with the user's name in it). The
//      same-named scoped context with empty text shadows it. (The app also opens every session on a neutral folder: two layers.)
// And for every agent: the live text of its answer (`agent/assistant-stream` chunks of type `text-delta`, never `reasoning-delta`):
//   {"type":"text-delta","session":id,"text":"..."}.
// When a hook is not there (a later Harness changed it), the plugin says so ({"type":"hook-missing",...}) and the app falls back:
// the persona inside the message, the whole message instead of live text. Nothing here can turn a tool on.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const name = 'soft-hearts-chat';

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const say = value => { try { process.stderr.write('SHCHAT ' + JSON.stringify(value) + '\n'); } catch { /* stderr closed */ } };

/** The app's prompt for one session, or null when there is none (yet). */
export function personaFor(id, directory = process.env.SH_PERSONAS) {
  if (!directory || !SAFE_ID.test(id)) return null;
  try { return readFileSync(path.join(directory, id + '.txt'), 'utf8'); } catch { return null; }
}

/**
 * Tool names a step's tool set positively names (best effort; an unknown shape says nothing). Harness 0.2.2's step tool set is a
 * resolved view (`view(scope)` -> a Map by name; measured 2026-12-04: the older shapes below never matched it, so a tool that reached
 * the model went unreported): read with the agent as the scope when it is given.
 */
export function toolNames(toolSet, scope) {
  if (!toolSet || typeof toolSet !== 'object') return null;
  const pick = list => Array.isArray(list) ? list.map(item => typeof item === 'string' ? item : item && typeof item.name === 'string' ? item.name : null) : null;
  for (const list of [pick(toolSet.schemas), pick(toolSet.tools), pick(toolSet.names)]) {
    if (list && list.every(item => typeof item === 'string')) return list;
  }
  if (scope !== undefined && typeof toolSet.view === 'function') {
    try { const view = toolSet.view(scope); if (view && typeof view.keys === 'function') return [...view.keys()].filter(name => typeof name === 'string'); } catch { /* unknown */ }
  }
  return null;
}

/** Why every tool call is refused (the model sees this if one ever got through). */
export const NO_TOOLS_REASON = 'soft hearts: this chat has no tools.';

/**
 * Her session sees no tool and can run none (2026-12-04): every global tool hidden from this agent (`tools.restrict({ allow: [] })`,
 * Harness's own per-agent mask; it holds for tools registered later too) and every call refused (`tools.guard`). Before her chat
 * starts, the app also checks Harness's composed tree has no MCP client or tool (tree-check.ts): this is the layer inside the process.
 * Returns what could not be done (empty: both took).
 */
export function closeTools(agentCtx) {
  const missing = [];
  const tools = agentCtx?.tools;
  try { if (typeof tools?.restrict === 'function') tools.restrict({ allow: [] }); else missing.push('tool restriction'); }
  catch (error) { missing.push(`tool restriction: ${String(error?.message ?? error).slice(0, 120)}`); }
  try { if (typeof tools?.guard === 'function') tools.guard(() => NO_TOOLS_REASON); else missing.push('tool guard'); }
  catch (error) { missing.push(`tool guard: ${String(error?.message ?? error).slice(0, 120)}`); }
  return missing;
}

/** Called by Harness with the plugin's context. */
export function apply(ctx) {
  say({ type: 'loaded', v: 1 });
  const told = new Set();
  ctx.on('agent/created', payload => {
    const agent = payload?.agent;
    const id = String(agent?.session?.id ?? '');
    const prompt = agent?.ctx?.systemPrompt;
    // First, before anything else of the session: no tool visible, none runnable.
    if (id) for (const what of closeTools(agent?.ctx)) say({ type: 'hook-missing', session: id, what });
    if (!id || !prompt || typeof prompt.section !== 'function' || typeof prompt.context !== 'function') {
      say({ type: 'hook-missing', session: id, what: 'scoped system prompt' });
      return undefined;
    }
    try {
      prompt.section({
        name: 'deployment:persona-prefix', order: 0, interpolate: false,
        text: context => {
          const persona = personaFor(id);
          if (!told.has(id)) { told.add(id); say({ type: 'persona', session: id, ok: persona !== null }); }
          const names = toolNames(context?.toolSet, context?.scope ?? agent);
          if (names && names.length) say({ type: 'tools', session: id, names: names.slice(0, 50) });
          // No file: the app put the persona inside the message instead (its fallback); the shipped frame says where to find it.
          return persona ?? (process.env.SH_FRAME ?? '');
        },
      });
    } catch (error) { say({ type: 'hook-missing', session: id, what: 'persona', detail: String(error?.message ?? error).slice(0, 200) }); }
    try {
      const order = typeof prompt.getContextOrder === 'function' ? prompt.getContextOrder('WORKING_DIRECTORY') : 100;
      prompt.context({ name: 'working-directory:current', order, required: true, interpolate: false, text: () => '' });
    } catch (error) { say({ type: 'hook-missing', session: id, what: 'working directory', detail: String(error?.message ?? error).slice(0, 200) }); }
    return undefined;
  });
  ctx.on('agent/disposed', payload => { told.delete(String(payload?.agent?.session?.id ?? '')); });
  ctx.on('agent/assistant-stream', payload => {
    const frame = payload?.frame;
    if (frame?.type !== 'chunk' || frame.chunk?.type !== 'text-delta' || typeof frame.chunk.text !== 'string') return;
    say({ type: 'text-delta', session: String(payload?.agent?.session?.id ?? ''), text: frame.chunk.text });
  });
}

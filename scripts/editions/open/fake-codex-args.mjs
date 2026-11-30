// soft hearts open (I-246, joined to main's third batch 11-28): what the packaged smoke's and the pretrial's stand-in Codex accept of the
// command lines the Codex block starts `codex` with (electron/brain/chat-slot/codex/args.ts): the model catalog, the zero-tool check and
// the one app-server. The shared interposer only checks what the three have in common (`--no-daemon`, scripts/lib/smoke-interposer.mjs
// `launch`); every tool switch is checked here, so a launch that lost one never gets `argvOk` and the smoke fails on it. The list is a
// copy of the block's (plain node runs this file, it cannot read TypeScript): tests/open-codex-stand-in.test.ts keeps the two equal and
// runs the block's own argument builders through this check. Pure.

/** A copy of CODEX_CHAT_OVERRIDES (args.ts), in order. */
export const FAKE_CODEX_OVERRIDES = Object.freeze([
  'approval_policy="never"', 'sandbox_mode="read-only"', 'web_search="disabled"', 'mcp_servers={}', 'project_doc_max_bytes=0',
  ...['shell_tool', 'unified_exec', 'apps', 'plugins', 'computer_use', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access',
    'in_app_browser', 'image_generation', 'view_image', 'multi_agent', 'skill_search', 'hooks', 'code_mode', 'code_mode_only', 'code_mode_host',
    'workspace_dependencies', 'sleep_tool', 'goals', 'send_message_to_user_async', 'default_mode_request_user_input', 'current_time_reminder',
    'tool_suggest', 'memories'].map(name => `features.${name}=false`),
  'features.multi_agent_v2={enabled=false,disable_native_tools=true}', 'features.skip_host_skill_discovery=true',
  'tools.experimental_request_user_input.enabled=false', 'tools.update_plan.enabled=false',
  'include_environment_context=false', 'include_permissions_instructions=false', 'include_apps_instructions=false', 'include_collaboration_mode_instructions=false',
  'skills.include_instructions=false', 'analytics.enabled=false', 'suppress_unstable_features_warning=true', 'notify=[]', 'check_for_update_on_startup=false',
]);

const catalogValue = value => typeof value === 'string' && /^model_catalog_json="[^"\u0000-\u001f]+"$/.test(value);
/** `-c <every override>` then `-c model_catalog_json="…"`, starting at `at`; the index after them, or -1. */
function overridesAt(args, at) {
  for (const value of FAKE_CODEX_OVERRIDES) { if (args[at] !== '-c' || args[at + 1] !== value) return -1; at += 2; }
  if (args[at] !== '-c' || !catalogValue(args[at + 1])) return -1;
  return at + 2;
}

/**
 * Which of the three launches `args` is, and whether it is exactly the block's: { ok, command: 'catalog' | 'probe' | 'app-server' | 'other',
 * model (the probe's `-m`, else null), reason }.
 */
export function verifyCodexArguments(args) {
  if (!Array.isArray(args) || !args.every(value => typeof value === 'string') || args.length > 128) return { ok: false, command: 'other', model: null, reason: 'argv is not a string list' };
  if (args[0] !== '--no-daemon') return { ok: false, command: 'other', model: null, reason: 'argv[0] is not --no-daemon' };
  if (args[1] === 'debug' && args[2] === 'models') {
    const ok = args.length === 4 && args[3] === '--bundled';
    return { ok, command: 'catalog', model: null, reason: ok ? null : 'not debug models --bundled' };
  }
  if (args[1] === '-m') {
    const model = args[2];
    if (!/^[\w.:-]{1,80}$/.test(model ?? '') || args[3] !== 'debug' || args[4] !== 'prompt-input') return { ok: false, command: 'probe', model: null, reason: 'not -m <model> debug prompt-input' };
    const at = overridesAt(args, 5);
    const ok = at > 0 && args[at] === '-c' && /^model_reasoning_effort="(?:low|medium|high)"$/.test(args[at + 1] ?? '') && args[at + 2] === 'probe' && args.length === at + 3;
    return { ok, command: 'probe', model, reason: ok ? null : 'a switch is missing or out of place' };
  }
  if (args[1] === 'app-server') {
    const ok = args[2] === '--listen' && args[3] === 'stdio://' && overridesAt(args, 4) === args.length;
    return { ok, command: 'app-server', model: null, reason: ok ? null : 'a switch is missing or out of place' };
  }
  return { ok: false, command: 'other', model: null, reason: 'unexpected command' };
}

/** What the stand-ins print for the catalog (`debug models --bundled`): a small catalog, two models with the tool metadata the block strips. */
export const FAKE_CODEX_CATALOG = JSON.stringify({ models: [{ slug: 'gpt-6.2-sol', shell_type: 'unified_exec', experimental_supported_tools: [] }, { slug: 'gpt-6.1-terra' },
  { slug: 'gpt-6-luna', shell_type: 'unified_exec', tool_mode: 'code_mode_only', experimental_supported_tools: [] }, { slug: 'gpt-5.6-luna' }] });
/** What they print for the zero-tool check (`debug prompt-input`): a request with no tool. */
export const FAKE_CODEX_PROMPT_INPUT = `${JSON.stringify([{ type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'stand-in' }] }])}\n`;

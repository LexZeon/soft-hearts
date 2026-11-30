// I-246 step 7 (soft hearts open): how her chat starts `codex app-server` (kept open, 11-28), and the zero-tool check's own command.
// Pure: no process, no file.
//
// Codex brings its own tools (a shell, code mode, sub-agents, a plan tool, web search, images, apps, plugins, skills, MCP servers from
// the user's ~/.codex/config.toml) and a long system prompt of its own. Nothing here can make it promise not to use them; what the
// block does is (1) turn every one of them off with the CLI's own switches, (2) render the request it would send with exactly those
// switches (`codex debug prompt-input`, in an empty CODEX_HOME: no login, no model call) and report every tool still in it to the board
// (server.ts check), (3) report a switch missing from the app-server's command line, or a guard missing from a thread (thread.ts), as a
// tool left on (missingOffSwitches, threadParamProblems), and (4) report any tool, command, file change, search or request for approval
// that still shows up during a turn (events.ts, slot.ts). The board stops the turn and the conversation on any of these
// (chat-slot/board.ts).
//
// Measured on codex-cli 0.167.0-alpha.3.2 (2026-11-27, docs/claude/2026-11-27-i246-open-rebuild.md): with only `-c mcp_servers={}` the
// rendered request still carries exec, wait, request_user_input, sleep and six collaboration tools; with the feature switches but the
// shipped model catalog it still carries exec and wait (the luna models' metadata asks for code mode); with the switches below and the
// catalog stripped of tool metadata (stripCatalog) it carries no tool at all.

/** Feature flags turned off for her chat (`-c features.<name>=false` each). */
export const CODEX_FEATURES_OFF = Object.freeze([
  'shell_tool', 'unified_exec', 'apps', 'plugins', 'computer_use', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access',
  'in_app_browser', 'image_generation', 'view_image', 'multi_agent', 'skill_search', 'hooks', 'code_mode', 'code_mode_only', 'code_mode_host',
  'workspace_dependencies', 'sleep_tool', 'goals', 'send_message_to_user_async', 'default_mode_request_user_input', 'current_time_reminder',
  'tool_suggest', 'memories',
]);

/**
 * Every `-c` override her chat runs with, in the zero-tool check too. Besides the features: no approvals asked (nothing may run), a
 * read-only sandbox, no web search, no MCP server at all (the user's own, soft hearts' internal channel included: plan section 7 line 6),
 * no project instructions, no update-plan or ask-the-user tool, none of Codex's environment / permission / app / skill / plugin
 * paragraphs in the request, no analytics.
 */
export const CODEX_CHAT_OVERRIDES = Object.freeze([
  'approval_policy="never"',
  'sandbox_mode="read-only"',
  'web_search="disabled"',
  'mcp_servers={}',
  'project_doc_max_bytes=0',
  ...CODEX_FEATURES_OFF.map(name => `features.${name}=false`),
  'features.multi_agent_v2={enabled=false,disable_native_tools=true}',
  'features.skip_host_skill_discovery=true',
  'tools.experimental_request_user_input.enabled=false',
  'tools.update_plan.enabled=false',
  'include_environment_context=false',
  'include_permissions_instructions=false',
  'include_apps_instructions=false',
  'include_collaboration_mode_instructions=false',
  // Codex's own skills paragraph in every request lists "Skill roots" as the user's home folder (user name included), and that went to
  // OpenAI with every sentence (measured 11-28 on a real account); off, the paragraph is gone and each turn is about 4/10 shorter.
  'skills.include_instructions=false',
  'analytics.enabled=false',
  'suppress_unstable_features_warning=true',
  // The app-server loads the user's config.toml (it has no --ignore-user-config): a program the user set to run after every turn, and
  // the update check, are turned off here (a list and a flag: these replace the user's value, unlike a table).
  'notify=[]',
  'check_for_update_on_startup=false',
]);

/** In front of every command: never attach to a running Codex background server (the shared daemon has the user's sessions in it). */
export const CODEX_LEADING_FLAGS = Object.freeze(['--no-daemon']);
/** The app-server's own flags: stdio, nothing else (no websocket, no remote control). */
export const CODEX_APP_SERVER_FLAGS = Object.freeze(['app-server', '--listen', 'stdio://']);

/** How hard the model thinks: the caller's wish, or low (a companion answers, it does not work a problem). */
export type CodexEffort = 'low' | 'medium' | 'high';

const overrideArgs = (catalogFile: string): string[] => [
  ...CODEX_CHAT_OVERRIDES.flatMap(value => ['-c', value]),
  '-c', `model_catalog_json=${tomlString(catalogFile)}`,
];

/** A TOML basic string (the value side of `-c key=value`). */
export function tomlString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\u0000-\u001f\u007f]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`;
}

/**
 * The one app-server her chat keeps open: `codex --no-daemon app-server --listen stdio:// <overrides>`. The model, effort, folder and
 * instructions are per thread and per turn (thread.ts); the user's own CODEX_HOME (and so the login) is used as it is.
 */
export function codexAppServerArguments(catalogFile: string): string[] {
  return [...CODEX_LEADING_FLAGS, ...CODEX_APP_SERVER_FLAGS, ...overrideArgs(catalogFile)];
}

/** The zero-tool check: the same overrides, rendered without a model call (`codex debug prompt-input`, run in an empty CODEX_HOME). */
export function codexProbeArguments(plan: { model: string; effort: CodexEffort; catalogFile: string }): string[] {
  return [...CODEX_LEADING_FLAGS, '-m', plan.model, 'debug', 'prompt-input', ...overrideArgs(plan.catalogFile), '-c', `model_reasoning_effort=${tomlString(plan.effort)}`, 'probe'];
}

/** The shipped model catalog (`codex debug models --bundled`), which the stripped one is made from. */
export function codexCatalogArguments(): string[] {
  return [...CODEX_LEADING_FLAGS, 'debug', 'models', '--bundled'];
}

/**
 * The switches missing from the app-server's command line, each named as the tool it would leave on. Empty when every one is there. The
 * block reports these to the board as tools at the start (slot.ts): a command line that lost a switch never gets a clean start.
 */
export function missingOffSwitches(argv: readonly string[]): string[] {
  const overrides = new Set<string>();
  for (let i = 0; i < argv.length - 1; i++) if (argv[i] === '-c') overrides.add(argv[i + 1]!);
  const missing: string[] = [];
  for (const value of CODEX_CHAT_OVERRIDES) if (!overrides.has(value)) missing.push(`switch:${value}`);
  if (![...overrides].some(value => value.startsWith('model_catalog_json='))) missing.push('switch:model_catalog_json');
  for (const flag of [...CODEX_LEADING_FLAGS, 'app-server']) if (!argv.includes(flag)) missing.push(`switch:${flag}`);
  const listen = argv.indexOf('--listen');
  if (listen < 0 || argv[listen + 1] !== 'stdio://') missing.push('switch:--listen stdio://');
  for (const dangerous of ['--dangerously-bypass-approvals-and-sandbox', '--approve-for-me', '--add-dir', '--enable', '--worktree', '--remote',
    '--code-mode-host', '--cloud-skills-snapshot', '--analytics-default-enabled', '--startup-sign-out', '--ws-auth'])
    if (argv.includes(dangerous)) missing.push(`switch:${dangerous}`);
  return missing;
}

/**
 * The shipped catalog with every model's tool metadata removed: the luna models ask for code mode, a shell and extra tools through
 * their metadata even when the feature switches are off (the same fields electron/safety/codex.ts strips for the frozen Codex chat).
 * Every model name and inference setting stays. Throws when the text is not a catalog.
 */
export function stripCatalog(raw: string): string {
  const catalog = JSON.parse(raw) as { models?: Record<string, unknown>[] };
  if (!catalog || !Array.isArray(catalog.models) || !catalog.models.length) throw new Error('Codex 没有给出型号目录。');
  for (const model of catalog.models) {
    if (!model || typeof model !== 'object') throw new Error('Codex 的型号目录读不懂。');
    delete model.apply_patch_tool_type;
    delete model.tool_mode;
    delete model.multi_agent_version;
    model.shell_type = 'disabled';
    model.experimental_supported_tools = [];
    model.supports_search_tool = false;
  }
  return JSON.stringify(catalog);
}

/**
 * The tools in a rendered request (`codex debug prompt-input` prints the model-visible input list as JSON): every named tool of every
 * item that carries a `tools` list, namespaces opened. null when the text is not that list (the check had no result).
 */
export function toolsInPromptInput(raw: string): string[] | null {
  let items: unknown;
  try { items = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(items) || !items.length) return null;
  const found: string[] = [];
  const walk = (tools: unknown, prefix: string): void => {
    if (!Array.isArray(tools)) { found.push(`${prefix}?`); return; }
    for (const tool of tools) {
      const value = (tool && typeof tool === 'object' ? tool : {}) as { name?: unknown; type?: unknown; tools?: unknown };
      const name = typeof value.name === 'string' ? value.name : typeof value.type === 'string' ? value.type : '?';
      if (value.tools !== undefined) walk(value.tools, `${prefix}${name}.`);
      else found.push(`${prefix}${name}`);
    }
  };
  // Codex's skills paragraph is not a tool, but it carries the user's home folder path: seeing it means the switch that removes it is not working.
  if (raw.includes('<skills_instructions>')) found.push('skills_instructions');
  for (const item of items) {
    if (!item || typeof item !== 'object') return null;
    const tools = (item as { tools?: unknown }).tools;
    if (tools !== undefined) walk(tools, '');
  }
  return found;
}

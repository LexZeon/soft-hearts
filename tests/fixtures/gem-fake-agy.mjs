// A stand-in for Google's Antigravity CLI (agy) in the gem tests: no network, no Google account. The app's Antigravity block
// (electron/brain/chat-slot/antigravity/) starts it through its real starter and the SOFT_HEARTS_GEM_AGY_COMMAND seam, so it gets exactly
// the arguments, folder and environment the real agy would. Its events have the shape of a real three-turn probe on agy 1.5.18
// (2026-11-26, recorded in the gem clone); the words here are made up.
//
//   - init: at start (FAKE_AGY_INIT=eager, the default, like the real agy) or after the first message (lazy: lets a scene choose it).
//     It lists agy's real ~60 global tool names; it names the custom agent given with --agent when the folder it works in holds
//     .agents/agents/<name>.md (like the real agy), unless FAKE_AGY_AGENT=ignored.
//   - each message plays one turn. A message holding `场景:<scene>` acts out a scene of the chat socket's contract
//     (tests/helpers/chat-slot-contract.ts) or one of the extra failures below; anything else is an ordinary answer.
//   - FAKE_AGY_RECORD: a file to append one JSON line per start and per message (args, folder, files, settings, environment keys).
//   - FAKE_AGY_RELEASE: a file whose appearance lets the `slow` scene go on.
//   - FAKE_AGY_CHILD=1: starts a helper process that never ends (its pid is recorded), to show the whole tree is ended.
//   - FAKE_AGY_START_MS: how long it takes to start (the real agy's cold start is 4.5 to 10 s): nothing is written or read before then.
//   - its saved conversations (agy keeps every session in the user's own history; 11-28): FAKE_AGY_STORE names a JSON file standing for
//     that history ([{ id, size, modified, title }]); a session adds its conversation there (title "(untitled)" until its first message)
//     and writes agy's "Created conversation <id>" line to --log-file. `conversations list` and `conversations clean [--dry-run] [--yes]
//     [id...]` answer the way agy 1.5.18 does (probed 11-28); clean with no id matches every conversation, as agy's would.
//     FAKE_AGY_CREATE=early: the conversation is made at once, before the start delay (a process ended before its init still made one);
//     FAKE_AGY_INIT_ID=none: init carries no conversation id; FAKE_AGY_LOG=none: no log is written; FAKE_AGY_CLEAN=fail: clean fails;
//     FAKE_AGY_PREVIEW=odd: the preview names one more conversation than asked.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const STORE = process.env.FAKE_AGY_STORE || '';
const readStore = () => { try { return JSON.parse(readFileSync(STORE, 'utf8')); } catch { return []; } };
const writeStore = list => { if (!STORE) return; const temp = `${STORE}.${process.pid}.tmp`; writeFileSync(temp, JSON.stringify(list)); renameSync(temp, STORE); };
const row = c => `${c.id}  ${(c.size || '416.0 KB').padEnd(8)}  ${c.modified || '2026-11-28 07:40'}  idle    ${c.title}`;

if (process.argv[2] === 'conversations') {
  const sub = process.argv[3], rest = process.argv.slice(4);
  if (process.env.FAKE_AGY_RECORD) appendFileSync(process.env.FAKE_AGY_RECORD, JSON.stringify({ conversations: [sub, ...rest], pid: process.pid }) + '\n');
  const list = readStore();
  if (sub === 'list') {
    process.stdout.write(`Saved conversations: ${list.length}\n\nID                                    SIZE      MODIFIED          STATUS  TITLE\n${list.map(row).join('\n')}\n`);
    process.exit(0);
  }
  if (sub === 'clean') {
    const flags = rest.filter(arg => arg.startsWith('-')), ids = rest.filter(arg => !arg.startsWith('-'));
    if (flags.some(flag => !['--dry-run', '--yes', '-y'].includes(flag))) { process.stderr.write('Error: this stand-in knows no filter\n'); process.exit(2); }
    for (const id of ids) if (!list.some(c => c.id === id)) { process.stderr.write(`Error: conversation "${id}" not found\n`); process.exit(1); }
    const matched = ids.length ? list.filter(c => ids.includes(c.id)) : list;
    const shown = process.env.FAKE_AGY_PREVIEW === 'odd' ? [...matched, { id: randomUUID(), title: 'someone else' }] : matched;
    const table = `Matched ${shown.length} conversation(s) to delete (416.0 KB on disk):\n  ID                                    SIZE      MODIFIED    ROLE  TITLE\n${shown.map(c => `  ${c.id}  416.0 KB  2026-11-28  main  ${c.title}`).join('\n')}\n`;
    if (flags.includes('--dry-run')) { process.stdout.write(`${table}\nDry run only; no changes made.\n`); process.exit(0); }
    if (process.env.FAKE_AGY_CLEAN === 'fail') { process.stderr.write('Error: the conversation store is busy\n'); process.exit(1); }
    writeStore(list.filter(c => !matched.includes(c)));
    process.stdout.write(`${table}Deleted ${matched.length} conversation(s), reclaimed 416.0 KB.\n`);
    process.exit(0);
  }
  process.stderr.write('Error: unknown subcommand\n');
  process.exit(2);
}

const TOOLS = ['ask_custom_permission', 'ask_permission', 'ask_question', 'browser_click_element', 'browser_drag_pixel_to_pixel', 'browser_get_dom',
  'browser_get_network_request', 'browser_input', 'browser_list_network_requests', 'browser_mouse_down', 'browser_mouse_up', 'browser_move_mouse',
  'browser_press_key', 'browser_refresh_page', 'browser_resize_window', 'browser_scroll', 'browser_scroll_dom', 'browser_select_option', 'browser_subagent',
  'call_mcp_tool', 'capture_browser_console_logs', 'capture_browser_screenshot', 'click_browser_pixel', 'command_status', 'define_subagent', 'delete_knowledge',
  'execute_browser_javascript', 'find_by_name', 'finish', 'generate_image', 'grep_search', 'invoke_subagent', 'list_browser_pages', 'list_dir',
  'list_permissions', 'list_plugin_accounts', 'list_resources', 'manage_inbox', 'manage_subagents', 'manage_task', 'multi_replace_file_content',
  'notebook_edit', 'notebook_execution', 'open_browser_url', 'read_browser_page', 'read_resource', 'read_url_content', 'replace_file_content', 'run_command',
  'run_workflow', 'schedule', 'search_marketplace', 'search_web', 'sed_file', 'send_command_input', 'send_message', 'view_file', 'wait', 'wait_5_seconds',
  'write_to_file'];

const env = process.env;
const record = entry => { if (env.FAKE_AGY_RECORD) appendFileSync(env.FAKE_AGY_RECORD, JSON.stringify(entry) + '\n'); };
const args = process.argv.slice(2);
const value = flag => (args.includes(flag) ? args[args.indexOf(flag) + 1] ?? '' : '');
const settingsArg = value('--settings');
let settings = null;
try { settings = JSON.parse(existsSync(settingsArg) ? readFileSync(settingsArg, 'utf8') : settingsArg); } catch { settings = null; }
const agentName = value('--agent');
const agentPath = agentName && /^[\w-]+$/.test(agentName) ? path.join(process.cwd(), '.agents', 'agents', agentName + '.md') : '';
const agentFile = agentPath && existsSync(agentPath) ? readFileSync(agentPath, 'utf8') : null;
const listing = dir => readdirSync(dir).flatMap(name => { const full = path.join(dir, name); return statSync(full).isDirectory() ? [name + '/', ...listing(full).map(inner => name + '/' + inner)] : [name]; });
let helper = null;
if (env.FAKE_AGY_CHILD === '1') helper = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
record({ start: { pid: process.pid, helper: helper?.pid ?? null, args, cwd: process.cwd(), cwdEntries: listing(process.cwd()), agent: agentName, agentFile, settings,
  plumbing: Object.keys(env).filter(key => /^(SH_AGY_|SOFT_HEARTS_|ANTHROPIC_|CLAUDE|ELECTRON_RUN_AS_NODE)/i.test(key)) } });

const out = event => process.stdout.write(JSON.stringify(event) + '\n');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const CONVERSATION = randomUUID();
let created = false;
/** agy makes the conversation (in the user's history) when its session starts: noted in the store and in its own log. */
const create = () => {
  if (created) return;
  created = true;
  if (STORE) writeStore([...readStore(), { id: CONVERSATION, title: '(untitled)' }]);
  const logFile = value('--log-file');
  if (logFile && env.FAKE_AGY_LOG !== 'none') appendFileSync(logFile, `I1128 07:40:34.265814       1 server.go:1269] Created conversation ${CONVERSATION} (fake)\n`);
};
const titled = text => { if (!STORE) return; writeStore(readStore().map(c => c.id === CONVERSATION && c.title === '(untitled)' ? { ...c, title: text.slice(0, 40) || '(untitled)' } : c)); };
const model = value('--model') || 'gemini-4-hydrogen-low';
/** The init event; `agent` null: agy's default agent (it names none). */
const ownAgent = agentFile !== null && env.FAKE_AGY_AGENT !== 'ignored' ? agentName : null;
const initEvent = (agent = ownAgent, mode = env.FAKE_AGY_MODE || 'request-review') => (create(),
  { event: 'init', ...(env.FAKE_AGY_INIT_ID === 'none' ? {} : { conversation_id: CONVERSATION }), init: { model, cwd: process.cwd(), tools: TOOLS, ...(agent ? { agent } : {}), permission_mode: mode } });
let step = 0, turns = 0;
const usage = { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0 };
const stepUpdate = extra => out({ event: 'step_update', step_update: { conversation_id: CONVERSATION, step_index: step++, ...extra } });
const userInput = () => stepUpdate({ state: 'DONE', step_type: 'user_input' });
const say = text => { const index = step++; out({ event: 'step_update', step_update: { conversation_id: CONVERSATION, step_index: index, state: 'ACTIVE', step_type: 'agent_response', text_delta: text } }); };
const result = (response, status = 'SUCCESS', extra = {}) => {
  turns++;
  usage.input_tokens += 3300; usage.output_tokens += 20; usage.thinking_tokens += 10; usage.cache_read_tokens += turns > 1 ? 2900 : 0;
  out({ event: 'result', result: { conversation_id: CONVERSATION, status, response, duration_seconds: 0.1, num_turns: turns, usage: { ...usage, total_tokens: usage.input_tokens + usage.output_tokens }, ...extra } });
};

if (env.FAKE_AGY_START === 'auth') {
  process.stderr.write(`Error: Authentication required. Run agy to sign in. (config ${env.USERPROFILE || env.HOME || ''}${path.sep}.gemini)\n`);
  process.exit(1);
}
if (env.FAKE_AGY_CREATE === 'early') create();
const lazy = env.FAKE_AGY_INIT === 'lazy';
const startMs = Number(env.FAKE_AGY_START_MS) || 0;
const ready = startMs > 0 ? sleep(startMs) : Promise.resolve();
if (!lazy) void ready.then(() => out(initEvent()));

let buffer = '', chain = ready, first = true;
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  let at;
  while ((at = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, at);
    buffer = buffer.slice(at + 1);
    let message;
    try { message = JSON.parse(line); } catch { continue; }
    const text = typeof message?.message?.content === 'string' ? message.message.content : '';
    record({ message: text, event: message?.event ?? null, pid: process.pid });
    const isFirst = first;
    if (isFirst) titled(text);
    first = false;
    chain = chain.then(() => play(text, isFirst));
  }
});
process.stdin.on('end', () => { chain.then(() => { helper?.kill(); process.exit(0); }); });

async function play(text, isFirst) {
  // The last scene word in the message (a session turn wraps it in the app's JSON window, so it ends at the first non-word character).
  const scenes = [...text.matchAll(/场景:([a-z][a-z-]*)/g)];
  const scene = scenes.length ? scenes.at(-1)[1] : null;
  if (lazy && isFirst && scene !== 'no-start-report') out(scene === 'tools-at-start' ? initEvent(null) : initEvent());
  await sleep(2);
  switch (scene) {
    case null: {
      userInput();
      // A small call that asks for one JSON object (in its words or in the system prompt, which is the agent file's body) gets one.
      // Her chat's turns carry the app's window (<conversation-data>): those are answered in words.
      const chat = text.includes('<conversation-data>');
      const answer = !chat && (/JSON/.test(text) || /JSON/.test(agentFile ?? '')) ? '{"ok":true}' : `收到：${text.slice(0, 12)}`;
      say(answer.slice(0, 3)); await sleep(2); say(answer.slice(3) + '\n');
      result(answer + '\n'); return;
    }
    case 'reply': userInput(); say('你好，'); await sleep(2); say('在呢。\n'); result('你好，在呢。\n'); return;
    case 'slow':
      userInput(); say('');
      while (!(env.FAKE_AGY_RELEASE && existsSync(env.FAKE_AGY_RELEASE))) await sleep(10);
      say('慢慢'); result('慢慢'); return;
    case 'silent': userInput(); return;
    case 'held': userInput(); say('先说'); return;
    case 'late-after-stop': userInput(); say('先说'); return;
    case 'fails-midway': userInput(); say('说到一半'); await sleep(2); result('', 'ERROR', { error: 'RESOURCE_EXHAUSTED: weekly quota exceeded for this account' }); return;
    case 'wants-tool':
      userInput(); say('先说');
      stepUpdate({ state: 'ACTIVE', step_type: 'tool', tool_name: 'run_command' });
      await sleep(2); say('后面'); result('先说后面'); return;
    case 'tools-at-start':
      if (!lazy) out(initEvent(null));
      userInput(); say('不该出来'); result('不该出来'); return;
    case 'bypass': out(initEvent(agentName, 'bypassPermissions')); userInput(); say('不该出来'); result('不该出来'); return;
    case 'no-start-report': userInput(); say('没有报告'); result('没有报告'); return;
    case 'ends-twice': userInput(); say('一次'); result('一次'); await sleep(2); say('两次'); out({ event: 'result', result: { status: 'SUCCESS', response: '一次两次', num_turns: turns, usage } }); return;
    case 'empty': userInput(); await sleep(2); result(''); return;
    case 'error-message':
      userInput();
      stepUpdate({ state: 'DONE', step_type: 'error_message', error_message: { message: 'INTERNAL: synthetic agy failure' } });
      await sleep(2); say('AFTER_ERROR_MUST_NOT_SHOW'); return;
    case 'unknown-step': userInput(); say('先说'); stepUpdate({ state: 'ACTIVE', step_type: 'browser_action' }); say('后面'); return;
    case 'model': userInput(); result('', 'ERROR', { error: 'model gemini-x-unknown not found' }); return;
    case 'network': userInput(); result('', 'ERROR', { error: 'fetch failed: getaddrinfo ENOTFOUND generativelanguage.example' }); return;
    case 'login': userInput(); result('', 'ERROR', { error: 'UNAUTHENTICATED: please sign in again' }); return;
    case 'crash': userInput(); say('说到一半'); await sleep(5); process.stderr.write('panic: something broke\n'); process.exit(3); return;
    default: userInput(); say(`不认识的场景 ${scene}`); result(`不认识的场景 ${scene}`);
  }
}

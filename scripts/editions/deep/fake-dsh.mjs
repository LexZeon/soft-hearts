#!/usr/bin/env node
// soft hearts deep: a stand-in for `dsh --profile acp --patch chat-only.yml` (DeepSeek Harness over the Agent Client Protocol), for the
// tests (in process, through streams), the packaging smoke (as a program: ./smoke-stand-in.mjs) and the pretrial (./fake-dsh-relay.mjs
// builds on it). It never reaches DeepSeek or any network, never reads Harness's own files, and writes only into the folders the app gave
// it (SH_SESSIONS, SH_STORAGES) and its own log.
//
// It speaks just what the app's block uses: initialize, session/new (with config options), session/set_config_option, session/prompt,
// session/cancel, session/close; the plugin's stderr lines (SHCHAT loaded / persona / text-delta / tools). What it acts the way the real
// Harness did on 2026-11-28 (docs/claude/2026-11-28-i246-deep-edition.md, "接上新主线、修真测问题"):
//   - the routes: the official route is always listed (with or without a key saved in Harness); the account route only once the
//     account's models were fetched, which a process's first session/new does not wait for (it shows from the next answer on);
//   - a session's archive under SH_SESSIONS (`--C---/<id>/session.v4.jsonl`) and its cache under SH_STORAGES
//     (`session_projcache/sessions/<id>.json`), both holding the turn's whole window;
//   - usage as a `usage_update` notification ({ used, size }), not in the prompt answer;
//   - the official route with no key: "no API key for provider route".
// In process a turn's last text block may carry `场景:<scene>` to act a scene out (the contract tests' convention); otherwise it answers
// FAKE_DSH_REPLY. As a program it answers the way the smoke expects (fakeSmokeTurn).
//
// Modes (environment for the program, options in process):
//   FAKE_DSH_PLUGIN   ok (default) | none (no plugin: no stderr lines, the whole message only) | persona-missing (the persona is
//                     acknowledged as not found) | no-ack (live text but no persona acknowledgement at all)
//   FAKE_DSH_ROUTES   account (default: signed in) | official (not signed in: only the official route) | none (nothing listed)
//   FAKE_DSH_ACCOUNT_LATE  0: the account route is listed from the first session/new on (default: from the next answer on)
//   FAKE_DSH_OFFICIAL_KEY  0: no API key saved in Harness (the official route's prompts are refused)
//   FAKE_DSH_CACHE_AFTER_CLOSE  1: the session cache is written once more just after the session is closed
//   FAKE_DSH_IMAGES   1: initialize says it takes pictures
//   FAKE_DSH_LOG      a file to append the program's log to (the smoke reads it with readFakeDshLogs)
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseConversation } from '../../lib/fake-claude.mjs';

export const FAKE_DSH_REPLY = Object.freeze(['你好，', '桌面伙伴已连接。']);
/** The arguments the app starts Harness with (electron/brain/chat-slot/deepseek-harness/resident.ts HARNESS_ARGS). */
export const FAKE_DSH_ARGS = Object.freeze(['--profile', 'acp', '--patch', 'chat-only.yml']);
/** What the app's own folder for Harness may hold (resident.ts harnessHome and the shipped files): nothing of the user's. */
export const FAKE_DSH_OWN_FILES = Object.freeze(['chat-only.yml', 'soft-hearts-chat.mjs', 'sessions', 'storages', 'attachments', 'personas']);
export const FAKE_DSH_HOLD = 'WAIT';
/** The tree check's extra argument (resident.ts HARNESS_DUMP_ARGS). */
export const FAKE_DSH_DUMP = '--dump-config';

/**
 * A composed tree the way `dsh --profile acp --patch chat-only.yml --dump-config` prints it (js-yaml block output with `# ==` source
 * lines; a short excerpt of Harness 0.2.2's): the tool entries off, the app's own plugin last. `mcp`: the user's acp layer added an MCP
 * client under its own id (what the chat-only patch cannot reach). Pure.
 */
export function fakeComposedTree(cwd, mcp = false) {
  const plugin = pathToFileURL(path.join(cwd, 'chat-only.yml')).href.replace(/chat-only\.yml$/u, 'soft-hearts-chat.mjs');
  return [
    '# == @deepseek-ai/dsh-base',
    '- id: plugin-manager',
    "  name: '@deepseek-ai/dsh-plugin-manager'",
    "  disabled: !!js '!ctx.get(''profileContext'')'",
    '- id: llm',
    "  name: '@deepseek-ai/dsh-llm'",
    '# == @deepseek-ai/dsh-base, patched by chat-only.yml',
    '- id: tool-bash',
    "  name: '@deepseek-ai/dsh-tool-bash'",
    '  disabled: true',
    '- id: mcp-resources',
    "  name: '@deepseek-ai/dsh-mcp-resources'",
    '  disabled: true',
    '# == @deepseek-ai/dsh-base',
    '- id: tools',
    "  name: '@deepseek-ai/dsh-tools'",
    '- id: tool-executor-native',
    "  name: '@deepseek-ai/dsh-tool-executor-native'",
    '- id: agent-loop',
    "  name: '@deepseek-ai/dsh-agent-loop'",
    '  config:',
    '    agents: []',
    ...(mcp ? ['# == cordis.patch.yml', '- id: my-tools', "  name: '@deepseek-ai/dsh-mcp-client'", '  config:', '    serverName: tools', '    transport: stdio',
      '    command: node', '    args:', '      - server.js'] : []),
    '# == chat-only.yml',
    '- id: soft-hearts-chat',
    '  name: >-',
    `    ${plugin}`,
    '',
  ].join('\n');
}
const SCENE = '场景:';
const OFFICIAL_NO_KEY = 'Internal error: turn failed: llm-deepseek: no API key for provider route "deepseek-official"; store DEEPSEEK_API_KEY through the credentials service';

/**
 * Starts one fake Harness on three streams. `respond(turn)` answers a prompt (default: the in-process scenes); `log(entry)` receives the
 * program log's entries. Returns its control: the records, release() for a waiting scene, the sessions.
 */
export function startFakeHarness({ stdin, stdout, stderr, env = {}, argv = [], cwd = process.cwd(), exit = () => {}, respond = sceneTurn, log = () => {} }) {
  const plugin = env.FAKE_DSH_PLUGIN || 'ok';
  const routes = env.FAKE_DSH_ROUTES || 'account';
  const images = env.FAKE_DSH_IMAGES === '1';
  const records = [];
  const sessions = new Map();
  let nextSession = 0, seq = 0, gone = false, accountListed = env.FAKE_DSH_ACCOUNT_LATE === '0';
  const gate = { current: null };
  const record = value => { records.push(value); };
  const send = message => { if (!gone) stdout.write(JSON.stringify(message) + '\n'); };
  const say = value => { if (!gone && plugin !== 'none') stderr.write('SHCHAT ' + JSON.stringify(value) + '\n'); };
  const update = (sessionId, value) => send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: value } });
  const later = ms => new Promise(resolve => setTimeout(resolve, ms));
  record({ type: 'start', argv: [...argv], cwd, env: { SH_SESSIONS: env.SH_SESSIONS ?? null, SH_PERSONAS: env.SH_PERSONAS ?? null, SH_STORAGES: env.SH_STORAGES ?? null,
    SH_ATTACHMENTS: env.SH_ATTACHMENTS ?? null, SH_FRAME: env.SH_FRAME ?? null, deepseekKey: 'DEEPSEEK_API_KEY' in env || 'SOFT_HEARTS_DEEPSEEK_API_KEY' in env, permissionMode: 'DSH_PERMISSION_MODE' in env } });
  // The plugin loads at startup (from the patch's insert line next to the patch file).
  let patchOk = false;
  try { const patch = readFileSync(path.join(cwd, argv[argv.indexOf('--patch') + 1] ?? ''), 'utf8'); patchOk = /soft-hearts-chat\.mjs/.test(patch); } catch { patchOk = false; }
  let cwdEmpty = null;
  try { cwdEmpty = readdirSync(cwd).every(name => FAKE_DSH_OWN_FILES.includes(name)); } catch { cwdEmpty = null; }
  log({ event: 'process', cwdEmpty });
  // The tree check before a start (`--dump-config`): print the composed tree and end, like Harness (no session, no plugin loaded).
  if (argv.includes(FAKE_DSH_DUMP)) {
    const dumpOk = patchOk && argv.length === FAKE_DSH_ARGS.length + 1 && FAKE_DSH_ARGS.every((word, at) => argv[at] === word) && argv.at(-1) === FAKE_DSH_DUMP;
    log({ event: 'start', argvOk: dumpOk });
    log({ event: 'dump' });
    record({ type: 'dump', argvOk: dumpOk });
    const tree = env.FAKE_DSH_TREE || 'safe';
    setImmediate(() => {
      if (tree === 'old') { stderr.write("error: unknown option '--dump-config'\n"); exit(1); return; }
      stdout.write(tree === 'broken' ? 'not: [a tree\n' : fakeComposedTree(cwd, tree === 'mcp'), () => exit(0));
    });
    return { records, release: () => {}, sessions };
  }
  const argvOk = patchOk && argv.length === FAKE_DSH_ARGS.length && FAKE_DSH_ARGS.every((word, at) => argv[at] === word);
  log({ event: 'start', argvOk });
  if (plugin !== 'none' && patchOk) say({ type: 'loaded', v: 1 });

  const options = () => {
    const values = [];
    if (routes !== 'none') values.push({ group: 'deepseek-official', name: 'DeepSeek', options: [{ value: '["deepseek-official","deepseek-v4-flash"]', name: 'deepseek-v4-flash' }] });
    if (routes === 'account' && accountListed) values.push({ group: 'deepseek-account', name: 'DeepSeek Account', options: [{ value: '["deepseek-account","deepseek-flash"]', name: 'Flash' }, { value: '["deepseek-account","deepseek-v4-pro"]', name: 'Pro' }] });
    return [{ id: 'model', name: 'Model', type: 'select', currentValue: values[0]?.options[0]?.value ?? '', options: values },
      { id: 'reasoning_effort', name: 'Thinking', type: 'select', currentValue: 'high', options: [{ value: 'off', name: 'Off' }, { value: 'high', name: 'High' }] }];
  };
  // Whatever the session holds of the window: its archive and its cache (what the app must remove when the conversation ends).
  const keep = (sessionId, text) => {
    if (env.SH_SESSIONS) { try { const folder = path.join(env.SH_SESSIONS, '--C---', sessionId); mkdirSync(folder, { recursive: true }); appendFileSync(path.join(folder, 'session.v4.jsonl'), JSON.stringify({ text }) + '\n'); } catch { /* best effort */ } }
    if (env.SH_STORAGES) { try { const folder = path.join(env.SH_STORAGES, 'session_projcache', 'sessions'); mkdirSync(folder, { recursive: true }); writeFileSync(path.join(folder, `${sessionId}.json`), JSON.stringify({ window: text })); } catch { /* best effort */ } }
  };

  async function prompt(id, params) {
    const session = sessions.get(params.sessionId);
    if (!session) { send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'unknown session' } }); return; }
    session.cancelled = false;
    const blocks = Array.isArray(params.prompt) ? params.prompt : [];
    const text = blocks.filter(block => block?.type === 'text').map(block => String(block.text)).join('');
    const scene = sceneOf(blocks);
    record({ type: 'prompt', sessionId: params.sessionId, scene, model: session.model, prompt: params.prompt });
    keep(params.sessionId, text);
    // The plugin reads her persona at the session's first assembly and says whether it found it.
    let persona = null;
    try { persona = readFileSync(path.join(env.SH_PERSONAS ?? '', `${params.sessionId}.txt`), 'utf8'); } catch { persona = null; }
    session.persona = persona;
    if (plugin === 'ok') say({ type: 'persona', session: params.sessionId, ok: persona !== null });
    if (plugin === 'persona-missing') say({ type: 'persona', session: params.sessionId, ok: false });
    const live = plugin !== 'none';
    let finished = false;
    const turn = {
      seq: ++seq, id, sessionId: params.sessionId, session, blocks, text, scene, persona, live, argvOk, cwdEmpty, env,
      piece: value => { if (live) say({ type: 'text-delta', session: params.sessionId, text: value }); },
      whole: value => update(params.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: value } }),
      thought: value => update(params.sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: value } }),
      update: value => update(params.sessionId, value),
      say,
      send,
      later,
      // Harness's usage: a usage_update before the answer, none in it.
      done: (stopReason = 'end_turn') => { if (finished) { send({ jsonrpc: '2.0', id, result: { stopReason } }); return; } finished = true;
        if (stopReason === 'end_turn') update(params.sessionId, { sessionUpdate: 'usage_update', used: 640, size: 1048576 });
        send({ jsonrpc: '2.0', id, result: { stopReason } }); },
      fail: (message, code = -32603) => { finished = true; send({ jsonrpc: '2.0', id, error: { code, message } }); },
      waitCancel: () => new Promise(resolve => { session.onCancel = resolve; }),
      crash: () => { gone = true; exit(1); },
      gate,
      log,
    };
    // The official route without an API key saved in Harness: Harness refuses the turn (FAKE_DSH_OFFICIAL_KEY=0).
    if (String(session.model ?? '').includes('deepseek-official') && env.FAKE_DSH_OFFICIAL_KEY === '0') { turn.fail(OFFICIAL_NO_KEY); return; }
    session.turn = turn;
    try { await respond(turn); } finally { if (session.turn === turn) session.turn = null; }
  }

  async function handle(message) {
    const { id, method, params = {} } = message;
    if (method === undefined) { record({ type: 'answer', id, result: message.result ?? null }); return; }
    record({ type: 'request', method, params: method === 'session/prompt' ? { sessionId: params.sessionId } : params });
    switch (method) {
      case 'initialize': send({ jsonrpc: '2.0', id, result: { protocolVersion: 1, agentInfo: { name: 'deepseek-harness-acp', version: '0.0.1' },
        agentCapabilities: { promptCapabilities: { image: images, audio: false, embeddedContext: false }, sessionCapabilities: { close: {}, list: {}, resume: {} } }, authMethods: [] } }); return;
      case 'session/new': {
        const sessionId = `fake-${++nextSession}`;
        sessions.set(sessionId, { model: null, cancelled: false, onCancel: null, turn: null });
        send({ jsonrpc: '2.0', id, result: { sessionId, configOptions: options() } });
        // The account's models are fetched now; every later answer lists them (when signed in).
        accountListed = true;
        return;
      }
      case 'session/set_config_option': {
        const session = sessions.get(params.sessionId);
        if (session && params.configId === 'model') { session.model = params.value; log({ event: 'session', sessionId: params.sessionId, model: String(params.value) }); }
        send({ jsonrpc: '2.0', id, result: { configOptions: options() } }); return;
      }
      case 'session/prompt': void prompt(id, params); return;
      case 'session/cancel': {
        const session = sessions.get(params.sessionId);
        if (session) { if (session.turn) log({ event: 'interrupt', seq: session.turn.seq, sessionId: params.sessionId }); session.cancelled = true; session.onCancel?.(); session.onCancel = null; }
        return;
      }
      case 'session/close': {
        sessions.delete(params.sessionId); send({ jsonrpc: '2.0', id, result: {} });
        if (env.FAKE_DSH_CACHE_AFTER_CLOSE === '1') setTimeout(() => keep(params.sessionId, 'written after the close'), 30);
        return;
      }
      default: log({ event: 'unexpected', type: String(method).slice(0, 40) }); if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'unknown method' } });
    }
  }

  let buffer = '';
  stdin.setEncoding?.('utf8');
  stdin.on('data', chunk => {
    buffer += String(chunk);
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { log({ event: 'unexpected', type: 'not-json' }); continue; }
      void handle(message);
    }
  });
  stdin.on('end', () => { log({ event: 'stdin-end' }); gone = true; exit(0); });
  return { records, release: () => { gate.current?.resolve(); gate.current = null; }, sessions };
}

function sceneOf(blocks) {
  const texts = blocks.filter(block => block?.type === 'text').map(block => String(block.text));
  const last = texts.at(-1) ?? '';
  const at = last.lastIndexOf(SCENE);
  return at < 0 ? 'reply' : last.slice(at + SCENE.length).trim().split(/\s/u)[0];
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

/** The in-process scenes (the contract tests' convention, `场景:<scene>`). */
async function sceneTurn(turn) {
  const { piece, whole, done, later } = turn;
  switch (turn.scene) {
    case 'crash': turn.crash(); return;
    case 'crash-in-first': if (turn.env.FAKE_DSH_PROCESS === '1') { turn.crash(); return; } for (const text of FAKE_DSH_REPLY) piece(text); whole(FAKE_DSH_REPLY.join('')); done(); return;
    case 'reply': default: { for (const text of FAKE_DSH_REPLY) { piece(text); await later(5); } whole(FAKE_DSH_REPLY.join('')); done(); return; }
    case 'slow': { turn.thought('想一想'); await (turn.gate.current ??= deferred()).promise; piece('慢慢'); whole('慢慢'); done(); return; }
    case 'silent': { await turn.waitCancel(); done('cancelled'); return; }
    case 'held': { piece('先说'); if (!turn.live) whole('先说'); await turn.waitCancel(); done('cancelled'); return; }
    case 'fails-midway': { piece('说到一半'); await later(10); turn.fail('Insufficient Balance (402)'); return; }
    case 'wants-tool': {
      piece('先说'); await later(30);
      turn.update({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'bash', kind: 'execute', status: 'in_progress' });
      await later(30); if (!turn.session.cancelled) { piece('后面'); whole('先说后面'); done(); } else done('cancelled'); return;
    }
    case 'asks-permission': {
      piece('先说'); await later(30);
      turn.send({ jsonrpc: '2.0', id: `perm-${turn.id}`, method: 'session/request_permission', params: { sessionId: turn.sessionId, toolCall: { toolCallId: 't2', title: 'write_file' }, options: [] } });
      await turn.waitCancel(); done('cancelled'); return;
    }
    case 'tools-at-start': { turn.say({ type: 'tools', session: turn.sessionId, names: ['bash'] }); await later(20); piece('不该出'); whole('不该出'); done(); return; }
    case 'ends-twice': { piece('一次'); whole('一次'); done(); done(); return; }
    case 'late-after-stop': { piece('先说'); await turn.waitCancel(); piece('再说'); whole('先说再说'); done(); return; }
    case 'empty': { done(); return; }
    case 'whole-only': { whole('整句来了'); done(); return; }
  }
}

/**
 * The smoke's answer to a turn (as a program): the app's chat turns (its `<conversation-data>`) get FAKE_DSH_REPLY, with the opening
 * marker in front when the turn asks for one, as the real model is asked to write it; `WAIT` is held until the app cancels it; anything
 * else (a small call: a reaction judge, a mood judge) is refused, so the app falls back to its own.
 */
export async function fakeSmokeTurn(turn) {
  const conversation = parseConversation(turn.text);
  turn.log({ event: 'user', seq: turn.seq, sessionId: turn.sessionId, parsed: !!conversation, opening: conversation?.opening ?? null,
    currentUser: conversation ? conversation.currentUser.slice(0, 200) : null, historyLength: conversation?.historyLength ?? null,
    imageCount: turn.blocks.filter(block => block?.type === 'image').length, promptLength: turn.text.length });
  if (!conversation) { turn.log({ event: 'refused', seq: turn.seq }); turn.fail('fake dsh: unrecognised prompt format'); return; }
  if (conversation.currentUser === FAKE_DSH_HOLD) {
    turn.log({ event: 'hold', seq: turn.seq });
    const expired = turn.later(30_000).then(() => 'expired');
    if (await Promise.race([turn.waitCancel().then(() => 'cancelled'), expired]) === 'cancelled') { turn.done('cancelled'); return; }
    turn.log({ event: 'hold-expired', seq: turn.seq }); turn.fail('fake dsh: hold expired'); return;
  }
  const marked = [...turn.text.matchAll(/<sh-open-[a-f0-9]{8}>/gu)].at(-1)?.[0] ?? (`${turn.persona ?? ''}${turn.text}`.includes('<sh-open>') ? '<sh-open>' : '');
  turn.piece(marked + FAKE_DSH_REPLY[0]);
  await turn.later(50);
  if (turn.session.cancelled) { turn.done('cancelled'); return; }
  turn.piece(FAKE_DSH_REPLY[1]);
  turn.whole(marked + FAKE_DSH_REPLY.join(''));
  turn.done();
  turn.log({ event: 'reply', seq: turn.seq });
}

/** The first argument the smoke's interposer gives the stand-in (then the log file, then the app's own arguments). */
export const FAKE_DSH_MARKER = '--fake-dsh';

/** Runs one fake Harness as a program: `node <script> <marker> <log file> <the app's arguments>`; `respond` answers the turns. */
export function runFakeHarnessProgram({ marker, respond, argv = process.argv.slice(2) }) {
  if (argv[0] !== marker || !argv[1]) { process.stderr.write(`usage: ${marker} <log file> --profile acp --patch chat-only.yml\n`); process.exit(2); }
  const logFile = argv[1];
  const log = entry => { try { appendFileSync(logFile, JSON.stringify({ ...entry, pid: process.pid, at: Date.now() }) + '\n'); } catch { /* best effort */ } };
  // Never outlive the smoke, even if the app keeps its pipes open.
  setTimeout(() => process.exit(3), 10 * 60_000).unref();
  return startFakeHarness({ stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env: { ...process.env }, argv: argv.slice(2), cwd: process.cwd(),
    exit: code => process.exit(code ?? 0), respond: respond(logFile), log });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runFakeHarnessProgram({ marker: FAKE_DSH_MARKER, respond: () => fakeSmokeTurn });

/**
 * What every stand-in process received and did, read back from its log files (`spawn-<n>.jsonl`), in fake-claude.mjs's log shape. A
 * process's `start.model` is the model its sessions were set to (Harness chooses the model per session, not on its command line).
 */
export function readFakeDshLogs(folder) {
  const spawns = [], turns = [];
  let files = [];
  try { files = readdirSync(folder).filter(name => /^spawn-\d{1,3}\.jsonl$/.test(name)).sort((a, b) => parseInt(a.slice(6), 10) - parseInt(b.slice(6), 10)); } catch { files = []; }
  for (const name of files) {
    const index = parseInt(name.slice(6), 10), entries = [];
    try {
      const text = readFileSync(path.join(folder, name), 'utf8');
      const complete = text.endsWith('\n') ? text : text.slice(0, text.lastIndexOf('\n') + 1);
      for (const line of complete.split('\n')) if (line.trim()) { try { entries.push(JSON.parse(line)); } catch { /* torn line */ } }
    } catch { /* gone */ }
    const pid = entries[0]?.pid ?? null;
    const models = new Map();
    for (const entry of entries) if (entry.event === 'session') { try { const pair = JSON.parse(entry.model); models.set(entry.sessionId, Array.isArray(pair) ? String(pair[1]) : entry.model); } catch { models.set(entry.sessionId, entry.model); } }
    const chosen = [...new Set(models.values())];
    const start = entries.find(entry => entry.event === 'start');
    spawns.push({ index, pid, cwdEmpty: entries.find(entry => entry.event === 'process')?.cwdEmpty ?? null,
      start: start ? { argvOk: start.argvOk === true, model: chosen.length === 1 ? chosen[0] : chosen.length ? chosen.join(',') : null, reactionJudge: false, helper: entries.some(entry => entry.event === 'dump') } : null,
      stdinEnded: entries.some(entry => entry.event === 'stdin-end'), unexpected: entries.filter(entry => entry.event === 'unexpected').length });
    for (const entry of entries.filter(other => other.event === 'user')) turns.push({ ...entry, key: `${index}:${entry.seq}`, spawn: index, pid,
      replies: entries.filter(other => other.event === 'reply' && other.seq === entry.seq).length,
      interrupted: entries.some(other => other.event === 'interrupt' && other.seq === entry.seq),
      refused: entries.some(other => other.event === 'refused' && other.seq === entry.seq) });
  }
  return { spawns, turns };
}

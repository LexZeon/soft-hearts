// soft hearts gem: the pretrial's stand-in for the user's Antigravity CLI (agy). Maintainer QA only: it is not in the packaged app and
// nothing under electron/ imports it. The pretrial's relay mode (scripts/pretrial/launcher.mjs, ./smoke-stand-in.mjs `pretrial`) runs it
// from the build under test, through the interposer, in place of the program the Antigravity block would start:
//   node pretrial-agy.mjs --soft-hearts-pretrial-agy <log folder>/spawn-<n>.jsonl <the block's exact agy argv...>
// To the app it speaks agy's stream-json the way ./fake-agy.mjs does (init once at start, step_update with text_delta, one result per
// turn, many turns per process). Each turn's words come from the pretrial's runner over the pipe named in <log folder>/relay.json, in
// scripts/lib/fake-claude-relay.mjs's runner protocol: to the runner hello (once), turn { seq, text, images }, cancel { seq, reason };
// from it delta { seq, text }, done { seq }, fail { seq, message }. The system prompt it reports in hello is the custom agent file's body
// (agy has no system-prompt flag: electron/brain/chat-slot/antigravity/agent-file.ts). No network, no account, no files except its log.
// Importing this module runs nothing.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { RELAY_FILE } from '../../lib/fake-claude-relay.mjs';
import { parseConversation } from '../../lib/fake-claude.mjs';
import { verifyAgyArguments } from './fake-agy.mjs';

export const PRETRIAL_AGY_MARKER = '--soft-hearts-pretrial-agy';
/** A runner delta starting with this is a raw Claude Code event (scripts/pretrial/launcher.mjs RAW_EVENT_PREFIX): agy has none, so it is dropped. */
const RAW_PREFIX = '\u0000soft-hearts-pretrial-raw:';
const CONVERSATION = '00000000-0000-4000-8000-0000000fa1e5';

/** The system prompt part of the block's agent file: what follows the `# System Prompt` heading (the closing chat-only sentence included). */
export function agentSystemPrompt(agentFile) {
  const text = String(agentFile ?? '').replace(/\r\n?/g, '\n');
  const at = text.indexOf('\n# System Prompt\n');
  return at < 0 ? '' : text.slice(at + '\n# System Prompt\n'.length).replace(/\s+$/, '');
}

/**
 * The protocol, without a process. `output()` receives stdout events for the app, `relay()` sends messages to the runner, `log()` receives
 * metadata (never prompt text), `idle()` is called when stdin has ended and nothing is left (the process may then exit).
 */
export function createRelayFakeAgy({ args, agentFile, output, relay, log = () => {}, idle = () => {}, spawn = 0, pid = 0, cwdEmpty = null, readSettings }) {
  const verdict = verifyAgyArguments(args, readSettings);
  const systemPrompt = verdict.ok ? agentSystemPrompt(agentFile) : '';
  const queue = [];
  let seq = 0, step = 0, turns = 0, current = null, stdinEnded = false, runnerGone = false;
  const stepUpdate = extra => output({ event: 'step_update', step_update: { conversation_id: CONVERSATION, step_index: step++, ...extra } });
  // num_turns and usage are totals over the process (the block reads a result whose num_turns is not new as an old one).
  const result = (status, response, extra = {}) => { turns++; output({ event: 'result', result: { conversation_id: CONVERSATION, status, response, duration_seconds: 0.05, num_turns: turns,
    usage: { input_tokens: 100 * turns, output_tokens: 10 * turns, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 110 * turns }, ...extra } }); };
  const end = () => { current = null; const next = queue.shift(); if (next) start(next); else if (stdinEnded) idle(); };
  const failCurrent = message => { result('ERROR', '', { error: message }); end(); };
  relay({ type: 'hello', spawn, pid, argvOk: verdict.ok, reason: verdict.ok ? null : verdict.reason, model: verdict.ok ? verdict.model : null, systemPrompt, cwdEmpty });
  log({ event: 'start', argvOk: verdict.ok, ...(verdict.ok ? { model: verdict.model, systemPromptLength: systemPrompt.length } : { reason: verdict.reason }) });
  // agy reports init once, when it starts: the tools it has (it always names them), the custom agent, a permission mode that asks.
  output({ event: 'init', conversation_id: CONVERSATION, init: { model: verdict.model || 'unknown', cwd: '.', tools: ['run_command', 'view_file', 'call_mcp_tool'], ...(verdict.ok ? { agent: 'companion' } : {}), permission_mode: 'request-review' } });
  function start(message) {
    const turn = ++seq;
    const text = typeof message.message?.content === 'string' ? message.message.content : '';
    const parsed = parseConversation(text);
    log({ event: 'user', seq: turn, parsed: !!parsed, opening: parsed?.opening ?? null, historyLength: parsed?.historyLength ?? null, imageCount: 0, promptLength: text.length });
    stepUpdate({ state: 'DONE', step_type: 'user_input' });
    current = { seq: turn, text: '' };
    if (!verdict.ok) { log({ event: 'refused', seq: turn }); failCurrent(`fake agy: unknown option (${verdict.reason})`); return; }
    if (runnerGone) { failCurrent('fake agy relay: the pretrial runner is gone'); return; }
    relay({ type: 'turn', seq: turn, text, images: [] }); // agy's stream input is text only: the block never sends pictures
  }
  return {
    /** One stdin line from the app. */
    line(raw) {
      if (!raw.trim()) return;
      let message;
      try { message = JSON.parse(raw); } catch { log({ event: 'unexpected', type: 'not-json' }); return; }
      if (message?.event !== 'user') { log({ event: 'unexpected', type: String(message?.event ?? message?.type).slice(0, 40) }); return; }
      if (current) queue.push(message); else start(message);
    },
    /** One message from the runner; anything for a turn that is no longer current is dropped. */
    fromRunner(message) {
      if (!current || message?.seq !== current.seq) return;
      if (message.type === 'delta' && typeof message.text === 'string' && message.text) {
        if (message.text.startsWith(RAW_PREFIX)) { log({ event: 'raw-dropped', seq: current.seq }); return; }
        current.text += message.text;
        stepUpdate({ state: 'ACTIVE', step_type: 'agent_response', text_delta: message.text });
      } else if (message.type === 'done') {
        const text = current.text;
        result('SUCCESS', text);
        log({ event: 'reply', seq: current.seq, length: text.length });
        end();
      } else if (message.type === 'fail') {
        log({ event: 'fail', seq: current.seq });
        failCurrent(typeof message.message === 'string' && message.message ? message.message.slice(0, 2000) : 'fake agy relay: synthetic failure');
      }
    },
    /** stdin ended: agy is being shut down, so an open turn is cancelled at the runner and queued messages are dropped. */
    close() {
      stdinEnded = true;
      queue.length = 0;
      if (current) { relay({ type: 'cancel', seq: current.seq, reason: 'closed' }); log({ event: 'hold-closed', seq: current.seq }); current = null; }
      idle();
    },
    /** The runner's pipe closed: the current turn fails and later ones are refused. */
    runnerClosed() {
      runnerGone = true;
      if (current) failCurrent('fake agy relay: the pretrial runner is gone');
    },
    get busy() { return !!current; },
  };
}

function main() {
  const [logFile, ...args] = process.argv.slice(3);
  // agy's own history commands (the block deletes the conversations its processes made): this stand-in keeps none, and they are not a
  // session (nothing goes to the runner).
  if (args[0] === 'conversations') { process.stderr.write(args[1] === 'list' ? '' : `Error: conversation "${args.at(-1)}" not found\n`); process.exit(args[1] === 'list' ? 0 : 1); }
  const directory = path.dirname(logFile), name = path.basename(logFile);
  const spawn = /^spawn-(\d{1,3})\.jsonl$/.test(name) ? parseInt(name.slice(6), 10) : -1;
  const log = entry => appendFileSync(logFile, JSON.stringify({ ...entry, pid: process.pid, at: Date.now() }) + '\n');
  const agentPath = path.join(process.cwd(), '.agents', 'agents', 'companion.md');
  const agentFile = existsSync(agentPath) ? readFileSync(agentPath, 'utf8') : null;
  // cwdEmpty: the folder agy works in holds the block's agent file (it is never empty for agy); reported as whether that file is there.
  log({ event: 'process', cwdEmpty: agentFile !== null, wrapper: 'pretrial-agy' });
  const { pipe } = JSON.parse(readFileSync(path.join(directory, RELAY_FILE), 'utf8'));
  const socket = net.createConnection(pipe);
  socket.setEncoding('utf8');
  const relay = message => { if (!socket.destroyed) socket.write(JSON.stringify(message) + '\n'); };
  const fake = createRelayFakeAgy({ args, agentFile, output: event => process.stdout.write(JSON.stringify(event) + '\n'), relay, log, spawn, pid: process.pid,
    cwdEmpty: agentFile !== null, idle: () => { log({ event: 'idle' }); socket.end(); } });
  setTimeout(() => process.exit(3), 10 * 60_000).unref(); // never outlive the pretrial, even if the app keeps the pipe open
  let fromRunner = '';
  socket.on('data', chunk => {
    fromRunner += chunk;
    let boundary;
    while ((boundary = fromRunner.indexOf('\n')) >= 0) {
      const line = fromRunner.slice(0, boundary); fromRunner = fromRunner.slice(boundary + 1);
      try { fake.fromRunner(JSON.parse(line)); } catch { log({ event: 'unexpected', type: 'runner-not-json' }); }
    }
  });
  socket.on('error', () => {});
  socket.on('close', () => { log({ event: 'runner-closed' }); fake.runnerClosed(); });
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buffer += chunk;
    if (buffer.length > 8_000_000) process.exit(4);
    let boundary;
    while ((boundary = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 1); fake.line(line); }
  });
  process.stdin.on('end', () => { if (buffer.trim()) fake.line(buffer); buffer = ''; log({ event: 'stdin-end' }); fake.close(); setTimeout(() => process.exit(0), 100); });
}
if (process.argv[2] === PRETRIAL_AGY_MARKER && process.argv.length > 3) main();

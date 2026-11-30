// soft hearts open (I-246, joined to main's third batch 11-28): the pretrial's stand-in for `codex`. Maintainer QA only: it is not in the
// packaged app and nothing under electron/ imports it. The pretrial's relay mode (scripts/pretrial/launcher.mjs, ./smoke-stand-in.mjs
// `pretrial`) runs it from the build under test, through the interposer, in place of every `codex` the Codex block starts:
//   node pretrial-codex.mjs --soft-hearts-pretrial-codex <log folder>/spawn-<n>.jsonl <the block's exact codex arguments...>
// The catalog and the zero-tool check answer as ./fake-codex.mjs does (helpers: they never reach the runner). The app-server plays the
// same JSON-RPC as ./fake-app-server.mjs, but each turn's words come from the pretrial's runner over the pipe named in
// <log folder>/relay.json, in scripts/lib/fake-claude-relay.mjs's runner protocol: to the runner hello (once per app-server), turn
// { seq, text, images }, cancel { seq, reason }; from it delta { seq, text }, done { seq }, fail { seq, message }. Codex has no system
// prompt flag: a new thread's first turn carries the system prompt in its text (the block's codexPrompt), so hello says none.
// No network, no account, no files except its log. Importing this module runs nothing.
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { RELAY_FILE } from '../../lib/fake-claude-relay.mjs';
import { parseConversation } from '../../lib/fake-claude.mjs';
import { fakeAppServer } from './fake-app-server.mjs';
import { FAKE_CODEX_CATALOG, FAKE_CODEX_PROMPT_INPUT, verifyCodexArguments } from './fake-codex-args.mjs';
import { PRETRIAL_CODEX_MARKER } from './smoke-stand-in.mjs';

/** A runner delta starting with this is a raw Claude Code event (scripts/pretrial/launcher.mjs RAW_EVENT_PREFIX): Codex has none, so it is dropped. */
const RAW_PREFIX = '\u0000soft-hearts-pretrial-raw:';

/** A turn's picture as the runner reads it (mediaType, base64 data), from the data URL the block sends. */
function picture(item) {
  const match = /^data:(image\/[a-z]+);base64,(.*)$/s.exec(typeof item?.url === 'string' ? item.url : '');
  return match ? { mediaType: match[1], data: match[2] } : null;
}

/**
 * The app-server side, without a process. `output()` receives the app-server's lines for the app, `relay()` sends messages to the runner,
 * `log()` metadata (never what was said), `idle()` when stdin has ended (the process may exit).
 */
export function createRelayCodexServer({ args, output, relay, log = () => {}, idle = () => {}, spawn = 0, pid = 0, cwdEmpty = null }) {
  const verdict = verifyCodexArguments(args);
  const open = new Map();
  let runnerGone = false;
  const server = fakeAppServer(output, {
    answer: (turn, io) => {
      if (!verdict.ok) { log({ event: 'refused', seq: turn.seq }); io.fail(`fake codex: unexpected arguments (${verdict.reason})`); return; }
      if (runnerGone) { io.fail('fake codex relay: the pretrial runner is gone'); return; }
      open.set(turn.seq, io);
      const images = (Array.isArray(turn.input) ? turn.input : []).filter(item => item?.type === 'image').map(picture).filter(Boolean);
      relay({ type: 'turn', seq: turn.seq, text: turn.text, images });
    },
    observe: {
      started: turn => { const parsed = parseConversation(turn.text);
        log({ event: 'user', seq: turn.seq, parsed: !!parsed, opening: parsed?.opening ?? null, historyLength: parsed?.historyLength ?? null, promptLength: turn.text.length, model: turn.model }); },
      replied: turn => { open.delete(turn.seq); log({ event: 'reply', seq: turn.seq }); },
      interrupted: turn => { log({ event: 'interrupt', seq: turn.seq }); if (open.delete(turn.seq)) relay({ type: 'cancel', seq: turn.seq, reason: 'interrupt' }); },
    },
  });
  relay({ type: 'hello', spawn, pid, argvOk: verdict.ok, reason: verdict.ok ? null : verdict.reason, model: null, systemPrompt: '', cwdEmpty });
  return {
    /** One stdin line from the app. */
    line(raw) { if (raw.trim()) void server.receive(raw); },
    /** One message from the runner; anything for a turn that is no longer open is dropped. */
    fromRunner(message) {
      const io = open.get(message?.seq);
      if (!io) return;
      if (message.type === 'delta' && typeof message.text === 'string' && message.text) {
        if (message.text.startsWith(RAW_PREFIX)) { log({ event: 'raw-dropped', seq: message.seq }); return; }
        io.delta(message.text);
      } else if (message.type === 'done') io.done();
      else if (message.type === 'fail') { open.delete(message.seq); log({ event: 'fail', seq: message.seq }); io.fail(typeof message.message === 'string' && message.message ? message.message : 'fake codex relay: synthetic failure'); }
    },
    /** stdin ended (the app-server is being shut down): every open turn is cancelled at the runner. */
    close() { for (const seq of open.keys()) relay({ type: 'cancel', seq, reason: 'closed' }); open.clear(); idle(); },
    /** The runner's pipe closed: open turns fail and later ones are refused. */
    runnerClosed() { runnerGone = true; for (const [seq, io] of [...open]) { open.delete(seq); io.fail('fake codex relay: the pretrial runner is gone'); } },
    state: server.state,
  };
}

async function main() {
  const [logFile, ...args] = process.argv.slice(3);
  const log = entry => appendFileSync(logFile, JSON.stringify({ ...entry, pid: process.pid, at: Date.now() }) + '\n');
  let cwdEmpty = null;
  try { cwdEmpty = readdirSync(process.cwd()).length === 0; } catch { /* unknown */ }
  const verdict = verifyCodexArguments(args);
  log({ event: 'process', cwdEmpty, wrapper: 'pretrial-codex' });
  log({ event: 'start', command: verdict.command, argvOk: verdict.ok, model: verdict.model, helper: verdict.command === 'catalog' || verdict.command === 'probe', ...(verdict.ok ? {} : { reason: verdict.reason }) });
  setTimeout(() => process.exit(3), 10 * 60_000).unref(); // never outlive the pretrial
  if (verdict.command === 'catalog') { process.stdout.write(FAKE_CODEX_CATALOG); process.exit(verdict.ok ? 0 : 2); }
  if (verdict.command === 'probe') { process.stdout.write(FAKE_CODEX_PROMPT_INPUT); process.exit(verdict.ok ? 0 : 2); }
  if (verdict.command !== 'app-server') { process.stderr.write('error: unexpected argument\n'); process.exit(2); }
  const directory = path.dirname(logFile), name = path.basename(logFile);
  const spawn = /^spawn-(\d{1,3})\.jsonl$/.test(name) ? parseInt(name.slice(6), 10) : -1;
  const { pipe } = JSON.parse(readFileSync(path.join(directory, RELAY_FILE), 'utf8'));
  const socket = net.createConnection(pipe);
  socket.setEncoding('utf8');
  const fake = createRelayCodexServer({ args, output: value => process.stdout.write(`${JSON.stringify(value)}\n`), relay: message => { if (!socket.destroyed) socket.write(JSON.stringify(message) + '\n'); },
    log, spawn, pid: process.pid, cwdEmpty, idle: () => { log({ event: 'idle' }); socket.end(); setTimeout(() => process.exit(0), 100); } });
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
  process.stdin.on('end', () => { log({ event: 'stdin-end' }); fake.close(); });
  setInterval(() => {}, 1000);
}
if (process.argv[2] === PRETRIAL_CODEX_MARKER && process.argv.length > 3) await main();

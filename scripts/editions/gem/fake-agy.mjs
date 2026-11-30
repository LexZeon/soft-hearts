// soft hearts gem: the packaging smoke's stand-in for the user's Antigravity CLI (agy). Maintainer QA only: it is not in the packaged app
// and nothing under electron/ imports it. The smoke's interposer (scripts/lib/smoke-isolation.mjs installClaudeInterposer, through the
// app's launch hook) starts it in place of the program the Antigravity block would start:
//   node fake-agy.mjs --soft-hearts-fake-agy <log.jsonl> <the block's exact agy argv...>
// in the block's own session folder (it holds only the custom agent file). It speaks agy's stream-json the way the block reads it (init
// once at start, step_update with text_delta, one result per turn, many turns per process), and writes the fake Claude Code's log shape
// (scripts/lib/fake-claude.mjs readFakeClaudeLogs), so the smoke reads both the same way. No network, no account, no files except its log.
// Importing this module runs nothing.
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { FAKE_CLAUDE_HOLD, FAKE_CLAUDE_REPLY, REACTION_JUDGE_OPENING, parseConversation } from '../../lib/fake-claude.mjs';

export const FAKE_AGY_MARKER = '--soft-hearts-fake-agy';
/** What the block always starts agy with (electron/brain/chat-slot/antigravity/process.ts agyArguments), before --model and --settings. */
const FIXED = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands', '--agent', 'companion'];
/** The deny rules the block's settings file must hold (tool-rules.ts AGY_DENY_RULES). tests/gem-smoke-stand-in.test.ts keeps them equal. */
export const FAKE_AGY_DENY = Object.freeze(['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)']);
/** The session folder holds the custom agent file and nothing else. */
const AGENT_LISTING = ['.agents/', '.agents/agents/', '.agents/agents/companion.md'];

/** Accepts exactly the block's argv: the fixed flags, a model, a settings file holding every deny rule, optionally an effort. */
export function verifyAgyArguments(args, readSettings = file => readFileSync(file, 'utf8')) {
  if (!Array.isArray(args) || !args.every(value => typeof value === 'string')) return { ok: false, reason: 'argv is not a string list' };
  for (let index = 0; index < FIXED.length; index++) if (args[index] !== FIXED[index]) return { ok: false, reason: `argv[${index}] is not ${FIXED[index]}` };
  let rest = args.slice(FIXED.length);
  if (rest[0] !== '--model' || !rest[1] || rest[2] !== '--settings' || !rest[3]) return { ok: false, reason: 'model or settings missing' };
  // The log file the block gives agy for the ids it creates (history.ts; not in the packaged smoke, where nothing is deleted).
  if (rest[4] === '--log-file') { if (!rest[5]) return { ok: false, reason: 'log file missing' }; rest = [...rest.slice(0, 4), ...rest.slice(6)]; }
  if (!(rest.length === 4 || (rest.length === 6 && rest[4] === '--effort' && ['low', 'medium', 'high'].includes(rest[5])))) return { ok: false, reason: 'unexpected extra arguments' };
  let deny = [];
  try { deny = JSON.parse(readSettings(rest[3]))?.permissions?.deny ?? []; } catch { return { ok: false, reason: 'settings file unreadable' }; }
  if (!FAKE_AGY_DENY.every(rule => deny.includes(rule))) return { ok: false, reason: 'a deny rule is missing' };
  return { ok: true, model: rest[1] };
}

function listing(folder) {
  const walk = dir => readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name), rel = path.relative(folder, full).split(path.sep).join('/');
    return statSync(full).isDirectory() ? [rel + '/', ...walk(full)] : [rel];
  });
  return walk(folder).sort();
}

/** The protocol, without a process (the smoke's own tests drive it): `line()` takes one stdin line. */
export function createFakeAgy({ args, agentFile, output, log, timers = { set: (fn, ms) => setTimeout(fn, ms), clear: handle => clearTimeout(handle) }, gapMs = 50, readSettings }) {
  const verdict = verifyAgyArguments(args, readSettings);
  const body = String(agentFile ?? '').replace(/\n/g, '');
  const reactionJudge = verdict.ok && body.includes(REACTION_JUDGE_OPENING);
  const systemOpening = body.includes('<sh-open>');
  const conversation = '00000000-0000-4000-8000-00000000f00d';
  let seq = 0, step = 0, turns = 0, current = null;
  const queue = [];
  const send = event => output(event);
  const stepUpdate = extra => send({ event: 'step_update', step_update: { conversation_id: conversation, step_index: step++, ...extra } });
  const result = (status, response, extra = {}) => { turns++; send({ event: 'result', result: { conversation_id: conversation, status, response, duration_seconds: 0.05, num_turns: turns,
    usage: { input_tokens: 100 * turns, output_tokens: 10 * turns, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 110 * turns }, ...extra } }); };
  const end = () => { current = null; const next = queue.shift(); if (next) start(next); };
  log({ event: 'start', argvOk: verdict.ok, ...(verdict.ok ? { model: verdict.model, systemPromptLength: body.length, reactionJudge } : { reason: verdict.reason }) });
  // agy reports init once, when it starts: the tools it has (it always names them), the custom agent, a permission mode that asks.
  send({ event: 'init', conversation_id: conversation, init: { model: verdict.model || 'unknown', cwd: '.', tools: ['run_command', 'view_file', 'call_mcp_tool'], ...(verdict.ok ? { agent: 'companion' } : {}), permission_mode: 'request-review' } });
  function start(message) {
    const turn = ++seq;
    const text = typeof message.message?.content === 'string' ? message.message.content : '';
    const parsed = parseConversation(text);
    log({ event: 'user', seq: turn, parsed: !!parsed, opening: parsed?.opening ?? null, currentUser: parsed ? parsed.currentUser.slice(0, 200) : null,
      historyLength: parsed?.historyLength ?? null, imageCount: 0, promptLength: text.length });
    stepUpdate({ state: 'DONE', step_type: 'user_input' });
    if (!verdict.ok || !parsed) {
      result('ERROR', '', { error: verdict.ok ? 'fake agy: unrecognised prompt format' : `fake agy: unknown option (${verdict.reason})` });
      log({ event: 'refused', seq: turn });
      end();
      return;
    }
    current = { seq: turn, timer: null };
    if (parsed.currentUser === FAKE_CLAUDE_HOLD) { log({ event: 'hold', seq: turn }); return; } // held until agy is ended or its input closes
    const opening = [...text.matchAll(/<sh-open-[a-f0-9]{8}>/gu)].at(-1)?.[0] ?? (systemOpening ? '<sh-open>' : '');
    stepUpdate({ state: 'ACTIVE', step_type: 'agent_response', text_delta: opening + FAKE_CLAUDE_REPLY[0] });
    current.timer = timers.set(() => {
      const reply = FAKE_CLAUDE_REPLY.join('');
      stepUpdate({ state: 'ACTIVE', step_type: 'agent_response', text_delta: FAKE_CLAUDE_REPLY[1] + '\n' });
      result('SUCCESS', opening + reply + '\n');
      log({ event: 'reply', seq: turn, text: reply });
      end();
    }, gapMs);
  }
  return {
    line(raw) {
      if (!raw.trim()) return;
      let message;
      try { message = JSON.parse(raw); } catch { log({ event: 'unexpected', type: 'not-json' }); return; }
      if (message?.event !== 'user') { log({ event: 'unexpected', type: String(message?.event ?? message?.type).slice(0, 40) }); return; }
      if (current) queue.push(message); else start(message);
    },
    /** stdin ended: a held turn and queued messages are dropped. */
    close() { queue.length = 0; if (current) { timers.clear(current.timer); log({ event: 'hold-closed', seq: current.seq }); current = null; } },
  };
}

function main() {
  const [logFile, ...args] = process.argv.slice(3);
  // agy's own history commands (the block deletes the conversations its processes made): this stand-in keeps none, and they are not a
  // session (nothing goes to the smoke's log).
  if (args[0] === 'conversations') { process.stderr.write(args[1] === 'list' ? '' : `Error: conversation "${args.at(-1)}" not found\n`); process.exit(args[1] === 'list' ? 0 : 1); }
  const log = entry => appendFileSync(logFile, JSON.stringify({ ...entry, pid: process.pid, at: Date.now() }) + '\n');
  let cwdEmpty = null, agentFile = null;
  try { cwdEmpty = JSON.stringify(listing(process.cwd())) === JSON.stringify(AGENT_LISTING); } catch { /* Reported as unknown. */ }
  const agentPath = path.join(process.cwd(), '.agents', 'agents', 'companion.md');
  if (existsSync(agentPath)) agentFile = readFileSync(agentPath, 'utf8');
  // cwdEmpty: the folder holds only the block's own agent file (agy's session folder is never empty).
  log({ event: 'process', cwdEmpty });
  const fake = createFakeAgy({ args, agentFile, log, output: event => process.stdout.write(JSON.stringify(event) + '\n') });
  setTimeout(() => process.exit(3), 10 * 60_000).unref(); // never outlive the smoke
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buffer += chunk;
    if (buffer.length > 8_000_000) process.exit(4);
    let boundary;
    while ((boundary = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 1); fake.line(line); }
  });
  process.stdin.on('end', () => { log({ event: 'stdin-end' }); fake.close(); setTimeout(() => process.exit(0), 100); });
}
if (process.argv[2] === FAKE_AGY_MARKER && process.argv.length > 3) main();

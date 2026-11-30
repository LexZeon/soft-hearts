// soft hearts open (I-246 step 7): a real stand-in process for `codex`. No network, no login, no real Codex. Two ways to run it:
//   node fake-codex.mjs <codex arguments>                          the tests (tests/open-codex-block.test.ts, through the brain's real
//                                                                  launcher) and the first-character measure (./measure-first-char.ts);
//   node fake-codex.mjs --soft-hearts-fake-codex <log> <codex arguments>   the packaged smoke's interposer (./smoke-stand-in.mjs): every
//                                                                  message in and out is logged to <log>, in fake-claude.mjs's log shape:
//                                                                  each start ({ command, argvOk, model, helper: the catalog and the zero-tool
//                                                                  check }, ./fake-codex-args.mjs), each turn ({ seq, parsed, opening,
//                                                                  currentUser, historyLength, model }), its reply or interrupt. A turn whose
//                                                                  message is fake-claude.mjs's hold word says nothing until it is stopped.
// Commands: `debug models --bundled` (a small catalog), `debug prompt-input …` (a request with no tool), `app-server` (the stand-in in
// ./fake-app-server.mjs), and `exec --json … -` (the shape the block used before 11-28: kept so the first-character measure can be rerun
// against the old block). Environment:
//   FAKE_CODEX_BOOT_MS, _THREAD_MS, _CONNECT_MS, _TTFT_MS   the delays (see ./fake-app-server.mjs);
//   FAKE_CODEX_MCP                                           comma-separated MCP server names "the user's config" lists;
//   FAKE_CODEX_PID_FILE                                      every turn starts a grandchild that would live a minute (detached: outside
//                                                            Node's own job object, as a real codex's child would be), writes
//                                                            "<own pid> <grandchild pid>" there, says a first piece and waits;
//   FAKE_CODEX_IGNORE_INTERRUPT=1                            a turn never stops when asked;
//   FAKE_CODEX_LOG                                           one line per process start and per message in (the measure counts them).
import { spawn } from 'node:child_process';
import { appendFileSync, readdirSync, writeFileSync } from 'node:fs';
import { FAKE_CLAUDE_HOLD, parseConversation } from '../../lib/fake-claude.mjs';
import { fakeAppServer } from './fake-app-server.mjs';
import { FAKE_CODEX_CATALOG, FAKE_CODEX_PROMPT_INPUT, verifyCodexArguments } from './fake-codex-args.mjs';
import { FAKE_CODEX_MARKER, FAKE_CODEX_REPLY } from './smoke-stand-in.mjs';

const env = process.env;
const smoke = process.argv[2] === FAKE_CODEX_MARKER;
const smokeLog = smoke ? process.argv[3] : null;
const args = process.argv.slice(smoke ? 4 : 2);
const ms = name => Math.max(0, Number(env[name] ?? 0) || 0);
const sleep = wait => new Promise(resolve => setTimeout(resolve, wait));
const record = entry => { if (smokeLog) appendFileSync(smokeLog, `${JSON.stringify({ ...entry, pid: process.pid, at: Date.now() })}\n`); };
const line = value => { record({ event: 'out', method: value.method ?? null, id: value.id ?? null }); process.stdout.write(`${JSON.stringify(value)}\n`); };
const log = text => { if (env.FAKE_CODEX_LOG) appendFileSync(env.FAKE_CODEX_LOG, `${text}\n`); };
log(`start ${args.filter(arg => !arg.startsWith('features.')).slice(0, 4).join(' ')}`);
let cwdEmpty = null;
try { cwdEmpty = readdirSync(process.cwd()).length === 0; } catch { /* unknown */ }
record({ event: 'process', cwdEmpty });
const verdict = verifyCodexArguments(args);
record({ event: 'start', command: verdict.command, argv: args.length, argvOk: verdict.ok, model: verdict.model, helper: verdict.command === 'catalog' || verdict.command === 'probe', ...(verdict.ok ? {} : { reason: verdict.reason }) });
if (smoke) setTimeout(() => process.exit(3), 10 * 60_000).unref(); // never outlive the smoke

if (args.includes('models')) {
  await sleep(ms('FAKE_CODEX_BOOT_MS'));
  process.stdout.write(FAKE_CODEX_CATALOG);
  process.exit(0);
} else if (args.includes('prompt-input')) {
  await sleep(ms('FAKE_CODEX_BOOT_MS'));
  process.stdout.write(FAKE_CODEX_PROMPT_INPUT);
  process.exit(0);
} else if (args.includes('app-server')) {
  const holdTree = !!env.FAKE_CODEX_PID_FILE;
  const server = fakeAppServer(line, {
    mcp: (env.FAKE_CODEX_MCP ?? '').split(',').filter(Boolean),
    ...(holdTree ? { next: 'held' } : {}),
    ignoreInterrupt: env.FAKE_CODEX_IGNORE_INTERRUPT === '1',
    ...(smoke ? { reply: [...FAKE_CODEX_REPLY], sceneFor: text => { const parsed = parseConversation(text); return !parsed ? null : parsed.currentUser === FAKE_CLAUDE_HOLD ? 'wait' : 'fixed'; }, observe: {
      started: turn => { const parsed = parseConversation(turn.text);
        record({ event: 'user', seq: turn.seq, parsed: !!parsed, opening: parsed?.opening ?? null, currentUser: parsed ? parsed.currentUser.slice(0, 200) : null,
          historyLength: parsed?.historyLength ?? null, imageCount: (Array.isArray(turn.input) ? turn.input : []).filter(item => item?.type === 'image' || item?.type === 'localImage').length,
          promptLength: turn.text.length, model: turn.model }); },
      replied: turn => record({ event: 'reply', seq: turn.seq }),
      interrupted: turn => record({ event: 'interrupt', seq: turn.seq }),
    } } : {}),
    timing: { bootMs: ms('FAKE_CODEX_BOOT_MS'), threadMs: ms('FAKE_CODEX_THREAD_MS'), connectMs: ms('FAKE_CODEX_CONNECT_MS'), ttftMs: ms('FAKE_CODEX_TTFT_MS') },
  });
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buffer += chunk;
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const text = buffer.slice(0, at); buffer = buffer.slice(at + 1);
      let method = null;
      try { method = JSON.parse(text).method ?? null; } catch { /* not JSON */ }
      record({ event: 'in', method });
      if (holdTree && method === 'turn/start') {
        const grandchild = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', detached: true });
        grandchild.unref();
        writeFileSync(env.FAKE_CODEX_PID_FILE, `${process.pid} ${grandchild.pid}`);
      }
      log(`in ${text.slice(0, 60)}`);
      void server.receive(text);
    }
  });
  process.stdin.on('end', () => { record({ event: 'stdin-end' }); process.exit(0); });
  setInterval(() => {}, 1000);
} else if (args.includes('exec')) {
  // The shape before 11-28 (one process per turn, the whole answer at the end): read the prompt, pay the boot and the first contact, answer.
  let prompt = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { prompt += chunk; });
  process.stdin.on('end', async () => {
    await sleep(ms('FAKE_CODEX_BOOT_MS') + ms('FAKE_CODEX_THREAD_MS') + ms('FAKE_CODEX_CONNECT_MS') + ms('FAKE_CODEX_TTFT_MS'));
    const out = value => process.stdout.write(`${JSON.stringify(value)}\n`);
    out({ type: 'thread.started', thread_id: 't' });
    out({ type: 'turn.started' });
    const answer = `收到：${prompt.trim().slice(-12)}`;
    out({ type: 'item.updated', item: { id: 'item_1', type: 'agent_message', text: answer.slice(0, 4) } });
    out({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: answer } });
    out({ type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 3 } });
    process.exit(0);
  });
} else {
  record({ event: 'unexpected' });
  process.stderr.write('error: unexpected argument\n');
  process.exit(2);
}

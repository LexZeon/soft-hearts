// soft hearts open (I-246 step 7, 11-28): how long her first character takes on the Codex block, on the real stand-in program
// (./fake-codex.mjs, started through the brain's real launcher). No real Codex, no network.
//
//   node node_modules/tsx/dist/cli.mjs scripts/editions/open/measure-first-char.ts [turns=12]
//
// The stand-in's delays: boot 230 ms and a thread 60 ms are what the real codex-cli 0.167.0-alpha.3.2 took here for `app-server` up to
// the initialize answer and for thread/start, in an empty CODEX_HOME (11-28); the first contact with the model's server (300 ms) and the
// model's own time to the first token (200 ms) are assumed, the same for both shapes. Prints the first turn (cold), the median of the
// others, and how many codex processes were started.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCodexChatSlot } from '../../../electron/brain/chat-slot/codex/slot';
import { codexEnvironment } from '../../../electron/brain/chat-slot/codex/process';
import { runOneTurn } from '../../../electron/brain/chat-slot/one-turn';

const here = path.dirname(fileURLToPath(import.meta.url));
const program = path.join(here, 'fake-codex.mjs');
const turns = Math.max(2, Number(process.argv[2] ?? 12) || 12);
const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-open-measure-'));
const logFile = path.join(temp, 'launches.log');
const timing = { FAKE_CODEX_BOOT_MS: '230', FAKE_CODEX_THREAD_MS: '60', FAKE_CODEX_CONNECT_MS: '300', FAKE_CODEX_TTFT_MS: '200' };
const slot = createCodexChatSlot({ binary: async () => process.execPath, binaryArgs: [program], env: () => ({ ...codexEnvironment(), ...timing, FAKE_CODEX_LOG: logFile }), tempRoot: temp });
const warm = (slot as { warm?: () => Promise<unknown> }).warm;
if (process.argv.includes('--prewarm') && warm) { await warm(); }
const firsts: number[] = [];
try {
  for (let i = 1; i <= turns; i++) {
    const started = performance.now();
    let first = -1;
    await runOneTurn(slot, { model: '', systemPrompt: '你是测量用的角色。' }, () => ({ text: `第 ${i} 句` }), new AbortController().signal,
      () => { if (first < 0) first = performance.now() - started; });
    firsts.push(Math.round(first));
  }
} finally {
  (slot as { shutdown?: () => void }).shutdown?.();
}
const log = await readFile(logFile, 'utf8').catch(() => '');
const starts = log.split('\n').filter(entry => entry.startsWith('start '));
const rest = firsts.slice(1).sort((a, b) => a - b);
console.log(JSON.stringify({
  turns, firstTurnMs: firsts[0], otherTurnsMedianMs: rest[Math.floor(rest.length / 2)], otherTurnsMaxMs: rest[rest.length - 1], all: firsts,
  processes: { total: starts.length, turnProcesses: starts.filter(entry => / (exec|app-server)/.test(entry)).length },
}, null, 1));
await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
process.exit(0);

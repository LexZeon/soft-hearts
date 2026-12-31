// I-257: does thinking strength "low" make her start sooner in a call, and is she still herself? Measures only; the app is not changed.
// Record: docs/claude/2026-12-22-i257-effort-compare.md.
//
//   node node_modules/tsx/dist/cli.mjs scripts/dev/call-effort/run.ts --fake --out DIR     dry run: the fake Claude, no quota
//   node node_modules/tsx/dist/cli.mjs scripts/dev/call-effort/run.ts --real --out DIR     the user's Claude Code: uses their quota
//     --cap N (default 80)   hard cap on messages written to Claude Code, over every run in the same folder (ledger.jsonl)
//     --lines N (default 10) · --characters gene,one,mumi · --no-cpu-gate (dry runs)
//     --arm-b-model ID   compare chat models instead (2026-12-22, docs/claude/2026-12-22-opus-56-compare.md): arm B is the same start with
//                        --model ID; five call lines and five typed ones (lines.ts MODEL_LINES), calls and typed chat in their own arms
// Writes DIR/calls.jsonl (one row per call, raw replies included: keep the folder out of the repository), then run report.ts on it.
// Each pair: the same line to arm A and arm B of one character, one after the other; which goes first alternates. Any failed turn stops
// the run; nothing is retried here.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fakeClaudeStream } from '../../../tests/helpers/fake-claude-stream';
import { setPromptSwitches, promptSwitchDefaults } from '../../../shared/brain/prompt-switches';
import { makeArm, EFFORT_ARMS, modelArms, type Arm, type ArmId, type TurnMode } from './arm';
import { CHARACTERS, LINES, MODEL_LINES, WARM_UP_LINE, TYPED_WARM_UP_LINE } from './lines';

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => { const index = args.indexOf(name); return index >= 0 && args[index + 1] ? args[index + 1] : fallback; };
const real = args.includes('--real');
if (!real && !args.includes('--fake')) { console.error('say --fake or --real (--real uses the Claude quota)'); process.exit(2); }
const out = option('--out', '');
if (!out) { console.error('say --out DIR (raw replies go there: not inside the repository)'); process.exit(2); }
const cap = Math.min(80, Number(option('--cap', '80')));
const armModel = option('--arm-b-model', '');
const ARMS = armModel ? modelArms(armModel) : EFFORT_ARMS;
const all = armModel ? MODEL_LINES : LINES;
const lines = all.slice(0, Number(option('--lines', String(all.length))));
const MODES = (['call', 'typed'] as TurnMode[]).filter(mode => lines.some(line => (line.mode ?? 'call') === mode));
const characters = CHARACTERS.filter(item => option('--characters', 'gene,one,mumi').split(',').includes(item.id));
const gate = !args.includes('--no-cpu-gate');
const CPU_LIMIT = 50, CPU_WAIT_TOTAL_MS = 90 * 60_000;

mkdirSync(out, { recursive: true });
const ledgerFile = path.join(out, 'ledger.jsonl'), callsFile = path.join(out, 'calls.jsonl');
let used = existsSync(ledgerFile) ? readFileSync(ledgerFile, 'utf8').split('\n').filter(Boolean).length : 0;
const planned = characters.length * 2 * (lines.length + MODES.length);
if (used + planned > cap) { console.error(`planned ${planned} calls, ${used} already in the ledger, cap ${cap}: not started`); process.exit(2); }
const take = () => {
  if (used >= cap) throw new Error(`the cap of ${cap} calls is reached`);
  used++;
  appendFileSync(ledgerFile, JSON.stringify({ at: Date.now() }) + '\n');
};

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const times = () => os.cpus().reduce((sum, core) => ({ idle: sum.idle + core.times.idle, total: sum.total + Object.values(core.times).reduce((a, b) => a + b, 0) }), { idle: 0, total: 0 });
async function cpuPercent(): Promise<number> {
  const before = times();
  await wait(5000);
  const after = times();
  return Math.round(100 * (1 - (after.idle - before.idle) / Math.max(1, after.total - before.total)));
}
let waitedForCpu = 0;
/** Samples 5 s of total CPU until it is under the limit, or the whole run's waiting budget is spent. */
async function quietMachine(): Promise<{ cpu: number; waitedMs: number }> {
  if (!gate) return { cpu: -1, waitedMs: 0 };
  const from = Date.now();
  let cpu = await cpuPercent();
  while (cpu >= CPU_LIMIT && waitedForCpu + (Date.now() - from) < CPU_WAIT_TOTAL_MS) {
    console.log(`  CPU ${cpu}%: waiting`);
    await wait(10_000);
    cpu = await cpuPercent();
  }
  const waitedMs = Date.now() - from - 5000;
  waitedForCpu += waitedMs;
  return { cpu, waitedMs: Math.max(0, Math.round(waitedMs)) };
}

setPromptSwitches(promptSwitchDefaults('development', true)); // the channel the user lives with
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const fake = real ? null : await fakeClaudeStream();
const arms = new Map<string, Arm>();
let stopped: string | null = null;
const row = (value: Record<string, unknown>) => appendFileSync(callsFile, JSON.stringify({ at: new Date().toISOString(), commit, mode: real ? 'real' : 'fake', ...value }) + '\n');

async function turn(character: string, arm: ArmId, text: string, extra: Record<string, unknown>): Promise<void> {
  const record = await arms.get(character + arm)!.turn(text);
  row({ ...extra, character, arm, argumentsAdded: ARMS[arm].add, armModel: ARMS[arm].model, user: text, ...record });
  // Every call reports the model its arm asked for, or the run ends here.
  if (real && armModel) {
    const want = arm === 'B' ? armModel : null;
    const seen = [...record.initModels, ...record.replyModels, record.model ?? ''].filter(Boolean);
    if (!seen.length || seen.some(name => want ? !name.startsWith(want) : name.startsWith(armModel))) throw new Error(`${character} ${arm}: reported ${seen.join(', ') || 'no model'}`);
  }
  console.log(`  [${character} ${arm}] ${extra.kind} ${extra.line} first ${record.firstDeltaMs} heard ${record.audibleMs} end ${record.endMs} ms, ${record.chars} chars, `
    + `sentence ${record.sentenceMs} `
    + `out ${record.usage?.output ?? '-'} cacheRead ${record.usage?.cacheRead ?? '-'} think ${record.thinkingBlocks}, markers ${record.openingOk ? 'ok' : 'NO'}/${record.tailOk ? 'ok' : 'NO'} ${record.model ?? ''} ${record.process ?? ''}`);
  if (real && record.error) throw new Error(`${character} ${arm} ${extra.kind} ${extra.line}: ${record.error}`);
}

try {
  console.log(`[call-effort] ${characters.length} characters x ${lines.length} lines, ${planned} calls with warm-ups (cap ${cap}, ${used} used), ${real ? 'real' : 'fake'}, ${commit}`);
  let pair = 0;
  for (const turnMode of MODES) {
    for (const [index, character] of characters.entries()) {
      for (const arm of (index % 2 ? ['B', 'A'] : ['A', 'B']) as ArmId[]) {
        arms.set(character.id + arm, await makeArm({ id: arm, spec: ARMS[arm], mode: turnMode, character, take, log: line => console.log('  ' + line), ...(fake ? { fake: fake.script } : {}) }));
        await wait(real ? 4000 : 300); // the spare process starts
        const reading = await quietMachine();
        await turn(character.id, arm, turnMode === 'typed' ? TYPED_WARM_UP_LINE : WARM_UP_LINE, { kind: 'warm-up', turnMode, line: 0, pair: null, order: null, ...reading });
      }
    }
    for (const line of lines.filter(item => (item.mode ?? 'call') === turnMode)) {
      for (const character of characters) {
        const reading = await quietMachine();
        const order: ArmId[] = pair % 2 ? ['B', 'A'] : ['A', 'B'];
        pair++;
        for (const [position, arm] of order.entries()) await turn(character.id, arm, line.text, { kind: 'line', turnMode, line: line.id, lineKind: line.kind, pair, order: position + 1, ...reading });
      }
    }
    for (const arm of arms.values()) await arm.dispose().catch(() => {});
    arms.clear();
  }
} catch (error) {
  stopped = error instanceof Error ? error.message : String(error);
  console.log('[call-effort] stopped: ' + stopped);
  process.exitCode = 1;
} finally {
  for (const arm of arms.values()) await arm.dispose().catch(() => {});
  await fake?.cleanup();
  console.log(`[call-effort] done; ${used} calls in the ledger; waited for the CPU ${Math.round(waitedForCpu / 1000)} s${stopped ? '; stopped early' : ''}`);
  setTimeout(() => process.exit(process.exitCode ?? 0), 2000).unref();
}

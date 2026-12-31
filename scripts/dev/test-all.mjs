// I-030: the full test suite under the "我在用电脑" cap. Use this instead of calling tsx --test on everything directly:
//   node scripts/dev/test-all.mjs            (all of tests/*.test.ts and tests/*.test.mjs)
//   node scripts/dev/test-all.mjs <files...> (just these)
//   node scripts/dev/test-all.mjs --by-part  (same run; afterwards the time per owning part and the 20 slowest files)
// A full run that passed ends with the sound part of the real-machine check when her sound or the microphone changed (real-machine/sound-gate.mjs;
// --no-sound leaves it out).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { watchKernelPool } from './kernel-pool.mjs';
import { suiteTemp } from '../lib/suite-temp.mjs';
import { gateHeavy } from './presence.mjs';
import { runWatched, stallReport } from './stall-watch.mjs';

const root = path.resolve(import.meta.dirname, '..', '..');
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const args = process.argv.slice(2);
const byPart = args.includes('--by-part');
const files = args.filter((a) => a !== '--by-part' && a !== '--no-sound');
const timingFile = byPart ? path.join(os.tmpdir(), `soft-hearts-test-timing-${process.pid}.json`) : null;
const reporters = byPart
  ? ['--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${pathToFileURL(path.join(import.meta.dirname, 'test-timing-reporter.mjs')).href}`, '--test-reporter-destination=stdout']
  : [];
const release = await gateHeavy(files.length ? `tests: ${files.length} files` : 'full test suite');
// 2026-12-21: Windows' nonpaged kernel pool before and after, one line; loud when it grew (a leak of it hung the machine once).
const kernelPool = watchKernelPool('这次测试');
// 2026-11-20: every test process gets a 4 GB V8 heap cap (inherited NODE_OPTIONS) so a runaway heap fails with "heap out of memory".
// NOT enough alone: the failing deepEqual over three.js meshes grew a process to 46 GB WITH this cap (memory outside the V8 heap);
// the guard for that is tests/test-hygiene.test.ts (no mesh graph in an equality assert).
const heapCap = '--max-old-space-size=4096';
// 2026-12-27: what the tests leave in the temporary folder goes with this run (scripts/lib/suite-temp.mjs).
const temp = suiteTemp();
const env = { ...process.env, ...temp.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, heapCap].filter(Boolean).join(' '), ...(byPart ? { SH_TEST_TIMING_FILE: timingFile } : {}) };
// 2026-12-04: a run that prints nothing for 10 minutes is ended and fails, with the test files that were still running, instead of holding
// the suite for ever (tests/face-check-real-models.test.ts hung once inside the native onnxruntime while three full suites ran side by
// side; that run sat for two hours with no numbers). The whole suite takes about 7 minutes and prints all the time. Watched from outside
// (stall-watch.mjs), NOT with node's flags: --test-timeout alone leaves the hung file's process alive, and --test-force-exit made
// tests/i086-give-stage.test.ts and tests/i087-hands-stage.test.ts run out of memory (full run of 12-04: 2 files failed with it, 0 without).
const STALL_MS = 10 * 60_000;
const child = spawn(process.execPath, [tsx, '--test', ...reporters, ...(files.length ? files : ['tests/*.test.ts', 'tests/*.test.mjs'])],
  { cwd: root, stdio: ['inherit', 'pipe', 'pipe'], env: { ...env, ...(process.stdout.isTTY && !process.env.NO_COLOR ? { FORCE_COLOR: process.env.FORCE_COLOR ?? '1' } : {}) } });
const watched = runWatched(child, { stallMs: STALL_MS });

async function printByPart() {
  try {
    const timings = JSON.parse(fs.readFileSync(timingFile, 'utf8'));
    const { JSON_PATH, timingReport } = await import('./test-parts.mjs');
    const map = fs.existsSync(JSON_PATH) ? JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')) : {};
    const { owners, slowest } = timingReport(timings, map);
    const s = (ms) => `${(ms / 1000).toFixed(1)}s`;
    console.log('\n按部分的耗时（各测试文件顶层测试时间之和，不含进程启动；并行跑，加起来大于墙钟时间）：');
    for (const o of owners) console.log(`  ${o.owner.padEnd(11)}${String(o.files).padStart(4)} 个文件  ${s(o.ms).padStart(8)}`);
    console.log('\n最慢的 20 个测试文件：');
    for (const f of slowest) console.log(`  ${s(f.ms).padStart(8)}  ${f.owner.padEnd(11)}${f.file}`);
  } catch (error) {
    console.log(`\n--by-part：没读到耗时（${error instanceof Error ? error.message : error}）`);
  } finally {
    try { fs.rmSync(timingFile, { force: true }); } catch { /* ignore */ }
  }
}

const result = await watched;
release();
temp.clear();
if (result.stalled) console.error(`\n${stallReport(result)}`);
else if (byPart) await printByPart();
await kernelPool();
let code = result.code;
const gate = path.join(import.meta.dirname, 'real-machine', 'sound-gate.mjs'); // not in the public repository: there the run ends here
if (!code && !files.length && !args.includes('--no-sound') && fs.existsSync(gate)) code = await (await import(pathToFileURL(gate).href)).soundAfterSuite(root);
process.exit(code);

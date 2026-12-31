// The full suite's guard against a hung run (scripts/dev/stall-watch.mjs, used by scripts/dev/test-all.mjs): real child processes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runningTestFiles, runWatched, stallReport } from '../scripts/dev/stall-watch.mjs';

const root = path.resolve(import.meta.dirname, '..');
const node = (code) => spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'pipe'] });
const sink = () => { const chunks = []; return { write: (chunk) => { chunks.push(String(chunk)); }, text: () => chunks.join('') }; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const gone = async (pid) => { for (const end = performance.now() + 30_000; alive(pid) && performance.now() < end;) await new Promise((r) => setTimeout(r, 100)); return !alive(pid); }; // short-wait-ok: a process that must be gone, 30_000 (these never end by themselves)

test('a run that goes quiet is ended with everything it started, and counts as failed; what it printed was passed on', async () => {
  // It says it is up and prints only when told to: on a busy machine a node that takes seconds to start is not a quiet run.
  const child = spawn(process.execPath, ['-e', `
    const { spawn } = require('node:child_process');
    process.once('message', () => {
      const inner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      console.log('inner ' + inner.pid);
      console.error('a line on stderr');
    });
    setInterval(() => {}, 1000);
    process.send('up');`], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  await once(child, 'message');
  const out = sink(), err = sink(), asked = [];
  child.send('go');
  const result = await runWatched(child, { stallMs: 1500, checkMs: 100, out, err, stuck: (pid) => { asked.push(pid); return ['tests/some.test.ts']; } });
  assert.equal(result.stalled, true);
  assert.equal(result.code, 1, 'ended here: failed, whatever the system says its exit code was');
  assert.ok(result.quietMs > 1500 && result.quietMs < 10_000, `quiet for ${result.quietMs} ms`);
  assert.deepEqual(asked, [child.pid], 'asked what was running BEFORE ending it');
  assert.deepEqual(result.stuckFiles, ['tests/some.test.ts']);
  assert.match(out.text(), /^inner \d+\r?\n$/u);
  assert.match(err.text(), /a line on stderr/u);
  assert.equal(result.lastLines.length, 2);
  assert.equal(await gone(child.pid), true, 'the run itself is gone');
  const inner = Number(/inner (\d+)/u.exec(out.text())[1]);
  if (process.platform === 'win32') assert.equal(await gone(inner), true, 'and so is what it started');
  else try { process.kill(inner, 'SIGKILL'); } catch { /* elsewhere children are left (stall-watch.mjs says so): tidy up */ }
});

test('a run that keeps printing is left alone however long it takes, and its own exit code comes back', async () => {
  const slow = node(`
    let n = 0;
    const timer = setInterval(() => { console.log('tick ' + (++n)); if (n === 8) { clearInterval(timer); process.exitCode = 3; } }, 300);`);
  // Its clock moves one second with every line, so eight seconds of printing pass 1.5 s of allowed quiet however slowly the process itself starts.
  let clock = 0;
  const kept = sink(), out = { write: chunk => { kept.write(chunk); clock += 1000 * (String(chunk).match(/tick/gu)?.length ? 1 : 0); }, text: kept.text };
  const result = await runWatched(slow, { stallMs: 1500, checkMs: 50, now: () => clock, out, err: sink(), stuck: () => { throw new Error('not asked'); }, kill: () => { throw new Error('not ended'); } });
  assert.deepEqual({ stalled: result.stalled, code: result.code }, { stalled: false, code: 3 });
  assert.ok(clock > 1500, 'it printed for longer than the quiet it allows');
  assert.match(out.text(), /tick 8/u);
  assert.deepEqual(result.lastLines.slice(-1), ['tick 8']);
  const quick = await runWatched(node('process.exit(0)'), { stallMs: 60_000, out: sink(), err: sink() });
  assert.deepEqual({ stalled: quick.stalled, code: quick.code }, { stalled: false, code: 0 });
  assert.throws(() => runWatched(node('process.exit(0)'), {}), /stallMs/u);
});

test('which test files were running: the files under that process, not the runner\'s own pattern, not another run\'s', () => {
  const all = [
    { pid: 10, parent: 1, command: 'node test-all.mjs' },
    { pid: 11, parent: 10, command: 'node cli.mjs --test tests/*.test.ts tests/*.test.mjs' },
    { pid: 12, parent: 11, command: 'node --require preflight.cjs --import file:///x/loader.mjs --test tests/*.test.ts tests/*.test.mjs' },
    { pid: 13, parent: 12, command: 'node --require preflight.cjs --import file:///x/loader.mjs tests\\face-check-real-models.test.ts' },
    { pid: 14, parent: 12, command: '"C:\\node.exe" --import x "tests\\other.test.mjs"' },
    { pid: 15, parent: 12, command: 'node tests\\face-check-real-models.test.ts' },
    { pid: 20, parent: 1, command: 'node tests\\someone-elses.test.ts' },
  ];
  assert.deepEqual(runningTestFiles(10, all), ['tests\\face-check-real-models.test.ts', 'tests\\other.test.mjs']);
  // Where the ages are known the oldest is first, and says so: it is the one that holds back what the others printed.
  const aged = all.map(row => ({ ...row, age: { 13: 40, 14: 780, 15: 41 }[row.pid] ?? 800, cpu: 3 }));
  assert.deepEqual(runningTestFiles(10, aged), ['tests\\other.test.mjs（已跑 780 秒，用了 3 秒处理器）', 'tests\\face-check-real-models.test.ts（已跑 41 秒，用了 3 秒处理器）']);
  assert.deepEqual(runningTestFiles(99, all), []);
  assert.deepEqual(runningTestFiles(10, []), []);
});

test('the report names how long, which files, and the last lines; the full suite uses the guard and not the flag that broke two files', () => {
  const text = stallReport({ quietMs: 10 * 60_000 + 4000, lastLines: ['✔ one', '✔ two'], stuckFiles: ['tests\\a.test.ts'] });
  assert.match(text, /10 分钟没有任何输出/u);
  assert.match(text, /tests\\a\.test\.ts/u);
  assert.match(text, /✔ two/u);
  assert.match(stallReport({ quietMs: 2000, lastLines: [], stuckFiles: [] }), /2 秒没有任何输出[\s\S]*没看出/u);
  const source = readFileSync(path.join(root, 'scripts', 'dev', 'test-all.mjs'), 'utf8');
  assert.match(source, /runWatched\(child, \{ stallMs: STALL_MS \}\)/u);
  assert.doesNotMatch(source, /['"]--test-force-exit['"]/u, 'it made tests/i086 and tests/i087 run out of memory (2026-12-04)');
});

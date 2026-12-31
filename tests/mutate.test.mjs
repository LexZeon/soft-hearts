// The mutation runner (scripts/dev/mutate.mjs) on a throw-away fake repo: caught, survived, stale, restore after a failing test and
// after a simulated crash, CRLF files, and that the checked-in lists are well-formed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { until } from './helpers/until';
import { applyMutation, checkMutation, endGroup, endTree, listFiles, loadList, locate, main, ownedTests, recoverPending, RESTORE_TRIES, runMutation } from '../scripts/dev/mutate.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = "export const gate = (on) => {\n  if (!on) return 'closed';\n  return 'open';\n};\nexport const twin = 1;\nexport const twin2 = 1;\n";

function fakeRepo({ crlf = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutate-'));
  const put = (p, content) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), content); };
  put('src/gate.mjs', crlf ? SRC.replace(/\n/g, '\r\n') : SRC);
  put('tests/gate.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { gate } from '../src/gate.mjs';\ntest('closed when off', () => assert.equal(gate(false), 'closed'));\n");
  put('tests/loose.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { gate } from '../src/gate.mjs';\ntest('open when on', () => assert.equal(gate(true), 'open'));\n");
  put('tests/other.test.mjs', "import { test } from 'node:test';\ntest('unrelated', () => {});\n");
  put('scripts/dev/test-parts.json', JSON.stringify({ 'tests/gate.test.mjs': { owner: 'demo', parts: ['demo'] }, 'tests/loose.test.mjs': { owner: 'demo', parts: ['demo'] }, 'tests/other.test.mjs': { owner: 'none', parts: [] } }));
  return { dir, put, srcBytes: () => fs.readFileSync(path.join(dir, 'src/gate.mjs')) };
}
const mutation = (extra = {}) => ({ id: 'm1', part: 'demo', file: 'src/gate.mjs', find: "if (!on) return 'closed';", replace: "if (false) return 'closed';", what: '关着时也开', tests: ['tests/gate.test.mjs'], ...extra });
const quiet = async (f) => { const log = console.log, err = console.error; console.log = () => {}; console.error = () => {}; try { return await f(); } finally { console.log = log; console.error = err; } };

test('a mutation the test catches is CAUGHT, the file is back to the same bytes, and the pending note is gone', async () => {
  const r = fakeRepo();
  const before = r.srcBytes();
  const result = await runMutation(r.dir, mutation(), 60);
  assert.equal(result.status, 'CAUGHT');
  assert.equal(result.by, 'tests/gate.test.mjs');
  assert.ok(before.equals(r.srcBytes()));
  assert.ok(!fs.existsSync(path.join(r.dir, '.local/mutate/pending.json')));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('a mutation no test notices is SURVIVED; later tests in the list are tried in order', async () => {
  const r = fakeRepo();
  const m = mutation({ tests: ['tests/loose.test.mjs', 'tests/other.test.mjs'] });
  assert.equal((await runMutation(r.dir, m, 60)).status, 'SURVIVED');
  const both = mutation({ tests: ['tests/loose.test.mjs', 'tests/gate.test.mjs'] });
  assert.equal((await runMutation(r.dir, both, 60)).by, 'tests/gate.test.mjs');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('without tests in the entry the part is run with its owned tests from test-parts.json', async () => {
  const r = fakeRepo();
  assert.deepEqual(ownedTests(r.dir, 'demo'), ['tests/gate.test.mjs', 'tests/loose.test.mjs']);
  const { tests, ...m } = mutation();
  assert.equal((await runMutation(r.dir, m, 60)).status, 'CAUGHT');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('STALE: find missing, find ambiguous, file missing, test file missing, find equal to replace', async () => {
  const r = fakeRepo();
  const cases = [
    mutation({ find: 'no such text' }),
    mutation({ find: 'export const twin', replace: 'export const twinX' }),
    mutation({ file: 'src/none.mjs' }),
    mutation({ tests: ['tests/none.test.mjs'] }),
    mutation({ replace: "if (!on) return 'closed';" }),
  ];
  for (const m of cases) {
    const result = await runMutation(r.dir, m, 60);
    assert.equal(result.status, 'STALE', JSON.stringify(m));
    assert.ok(result.reason);
  }
  assert.ok(r.srcBytes().equals(Buffer.from(SRC)));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('a CRLF file is found with an LF find, and restored byte for byte', async () => {
  const r = fakeRepo({ crlf: true });
  const before = r.srcBytes();
  const m = mutation({ find: "  if (!on) return 'closed';\n  return 'open';", replace: "  return 'open';" });
  assert.equal(locate(before.toString('utf8'), m).count, 1);
  assert.equal((await runMutation(r.dir, m, 60)).status, 'CAUGHT');
  assert.ok(before.equals(r.srcBytes()));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('ending a test file\'s process group: the whole group led by that process, never our own group and never everyone', () => {
  const sent = [];
  const kill = (target, signal) => { sent.push([target, signal]); };
  assert.equal(endGroup(4242, kill), true);
  assert.deepEqual(sent, [[-4242, 'SIGKILL']]);
  // 0 would be this process's own group, 1 (as -1) every process of the user: never.
  for (const pid of [0, 1, -4242, 1.5, Number.NaN, undefined, null, '4242']) assert.equal(endGroup(pid, kill), false, String(pid));
  assert.equal(sent.length, 1);
  assert.equal(endGroup(4242, () => { throw new Error('ESRCH'); }), false, 'a group that is already gone');
});

test('Windows: when taskkill cannot do it, the process is ended directly, with what it started', { skip: process.platform !== 'win32' }, async (t) => {
  const child = spawn(process.execPath, ['-e', "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); console.log(c.pid); setInterval(() => {}, 1000);"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  t.after(() => { child.kill(); });
  const below = Number(await new Promise(resolve => child.stdout.once('data', data => resolve(String(data)))));
  const gone = pid => { try { process.kill(pid, 0); return false; } catch { return true; } };
  assert.ok(below > 0 && !gone(below));
  const asked = [];
  endTree(child, (...args) => { asked.push(args[0]); return { status: null, error: new Error('it did not start') }; });
  assert.deepEqual(asked, ['taskkill']);
  await until(() => gone(child.pid) && gone(below), 'both are gone');
});

test('a test that runs past the time limit is TIMEOUT, not CAUGHT, and the file is still restored', async (t) => {
  const r = fakeRepo();
  // The hung file has a name of its own (to find its processes by) and writes down its own process number: it runs below the one
  // the runner starts (the test runner starts each file in a process of its own).
  const hang = `tests/hang-${process.pid}-${Date.now().toString(36)}.test.mjs`;
  r.put(hang, "import { test } from 'node:test';\nimport fs from 'node:fs';\nfs.writeFileSync('hang.pid', String(process.pid));\ntest('hang', async () => { await new Promise(() => setInterval(() => {}, 1000)); });\n");
  const before = r.srcBytes();
  const result = await runMutation(r.dir, mutation({ tests: [hang] }), 2);
  assert.equal(result.status, 'TIMEOUT');
  assert.ok(before.equals(r.srcBytes()));
  // Nothing of the hung test is left running, not only the process the runner started (on a Mac one process used to live on with
  // every run; on a busy one also when the file's process started just as the time ran out).
  const wait = async (running) => { for (const end = performance.now() + 120_000; running() && performance.now() < end;) await new Promise(resolve => setTimeout(resolve, 50)); return running(); }; // these never end by themselves
  const pidFile = path.join(r.dir, 'hang.pid');
  if (fs.existsSync(pidFile)) {
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    assert.equal(await wait(() => { try { process.kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; } }), false, 'the hung test process is gone after its time limit');
  } else {
    t.diagnostic('the hung test had not started within the time limit (a busy machine): its own process number is not known this time');
  }
  if (process.platform !== 'win32') {
    const named = () => String(spawnSync('ps', ['-axo', 'command='], { encoding: 'utf8' }).stdout ?? '').split('\n').filter(line => line.includes(path.basename(hang)));
    assert.equal(await wait(() => named().length > 0), false, `no process of the hung test is left: ${named().join(' | ').slice(0, 300)}`);
  }
  fs.rmSync(r.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 } /* the killed hung test may still hold its folder for a moment on Windows */);
});

test('a crash between the edit and the restore is undone on the next run', async () => {
  const r = fakeRepo();
  const before = r.srcBytes();
  const applied = applyMutation(r.dir, mutation());
  assert.ok(applied.ok);
  assert.ok(!before.equals(r.srcBytes()), 'the file is mutated now (simulated crash: restore() never runs)');
  fs.mkdirSync(path.join(r.dir, 'scripts/dev/mutations'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, 'scripts/dev/mutations/demo.json'), JSON.stringify([mutation()]));
  assert.equal(await quiet(() => main(['--check'], r.dir)), 0);
  assert.ok(before.equals(r.srcBytes()), 'restored before anything else ran');
  assert.equal(recoverPending(r.dir), null);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

// 2026-11-26: a write-back that failed (file held by a sync client) used to delete the copy anyway and leave the file mutated.
const failingWrites = { ...fs, pause() { /* held for good: no need to really wait between the tries */ }, writeFileSync: (p, ...rest) => { if (String(p).endsWith('gate.mjs')) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); return fs.writeFileSync(p, ...rest); } };
const lyingWrites = { ...fs, writeFileSync: (p, ...rest) => { if (String(p).endsWith('gate.mjs')) return undefined; return fs.writeFileSync(p, ...rest); } }; // "succeeds" but nothing lands

test('restore: a failed write-back keeps the pending copy and says so; the next run restores first', async () => {
  const r = fakeRepo();
  const before = r.srcBytes();
  const applied = applyMutation(r.dir, mutation(), failingWrites);
  assert.ok(applied.ok);
  assert.throws(() => applied.restore(), /没能把 src\/gate\.mjs 恢复成原样/);
  assert.ok(fs.existsSync(path.join(r.dir, '.local/mutate/pending.json')), 'the copy is still there');
  assert.ok(!before.equals(r.srcBytes()), 'the file is still mutated (the disk refused)');
  fs.mkdirSync(path.join(r.dir, 'scripts/dev/mutations'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, 'scripts/dev/mutations/demo.json'), JSON.stringify([mutation()]));
  assert.equal(await quiet(() => main(['--check'], r.dir)), 0, 'the disk works again: restored before anything else');
  assert.ok(before.equals(r.srcBytes()));
  assert.ok(!fs.existsSync(path.join(r.dir, '.local/mutate/pending.json')));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

// 2026-12-04: twice in one evening the write-back was refused once (UNKNOWN on open) while the machine was busy, and the file stayed mutated.
test('restore: a file held for a moment is written back on a later try; held for good, it gives up after its tries; another error is not waited for', () => {
  const r = fakeRepo(), before = r.srcBytes(), pending = path.join(r.dir, '.local/mutate/pending.json');
  const held = (times, code, waits) => {
    let refused = 0;
    return { ...fs, pause: (ms) => waits.push(ms), writeFileSync: (p, ...rest) => { if (String(p).endsWith('gate.mjs') && refused < times) { refused++; throw Object.assign(new Error(`${code}: unknown error, open`), { code }); } return fs.writeFileSync(p, ...rest); } };
  };
  let waits = [];
  applyMutation(r.dir, mutation(), held(2, 'UNKNOWN', waits)).restore();
  assert.ok(before.equals(r.srcBytes()), 'written back on the third try');
  assert.deepEqual(waits, [250, 500]);
  assert.ok(!fs.existsSync(pending));

  waits = [];
  assert.throws(() => applyMutation(r.dir, mutation(), held(Infinity, 'EBUSY', waits)).restore(), /没能把 src\/gate\.mjs 恢复成原样/);
  assert.equal(waits.length, RESTORE_TRIES - 1, 'every try but the last is followed by a wait');
  assert.ok(fs.existsSync(pending), 'the copy stays');
  assert.equal(recoverPending(r.dir)?.restored, 'src/gate.mjs');

  waits = [];
  assert.throws(() => applyMutation(r.dir, mutation(), held(1, 'ENOSPC', waits)).restore(), /没能把/);
  assert.deepEqual(waits, [], 'a full disk is not a held file');
  assert.equal(recoverPending(r.dir)?.restored, 'src/gate.mjs');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('restore: a write that reports success but reads back different keeps the copy too', () => {
  const r = fakeRepo();
  const applied = applyMutation(r.dir, mutation(), lyingWrites);
  assert.throws(() => applied.restore(), /没能把 src\/gate\.mjs 恢复成原样/);
  assert.ok(fs.existsSync(path.join(r.dir, '.local/mutate/pending.json')));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('recover: when the recovery write fails the copy stays and the error is loud; a later working run restores it', () => {
  const r = fakeRepo();
  applyMutation(r.dir, mutation());
  assert.throws(() => recoverPending(r.dir, failingWrites), /没能把/);
  assert.ok(fs.existsSync(path.join(r.dir, '.local/mutate/pending.json')));
  assert.equal(recoverPending(r.dir)?.restored, 'src/gate.mjs');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('a mutation in progress in another live process is left alone: a second run refuses instead of restoring under it', async () => {
  const r = fakeRepo();
  const original = r.srcBytes();
  const applied = applyMutation(r.dir, mutation());
  const pendingPath = path.join(r.dir, '.local/mutate/pending.json');
  const pending = JSON.parse(fs.readFileSync(pendingPath, 'utf8'));
  fs.writeFileSync(pendingPath, JSON.stringify({ ...pending, pid: process.ppid })); // a live process that is not us
  fs.mkdirSync(path.join(r.dir, 'scripts/dev/mutations'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, 'scripts/dev/mutations/demo.json'), JSON.stringify([mutation()]));
  const mutated = r.srcBytes();
  assert.equal(await quiet(() => main(['--check'], r.dir)), 3);
  assert.ok(mutated.equals(r.srcBytes()), 'not touched');
  assert.equal(await quiet(() => main(['--list'], r.dir)), 0, '--list does not need the files');
  fs.writeFileSync(pendingPath, JSON.stringify({ ...pending, pid: 2 ** 22 + 12345 })); // a pid nobody has: the run died
  assert.equal(await quiet(() => main(['--check'], r.dir)), 0);
  assert.ok(original.equals(r.srcBytes()), 'restored once its owner is gone');
  assert.ok(applied.ok);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('main: exit 0 when everything is caught, 1 on SURVIVED, 1 on STALE; --check runs no tests; --list prints the entries', async () => {
  const r = fakeRepo();
  fs.mkdirSync(path.join(r.dir, 'scripts/dev/mutations'), { recursive: true });
  const write = (list) => fs.writeFileSync(path.join(r.dir, 'scripts/dev/mutations/demo.json'), JSON.stringify(list));
  write([mutation()]);
  assert.deepEqual(listFiles(r.dir), ['demo']);
  assert.equal(loadList(r.dir, 'demo').length, 1);
  assert.equal(await quiet(() => main(['--part', 'demo', '--timeout-seconds', '60'], r.dir)), 0);
  write([mutation(), mutation({ id: 'm2', tests: ['tests/loose.test.mjs'] })]);
  assert.equal(await quiet(() => main(['--part', 'demo', '--timeout-seconds', '60'], r.dir)), 1, 'm2 survives');
  assert.equal(await quiet(() => main(['--part', 'demo', '--id', 'm1', '--timeout-seconds', '60'], r.dir)), 0, 'only m1');
  write([mutation({ find: 'gone' })]);
  assert.equal(await quiet(() => main(['--check'], r.dir)), 1);
  assert.equal(await quiet(() => main(['--part', 'demo'], r.dir)), 1, 'stale');
  assert.equal(await quiet(() => main(['--list'], r.dir)), 0);
  assert.equal(checkMutation(r.dir, mutation()), null);
  assert.equal(await quiet(() => main(['--part', 'nope'], r.dir)), 2);
  assert.ok(r.srcBytes().equals(Buffer.from(SRC)), 'nothing left changed');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('knownGap: a survivor that is written down does not fail the run; once a test catches it the run fails until the field is removed', async () => {
  const r = fakeRepo();
  fs.mkdirSync(path.join(r.dir, 'scripts/dev/mutations'), { recursive: true });
  const write = (list) => fs.writeFileSync(path.join(r.dir, 'scripts/dev/mutations/demo.json'), JSON.stringify(list));
  write([mutation({ id: 'gap', tests: ['tests/loose.test.mjs'], knownGap: '没有测试看这一行' })]);
  assert.equal(await quiet(() => main(['--part', 'demo', '--timeout-seconds', '60'], r.dir)), 0, 'known gap, survived: fine');
  write([mutation({ id: 'gap', knownGap: '没有测试看这一行' })]);
  assert.equal(await quiet(() => main(['--part', 'demo', '--timeout-seconds', '60'], r.dir)), 1, 'caught now: remove knownGap');
  assert.ok(r.srcBytes().equals(Buffer.from(SRC)));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('the checked-in lists are arrays of well-formed, uniquely named mutations for their own part', () => {
  const seen = new Set();
  for (const part of listFiles(REPO)) {
    const list = loadList(REPO, part);
    for (const m of list) {
      assert.equal(m.part, part, `${part}/${m.id}: part field`);
      for (const key of ['id', 'file', 'find', 'what']) assert.ok(typeof m[key] === 'string' && m[key], `${part}/${m.id}: ${key}`);
      assert.equal(typeof m.replace, 'string', `${part}/${m.id}: replace`);
      assert.ok(!seen.has(m.id), `duplicate id ${m.id}`);
      seen.add(m.id);
    }
  }
});

// 2026-12-25: a work folder without node_modules failed every test file in 0.4 s and each mutation was reported CAUGHT. Only a test
// that ran and was green without the mutation, and fails an assertion with it, proves anything.
const HEAD = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n";
const gateTest = (body, top = '') => `${HEAD}import { gate } from '../src/gate.mjs';\n${top}${body}\n`;
const CLOSED = "test('closed when off', () => assert.equal(gate(false), 'closed'));";

test('a test that cannot run is never CAUGHT: missing dependency, no test at all, everything skipped', async () => {
  const r = fakeRepo();
  r.put('tests/nodep.test.mjs', gateTest(CLOSED, "import 'no-such-package-here';\n"));
  r.put('tests/empty.test.mjs', "import '../src/gate.mjs';\n");
  r.put('tests/skipped.test.mjs', gateTest("test('closed when off', { skip: true }, () => {});"));
  for (const [file, status] of [['tests/nodep.test.mjs', 'NOLOAD'], ['tests/empty.test.mjs', 'NOTESTS'], ['tests/skipped.test.mjs', 'NOTESTS']]) {
    const result = await runMutation(r.dir, mutation({ tests: [file] }), 60);
    assert.equal(result.status, status, `${file}: ${result.reason}`);
    assert.ok(result.reason, file);
  }
  assert.ok(r.srcBytes().equals(Buffer.from(SRC)));
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('a replacement that does not compile is NOBUILD, one that names something that is not there is BROKEN', async () => {
  const r = fakeRepo();
  assert.equal((await runMutation(r.dir, mutation({ replace: "if (!on return 'closed';" }), 60)).status, 'NOBUILD');
  assert.equal((await runMutation(r.dir, mutation({ replace: "if (nothingByThisName) return 'closed';" }), 60)).status, 'BROKEN');
  r.put('tests/dyn.test.mjs', `${HEAD}test('loads', async () => { const { gate } = await import('../src/gate.mjs'); assert.equal(gate(false), 'closed'); });\n`);
  const missing = await runMutation(r.dir, mutation({ find: 'export const gate', replace: "import 'no-such-package-here';\nexport const gate", tests: ['tests/dyn.test.mjs'] }), 60);
  assert.equal(missing.status, 'BROKEN', missing.reason);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('a failure without an assertion is not CAUGHT: the code throws, the process leaves half way, an error after the tests', async () => {
  const r = fakeRepo();
  const thrown = await runMutation(r.dir, mutation({ replace: "if (!on) throw new Error('boom');" }), 60);
  assert.equal(thrown.status, 'THREW', thrown.reason);
  const left = await runMutation(r.dir, mutation({ replace: "if (!on) process.exit(0);" }), 60);
  assert.equal(left.status, 'KILLED', left.reason);
  r.put('tests/late.test.mjs', gateTest("test('runs', () => { if (gate(false) !== 'closed') setTimeout(() => { throw new Error('late'); }, 100); });"));
  const late = await runMutation(r.dir, mutation({ tests: ['tests/late.test.mjs'] }), 60);
  assert.equal(late.status, 'NOASSERT', late.reason);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('an assertion in a hook or at load counts, and a later test file is still tried after one that proves nothing', async () => {
  const r = fakeRepo();
  r.put('tests/hook.test.mjs', `import { after } from 'node:test';\n${gateTest("test('runs', () => {});\nafter(() => assert.equal(gate(false), 'closed'));")}`);
  assert.equal((await runMutation(r.dir, mutation({ tests: ['tests/hook.test.mjs'] }), 60)).status, 'CAUGHT');
  r.put('tests/empty.test.mjs', "import '../src/gate.mjs';\n");
  const second = await runMutation(r.dir, mutation({ tests: ['tests/empty.test.mjs', 'tests/gate.test.mjs'] }), 60);
  assert.equal(second.status, 'CAUGHT', second.reason);
  assert.equal(second.by, 'tests/gate.test.mjs');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('a test that is red without the mutation proves nothing (REDBASE); the green run without it is made once per test file', async () => {
  const r = fakeRepo();
  r.put('tests/red.test.mjs', gateTest(`${CLOSED}\ntest('always red', () => assert.equal(1, 2));`));
  const red = await runMutation(r.dir, mutation({ tests: ['tests/red.test.mjs'] }), 60);
  assert.equal(red.status, 'REDBASE', red.reason);
  r.put('tests/counted.test.mjs', `import fs from 'node:fs';\n${gateTest(CLOSED, "fs.appendFileSync('runs.log', 'x');\n")}`);
  const cache = new Map();
  for (const id of ['a', 'b', 'c']) assert.equal((await runMutation(r.dir, mutation({ id, tests: ['tests/counted.test.mjs'] }), 60, { cache })).status, 'CAUGHT');
  assert.equal(fs.readFileSync(path.join(r.dir, 'runs.log'), 'utf8'), 'xxxx', 'three mutated runs and one without');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

// 2026-12-25: the timed-out test stayed alive on a busy machine, because the runner started the file in a process of its own below the
// one that was ended, and ending the tree could come before that one existed. Now there is one process and no such moment.
test('a test file runs in the very process the runner starts, so ending that process ends it', async () => {
  const r = fakeRepo();
  r.put('tests/who.test.mjs', `import fs from 'node:fs';\n${gateTest("test('who', () => { fs.writeFileSync('who.txt', String(process.ppid)); });")}`);
  await runMutation(r.dir, mutation({ tests: ['tests/who.test.mjs'] }), 60);
  assert.equal(Number(fs.readFileSync(path.join(r.dir, 'who.txt'), 'utf8')), process.pid);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

// A missing name can arrive inside an assertion: doesNotReject, doesNotThrow, rejects and throws fail with the ReferenceError inside.
test('a name that is not there is BROKEN also when an assertion wraps the error', async () => {
  const r = fakeRepo();
  const bodies = {
    reject: "await assert.doesNotReject(async () => gate(false));",
    thrown: "assert.doesNotThrow(() => gate(false));",
    rejects: "await assert.rejects(async () => { gate(false); throw new Error('x'); }, /^Error: x/);",
    throws: "assert.throws(() => { gate(false); throw new Error('x'); }, { message: 'x' });",
  };
  for (const [name, body] of Object.entries(bodies)) {
    r.put(`tests/${name}.test.mjs`, gateTest(`test('${name}', async () => { ${body} });`));
    const result = await runMutation(r.dir, mutation({ replace: "if (nothingByThisName) return 'closed';", tests: [`tests/${name}.test.mjs`] }), 60);
    assert.equal(result.status, 'BROKEN', `${name}: ${result.status} ${result.reason ?? ''}`);
  }
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('an assertion that fails in a describe block or its before hook counts', async () => {
  const r = fakeRepo();
  const bodies = {
    body: "describe('s', () => { assert.equal(gate(false), 'closed'); test('a', () => {}); });",
    hook: "describe('s', () => { before(() => assert.equal(gate(false), 'closed')); test('a', () => {}); });",
  };
  for (const [name, body] of Object.entries(bodies)) {
    r.put(`tests/${name}.test.mjs`, `import { describe, before } from 'node:test';\n${gateTest(body)}`);
    const result = await runMutation(r.dir, mutation({ replace: "if (!on) return 'open';", tests: [`tests/${name}.test.mjs`] }), 60);
    assert.equal(result.status, 'CAUGHT', `${name}: ${result.status} ${result.reason ?? ''}`);
  }
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test('main: a run that proves nothing exits non-zero; a folder without its dependencies, a check of nothing and a bad argument are refused', async () => {
  const r = fakeRepo();
  fs.mkdirSync(path.join(r.dir, 'scripts/dev/mutations'), { recursive: true });
  const write = (list) => fs.writeFileSync(path.join(r.dir, 'scripts/dev/mutations/demo.json'), JSON.stringify(list));
  r.put('tests/nodep.test.mjs', gateTest(CLOSED, "import 'no-such-package-here';\n"));
  write([mutation({ tests: ['tests/nodep.test.mjs'], knownGap: 'a gap is a survivor, not a test that cannot run' })]);
  assert.equal(await quiet(() => main(['--part', 'demo'], r.dir)), 1);
  write([mutation()]);
  assert.equal(await quiet(() => main(['--part', 'demo', '--timeout-seconds', 'soon'], r.dir)), 2);
  assert.equal(await quiet(() => main(['--part', 'demo', '--chek'], r.dir)), 2);
  r.put('package.json', JSON.stringify({ devDependencies: { tsx: '*' } }));
  assert.equal(await quiet(() => main(['--part', 'demo'], r.dir)), 2, 'no node_modules: nothing is run at all');
  write([]);
  assert.equal(await quiet(() => main(['--check'], r.dir)), 1, 'nothing checked is not a pass');
  fs.rmSync(r.dir, { recursive: true, force: true });
});

// 2026-11-17: an edit that rewrote a guarded line left S-U3-wake-name pointing at text that no longer existed, and nothing failed until
// `mutate.mjs --check` was run by hand after the merge. This is that check (no mutation is run, so it is fast): every checked-in entry
// still finds its text exactly once, its file and test files exist. When it fails, point the entry at the new line (or remove it with
// the guard), never just delete it.
// The public snapshot (scripts/release/export-public.mjs) leaves out tests and tools this list names; the lists are the maintainer's, so the checks run in the development repository only.
const IN_SNAPSHOT = !fs.existsSync(path.join(REPO, 'scripts', 'pretrial'));
test('the checked-in lists still match the code (mutate.mjs --check on this repository)', { skip: IN_SNAPSHOT }, () => {
  const stale = [];
  for (const part of listFiles(REPO)) for (const m of loadList(REPO, part)) {
    const problem = checkMutation(REPO, m);
    if (problem) stale.push(`${part}/${m.id}: ${problem}`);
  }
  assert.deepEqual(stale, []);
});

test('two rows stuck together by a merge are refused by name, not read as one', () => {
  const r = fakeRepo();
  const row = (id, find) => JSON.stringify(mutation({ id, find }), null, 1);
  const two = `[\n${row('first', 'a')},\n${row('second', '{ "id": "inside a text" }')}\n]`;
  r.put('scripts/dev/mutations/demo.json', two);
  assert.deepEqual(loadList(r.dir, 'demo').map((m) => m.id), ['first', 'second'], 'an id inside a text is no row of its own');
  r.put('scripts/dev/mutations/demo.json', two.replace(/\n\},\n\{/, ','));
  assert.throws(() => loadList(r.dir, 'demo'), /stuck together.*first/);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

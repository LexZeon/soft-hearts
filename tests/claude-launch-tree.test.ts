/**
 * I-272 step 1b: ending a process with everything it started on macOS and Linux (electron/brain/claude-launch/off-main.ts). Windows has
 * taskkill /T; here the worker reads the tree from one `ps -axo pid=,ppid=,lstart=` listing BEFORE the first signal, signals the saved
 * numbers, and 1.5 s later only those that are still the same processes (same number, same start time).
 * The first tests run the worker's own text on recorded listings and on a made-up machine, on every system. The last ones start real
 * processes (macOS, Linux).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClaudeChild, ClaudeLaunchOptions } from '../electron/brain/claude-launch';
import { OffMainClaudeLauncher, processTreeFunctions, type ProcessTreePorts } from '../electron/brain/claude-launch/off-main';

const { TREE_LIMIT, psRows, treeBelow, stillThere, endTree } = processTreeFunctions();
const POSIX_ONLY = process.platform === 'win32' ? 'macOS and Linux only: signals to the tree (Windows ends it with taskkill /T, tests/claude-launch-off-main.test.ts)' : false;

/** What `LC_ALL=C ps -axo pid=,ppid=,lstart=` printed on a Mac (macOS 27), cut down; Linux's procps prints the same three columns. */
const LISTING = [
  '    1     0 Thu Dec  3 10:54:21 2026    ',
  '  340     1 Thu Dec  3 10:55:02 2026    ',
  ' 5000   340 Thu Dec  3 21:00:00 2026    ', // the app
  ' 5100  5000 Thu Dec  3 21:00:05 2026    ', // the agent she started
  ' 5200  5100 Thu Dec  3 21:00:06 2026    ', //   a helper of the agent
  ' 5201  5100 Thu Dec  3 21:00:06 2026    ', //   another
  ' 5300  5200 Thu Dec  3 21:00:07 2026    ', //     a helper's own child
  ' 5400  5000 Thu Dec  3 21:00:09 2026    ', // another process of the app: not below the agent
  ' 6000     1 Thu Dec  3 21:00:10 2026    ', // someone else's
  'USER   PID  junk that is not a row',
  '',
].join('\n');
const numbers = (found: { tree: readonly { pid: number }[] }) => found.tree.map(entry => entry.pid);

test('the tree below a process, from a recorded ps listing: everything it started, top down, with each start time', () => {
  assert.equal(psRows(LISTING).size, 9);
  const found = treeBelow(LISTING, 5100, [5000, 340]);
  assert.deepEqual(numbers(found), [5200, 5201, 5300]);
  assert.deepEqual(found.tree[0], { pid: 5200, started: 'Thu Dec  3 21:00:06 2026' });
  assert.equal(found.note, '');
  assert.deepEqual(numbers(treeBelow(LISTING, 5300, [])), [], 'nothing below a leaf');
  assert.deepEqual(numbers(treeBelow(LISTING, 4242, [])), [], 'a process that is not in the listing');
});

test('never launchd or init, never the worker\'s own process or its parent, never the process itself', () => {
  // Asked for everything below 0 or 1 (that would be the whole machine), or for no number at all: nothing.
  for (const pid of [0, 1, -5, 1.5, Number.NaN, undefined, null, '5100'] as unknown as number[]) assert.deepEqual(treeBelow(LISTING, pid, []), { tree: [], note: '' }, String(pid));
  // A listing that (wrongly) hangs the app, launchd and the process itself below the agent: they are left out, and so is what is only below them.
  const looped = ['    1  5100 Thu Dec  3 10:54:21 2026', ' 5000  5100 Thu Dec  3 21:00:00 2026', ' 5100  5100 Thu Dec  3 21:00:05 2026',
    ' 5200  5100 Thu Dec  3 21:00:06 2026', ' 7000  5000 Thu Dec  3 21:00:08 2026', ' 7001     1 Thu Dec  3 21:00:08 2026', '    0  5200 Thu Dec  3 10:00:00 2026'].join('\n');
  assert.deepEqual(numbers(treeBelow(looped, 5100, [5000, 340])), [5200]);
  // Two rows that name each other do not run for ever.
  assert.deepEqual(numbers(treeBelow(' 10 11 a\n 11 10 a\n 12 11 a', 10, [])), [11, 12]);
});

test('no listing (ps missing, failed or too slow): nothing below is known, and the note says only the process itself is ended', () => {
  for (const text of ['', '   \n', 'ps: illegal option', undefined, null] as unknown as string[]) {
    const found = treeBelow(text, 5100, []);
    assert.deepEqual(found.tree, []);
    assert.match(found.note, /ps could not be read: only the process itself is ended/);
  }
});

test(`at most ${TREE_LIMIT} processes below one are taken; the note says the rest were left`, () => {
  const many = ['  100     1 Thu Dec  3 21:00:00 2026', ...Array.from({ length: TREE_LIMIT + 6 }, (_, index) => ` ${200 + index}   100 Thu Dec  3 21:00:01 2026`)].join('\n');
  const found = treeBelow(many, 100, []);
  assert.equal(found.tree.length, TREE_LIMIT);
  assert.deepEqual(numbers(found).slice(0, 3), [200, 201, 202]);
  assert.match(found.note, new RegExp(`more than ${TREE_LIMIT} processes below it`));
  assert.equal(treeBelow(many.split('\n').slice(0, TREE_LIMIT + 1).join('\n'), 100, []).note, '', 'exactly the limit: nothing was left');
});

test('before the second signal: only a saved number that is still the same process (same start time) is kept', () => {
  const saved = treeBelow(LISTING, 5100, []).tree;
  // 5200 is still there; 5201 has ended; 5300's number now belongs to a process that started later.
  const later = ['    1     0 Thu Dec  3 10:54:21 2026', ' 5200     1 Thu Dec  3 21:00:06 2026', ' 5300     1 Thu Dec  3 21:00:42 2026', ' 9999     1 Thu Dec  3 21:00:06 2026'].join('\n');
  assert.deepEqual(stillThere(later, saved), [{ pid: 5200, started: 'Thu Dec  3 21:00:06 2026' }]);
  assert.deepEqual(stillThere('', saved), [], 'no second listing: nothing more is signalled');
  assert.deepEqual(stillThere(later, []), []);
});

/**
 * A made-up machine with the one rule that matters here: a process that ends hands what it started to launchd (number 1). `deaf`: the
 * ones that do not end when asked (SIGTERM). Everything endTree does is written to `log`, in order.
 */
function machine(listing: string, deaf: readonly number[] = []) {
  const table = psRows(listing);
  const log: string[] = [];
  let waiting: (() => void) | null = null;
  const end = (pid: number) => { if (table.delete(pid)) for (const row of table.values()) if (row.parent === pid) row.parent = 1; };
  const deliver = (pid: number, name: string) => { log.push(`${name} ${pid}`); if (name === 'SIGKILL' || !deaf.includes(pid)) end(pid); };
  const ports = (own: number, extra: Partial<ProcessTreePorts> = {}): ProcessTreePorts => ({
    never: [5000, 340],
    listing: () => { log.push('list'); return [...table].map(([pid, row]) => ` ${pid} ${row.parent} ${row.started}`).join('\n'); },
    note: text => { log.push(`note: ${text}`); },
    closed: () => !table.has(own),
    signalOwn: name => deliver(own, name),
    signal: (pid, name) => deliver(pid, name),
    later: (run, ms) => { log.push(`later ${ms}`); waiting = run; },
    ...extra,
  });
  return { table, log, ports, end, alive: () => [...table.keys()].sort((a, b) => a - b), afterTheWait: () => { const run = waiting; waiting = null; run?.(); } };
}

test('the whole end: the tree is read before the first signal; the process and everything below it are asked to end, nothing else', () => {
  const world = machine(LISTING);
  endTree(5100, world.ports(5100));
  assert.deepEqual(world.log, ['list', 'SIGTERM 5100', 'SIGTERM 5200', 'SIGTERM 5201', 'SIGTERM 5300', 'later 1500']);
  assert.deepEqual(world.alive(), [1, 340, 5000, 5400, 6000], 'the app, its other process and someone else\'s are untouched');
  // All ended when asked: after the wait one more look, and no further signal.
  world.afterTheWait();
  assert.deepEqual(world.log.slice(6), ['list']);
});

test('the whole end: what did not end when asked is ended after the wait, but only while it is still the same process', () => {
  const world = machine(LISTING, [5100, 5200, 5300]);
  endTree(5100, world.ports(5100));
  assert.deepEqual(world.alive(), [1, 340, 5000, 5100, 5200, 5300, 5400, 6000]);
  // During the wait 5300 ends by itself and the system gives its number to an unrelated process.
  world.end(5300);
  world.table.set(5300, { parent: 6000, started: 'Thu Dec  3 21:00:59 2026' });
  world.afterTheWait();
  assert.deepEqual(world.log.slice(6), ['SIGKILL 5100', 'list', 'SIGKILL 5200']);
  assert.deepEqual(world.alive(), [1, 340, 5000, 5300, 5400, 6000], 'the unrelated process that now has the number 5300 is left alone');
});

test('the whole end without a listing: the process itself as before (asked, then ended after the wait), and the note says so', () => {
  const world = machine(LISTING, [5100]);
  endTree(5100, world.ports(5100, { listing: () => { world.log.push('list'); return ''; } }));
  assert.deepEqual(world.log, ['list', 'note: ps could not be read: only the process itself is ended', 'SIGTERM 5100', 'later 1500']);
  world.afterTheWait();
  assert.deepEqual(world.log.slice(4), ['SIGKILL 5100'], 'no second listing when nothing below was saved');
  // A process that never got a number (it could not be started): nothing is listed, nothing below is signalled.
  const none = machine(LISTING);
  endTree(undefined, none.ports(4242));
  assert.deepEqual(none.log, ['SIGTERM 4242', 'later 1500']);
  // What is on the never list is not signalled, and neither is what is only below it.
  const guarded = machine(LISTING);
  endTree(5100, guarded.ports(5100, { never: [5200] }));
  assert.deepEqual(guarded.log, ['list', 'SIGTERM 5100', 'SIGTERM 5201', 'later 1500']);
});

const options = (): ClaudeLaunchOptions => ({ cwd: process.cwd(), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
const closed = (child: ClaudeChild) => new Promise<number | null>(resolve => child.once('close', resolve));
const gone = (pid: number) => { try { process.kill(pid, 0); return false; } catch (error) { return (error as NodeJS.ErrnoException).code === 'ESRCH'; } };
async function until(check: () => boolean, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) { if (Date.now() > deadline) throw new Error('timed out waiting'); await new Promise(done => setTimeout(done, 20)); }
}
/** Starts `script` through the worker; it prints the numbers of what it started on one line. */
async function family(launcher: OffMainClaudeLauncher, script: string): Promise<{ child: ClaudeChild; below: number[] }> {
  const child = launcher.launch(process.execPath, ['-e', script], options());
  let text = '';
  child.stdout.on('data', chunk => { text += chunk; });
  await until(() => text.includes('\n'), 60_000);
  const below = text.trim().split(/\s+/).map(Number);
  assert.ok(below.length > 0 && below.every(pid => pid > 1 && !gone(pid)), text);
  return { child, below };
}
const endAll = (pids: readonly number[]) => { for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone, as it should be */ } } };
const IDLE = 'setTimeout(() => {}, 60000)';

test('real processes: three levels, one of them started detached, all end with the process she started', { skip: POSIX_ONLY, timeout: 60_000 }, async () => {
  const launcher = new OffMainClaudeLauncher();
  let below: number[] = [];
  try {
    // child -> helper (prints its own child's number) -> a helper's child; and one more started detached, in its own process group.
    const helper = `const c = require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(IDLE)}], { stdio: 'ignore' }); process.stdout.write(c.pid + ' '); ${IDLE}`;
    const script = `const { spawn } = require('child_process');
      const a = spawn(process.execPath, ['-e', ${JSON.stringify(helper)}], { stdio: ['ignore', 'pipe', 'ignore'] });
      const b = spawn(process.execPath, ['-e', ${JSON.stringify(IDLE)}], { stdio: 'ignore', detached: true });
      a.stdout.once('data', chunk => process.stdout.write(a.pid + ' ' + b.pid + ' ' + String(chunk).trim() + '\\n'));
      ${IDLE}`;
    const started = await family(launcher, script);
    below = started.below;
    assert.equal(below.length, 3);
    started.child.terminate!();
    await closed(started.child);
    await until(() => below.every(gone), 30_000); // shorter than the 60 s it lives by itself, or a process nobody ended would pass
  } finally { endAll(below); await launcher.close(); }
});

test('real processes: a helper that does not end when asked is ended 1.5 s later; a plain kill still ends only the process itself', { skip: POSIX_ONLY, timeout: 60_000 }, async () => {
  const launcher = new OffMainClaudeLauncher();
  let stubborn: number[] = [], spared: number[] = [];
  try {
    const deaf = `process.on('SIGTERM', () => {}); process.stdout.write('up\\n'); ${IDLE}`;
    const script = (helper: string) => `const c = require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(helper)}], { stdio: ['ignore', 'pipe', 'ignore'] });
      c.stdout.once('data', () => process.stdout.write(c.pid + '\\n')); ${IDLE}`;
    const first = await family(launcher, script(deaf));
    stubborn = first.below;
    const began = Date.now();
    first.child.terminate!();
    await closed(first.child);
    await until(() => stubborn.every(gone), 30_000); // shorter than the 60 s it lives by itself, or a process nobody ended would pass
    assert.ok(Date.now() - began >= 1_200, 'it was asked first (SIGTERM), and ended only after the wait');
    // kill() is the plain end of one process (a turn's own process that closes by itself): nothing below it is touched.
    const second = await family(launcher, script(`process.stdout.write('up\\n'); ${IDLE}`));
    spared = second.below;
    second.child.kill();
    await closed(second.child);
    await new Promise(done => setTimeout(done, 300)); // pause-ok: they stay alive
    assert.ok(spared.every(pid => !gone(pid)), 'kill is not terminate');
  } finally { endAll([...stubborn, ...spared]); await launcher.close(); }
});

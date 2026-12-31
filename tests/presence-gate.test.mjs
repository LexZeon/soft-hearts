// I-030 "我在用电脑": Claude's heavy work follows the user's tray check box (scripts/dev/presence.mjs). These pin the rules the
// user agreed to: "在" (checked, the default, and whenever the tray is gone) caps heavy work; "不在" lifts the cap; and the heavy
// entry points cannot quietly bypass it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { affinityMask, claimHeavySlot, createStartTimeReader, legacyPresenceDir, liveSlots, MAX_UNIDENTIFIED_SLOT_AGE_MS, mayStart, occupancyDeadline, otherOccupancy, ownStartTime, presenceDir, PRESENT_LIMITS, processStartTimes, readPresence, registerHeavyOccupancy, SlotUnknown, START_TOLERANCE_MS, takeSlot, waitForOthers } from '../scripts/dev/presence.mjs';

const root = path.resolve(import.meta.dirname, '..');
function withDir(run) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'claude-presence-test-'));
  try { return run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const write = (dir, state) => writeFileSync(path.join(dir, 'presence.json'), JSON.stringify(state));
const now = Date.parse('2026-11-04T20:00:00Z');
// Tests never ask the real system for process start times (a PowerShell start each) unless they say so.
const noProc = () => new Map();

test('"在" unless the tray says "不在" and is still alive: no tray, a bad file, an old heartbeat all count as "在"', () => withDir(dir => {
  assert.deepEqual(readPresence({ dir, now }), { present: true, reason: 'no-tray' });
  writeFileSync(path.join(dir, 'presence.json'), '{not json');
  assert.equal(readPresence({ dir, now }).reason, 'unreadable');
  write(dir, { version: 1, present: false, heartbeatAt: new Date(now - 10_000).toISOString() });
  assert.deepEqual(readPresence({ dir, now }), { present: false, reason: 'away' });
  write(dir, { version: 1, present: false, heartbeatAt: new Date(now - 3 * 60_000).toISOString() });
  assert.deepEqual(readPresence({ dir, now }), { present: true, reason: 'tray-stale' }, 'the tray stopped: back to the cap');
  write(dir, { version: 1, present: true, heartbeatAt: new Date(now).toISOString() });
  assert.equal(readPresence({ dir, now }).present, true);
  writeFileSync(path.join(dir, 'presence.json'), '﻿' + JSON.stringify({ present: false, heartbeatAt: new Date(now).toISOString() }));
  assert.equal(readPresence({ dir, now }).present, false, 'a BOM written by Windows tools is fine');
}));

// 2026-11-12: the Claude desktop app is a Windows package and sees a private copy of AppData,
// so the tray's file under %LOCALAPPDATA% and the one Claude read were two files; Claude read a copy from 11-05. The shared folder
// is now in the user folder (not virtualized), and an older tray's folder is still read while it is fresh.
// (tools/presence-tray/PresenceTray.cs and install.ps1 name the same folder; they are not in the frozen validation copy, so
// this test does not read them.)
test('the tray and Claude share a folder outside AppData', () => {
  const env = { USERPROFILE: 'C:\\Users\\me', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' };
  assert.equal(presenceDir(env), path.join('C:\\Users\\me', '.claude-presence'));
  assert.ok(!presenceDir(env).includes('AppData'), 'never under AppData');
  assert.equal(legacyPresenceDir(env), path.join('C:\\Users\\me\\AppData\\Local', 'claude-presence'));
  assert.equal(presenceDir({ ...env, CLAUDE_PRESENCE_DIR: 'D:\\x' }), 'D:\\x');
  assert.equal(legacyPresenceDir({ ...env, CLAUDE_PRESENCE_DIR: 'D:\\x' }), null, 'a folder given explicitly is the only one read');
});

test('an older tray\'s fresh answer is used while the shared folder has none; the shared folder wins when it is fresh', () => withDir(main => withDir(old => {
  const beat = (present, ago = 10_000) => ({ version: 1, present, heartbeatAt: new Date(now - ago).toISOString() });
  assert.deepEqual(readPresence({ dir: main, legacy: old, now }), { present: true, reason: 'no-tray' });
  write(old, beat(false));
  assert.deepEqual(readPresence({ dir: main, legacy: old, now }), { present: false, reason: 'away' }, 'the older tray says 不在');
  write(main, beat(true, 3 * 60_000));
  assert.deepEqual(readPresence({ dir: main, legacy: old, now }), { present: false, reason: 'away' }, 'a stale shared file does not hide a fresh older one');
  write(main, beat(true));
  assert.deepEqual(readPresence({ dir: main, legacy: old, now }), { present: true, reason: 'present' }, 'the shared folder wins when fresh');
  write(main, beat(false, 3 * 60_000)); write(old, beat(false, 3 * 60_000));
  assert.equal(readPresence({ dir: main, legacy: old, now }).reason, 'tray-stale', 'both stale: "在"');
  assert.deepEqual(readPresence({ dir: main, now }), { present: true, reason: 'tray-stale' }, 'an explicit folder alone ignores the older one');
})));

test('"在": one heavy job at a time; "不在": no cap', () => {
  assert.equal(PRESENT_LIMITS.maxHeavy, 1);
  assert.equal(mayStart({ present: true }, 0), true);
  assert.equal(mayStart({ present: true }, 1), false, 'the second one waits');
  assert.equal(mayStart({ present: false }, 5), true);
});

test('"在" gives half the cores (10 of 20); "不在" all of them', () => {
  assert.equal(PRESENT_LIMITS.cores, 10);
  assert.equal(affinityMask(true, 20), 0b1111111111);
  assert.equal(affinityMask(false, 20), 2 ** 20 - 1);
  assert.equal(affinityMask(true, 4), 0b1111, 'a smaller machine keeps all it has');
});

test('slots: a running heavy job is counted, a finished one is swept, our own is left out', () => withDir(dir => {
  const release = takeSlot('full test suite', { dir, pid: 111, startTimes: noProc });
  takeSlot('pretrial', { dir, pid: 222, startTimes: noProc });
  mkdirSync(path.join(dir, 'slots'), { recursive: true });
  const isAlive = pid => pid !== 222;
  assert.deepEqual(liveSlots({ dir, isAlive }), [{ pid: 111, label: 'full test suite', startedAt: liveSlots({ dir, isAlive, startTimes: noProc })[0].startedAt }]);
  assert.deepEqual(liveSlots({ dir, isAlive, except: 111 }), []);
  release();
  assert.deepEqual(liveSlots({ dir, isAlive }), []);
}));

test('the heavy entry points gate themselves, so a direct call cannot bypass the cap', () => {
  const update = readFileSync(path.join(root, 'scripts', 'update-desktop.mjs'), 'utf8');
  assert.match(update, /if \(mode === '--prepare' \|\| mode === '--install'\) await gateHeavy\(/u, 'prepare and install');
  // The pre-trial runner is the maintainer's own tooling and is not in the public snapshot; check it only where it exists.
  const pretrialFile = path.join(root, 'scripts', 'pretrial', 'run.mjs');
  if (existsSync(pretrialFile)) assert.match(readFileSync(pretrialFile, 'utf8'), /await gateHeavy\(/u, 'pretrial');
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.test, 'node scripts/dev/test-all.mjs', 'the full suite runs through the gate');
  assert.match(readFileSync(path.join(root, 'scripts', 'dev', 'test-all.mjs'), 'utf8'), /await gateHeavy\(/u);
});

test('a heavy job puts one line on the occupancy sign while it runs and takes exactly that line off (Codex X-403)', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'occupancy-'));
  try {
    const file = path.join(dir, 'sign.md');
    const before = '# 真机占用\r\n\r\n## 当前登记\r\n\r\n- Codex 某任务｜开始｜结束｜用途\r\n';
    writeFileSync(file, before, 'utf8');
    const helpers = {
      formatOccupancyLine: ({ who, start, end, purpose }) => `${who}｜${start}｜${end}｜${purpose}`,
      addOccupancy: (text, line) => `${text}${line}\r\n`,
      removeOccupancy: (text, line) => text.split('\r\n').filter(value => value !== line).join('\r\n'),
    };
    const remove = await registerHeavyOccupancy('full test suite | with a bar\nand a newline', { helpers, file, pid: 4242, now: new Date(2026, 10, 11, 5, 30) });
    const during = readFileSync(file, 'utf8');
    const added = during.split('\r\n').filter(line => line.includes('pid 4242'));
    assert.equal(added.length, 1);
    assert.match(added[0], /2026-11-11 05:30/u);
    assert.match(added[0], /full test suite with a bar and a newline/u, 'the label is cleaned of separators');
    assert.ok(during.includes('Codex 某任务'), 'other lines stay');
    remove(); remove();
    assert.equal(readFileSync(file, 'utf8').includes('pid 4242'), false);
    assert.ok(readFileSync(file, 'utf8').includes('Codex 某任务'));
    assert.match(added[0], /无屏幕/u);
    const removeWindows = await registerHeavyOccupancy('windows', { helpers, file, pid: 4243, now: new Date(2026, 10, 11, 5, 30), screen: true });
    const windows = readFileSync(file, 'utf8').split('\r\n').find(line => line.includes('pid 4243')); removeWindows();
    assert.ok(windows.includes('会开测试窗口') && !windows.includes('无屏幕'), 'a job that opens test windows never says it needs no screen');
    // No sign (another computer) or no maintainer tooling: nothing is written and the remover is harmless.
    const missing = path.join(dir, 'missing.md');
    const noop = await registerHeavyOccupancy('x', { helpers, file: missing });
    noop();
    assert.equal(existsSync(missing), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('before a heavy job starts it waits, bounded, while another worker\'s line on the occupancy sign asks for the computer alone (C-211, C-762)', async () => {
  const sign = others => `# 真机占用\r\n\r\n## 当前登记\r\n\r\n${others.join('\r\n')}\r\n`;
  assert.deepEqual(otherOccupancy(sign(['- Main 01a1 / T113 job｜开始｜截止｜用途', 'Claude 重活 pid 1（scripts/dev/presence.mjs）｜a｜b｜c', '- Claude 预试用 abc｜a｜b｜c'])), ['- Main 01a1 / T113 job｜开始｜截止｜用途']);
  assert.deepEqual(otherOccupancy('# 真机占用\n\n## 当前登记\n\n\n\n'), []);
  assert.deepEqual(otherOccupancy(sign(['~~Claude 走一遍｜开始｜约 05:18｜用途~~', '- ~~Codex 旧的一场｜a｜b｜c~~', '- Codex 在用｜a｜b｜c'])), ['- Codex 在用｜a｜b｜c'], 'a line struck out is over');
  assert.deepEqual(otherOccupancy('no section at all'), []);
  // An ordinary line keeps nobody waiting: each side has its own place.
  const ordinary = 'Codex T-1971 · C-763b ｜ 开始 ｜ 最迟 2026-12-27 14:00:00 -08:00 ｜ 隔离随机操作最多六小时。占一个测试应用';
  assert.equal(await waitForOthers(() => sign([ordinary]), { wait: async () => assert.fail('it waited') }), 'free');
  assert.equal(await waitForOthers(() => sign([`${ordinary}，不独占`]), { wait: async () => assert.fail('it waited') }), 'free');
  // Free at once.
  assert.equal(await waitForOthers(() => sign([]), { wait: async () => {} }), 'free');
  // Another worker's line goes away after two polls: we waited.
  let polls = 0;
  const logs = [];
  assert.equal(await waitForOthers(() => sign(polls < 2 ? ['- Main T113 cargo｜a｜b｜独占'] : []), { wait: async () => { polls++; }, log: line => logs.push(line), label: 'full test suite' }), 'waited');
  assert.equal(polls, 2);
  assert.match(logs[0], /等它做完/u);
  // A line with a deadline is waited for past any fixed time, until its own deadline (+5 min grace) has passed.
  const base = Date.parse('2026-11-11T05:00:00-08:00');
  let now = base;
  const live = '- Main T113 job｜预留待启动，最迟 2026-11-11 05:02:13 -08:00｜绝对截止 2026-11-11 06:30:00 -08:00｜用途，独占';
  assert.equal(occupancyDeadline(live), Date.parse('2026-11-11T06:30:00-08:00'));
  assert.equal(occupancyDeadline('- Main job｜no deadline here'), null);
  assert.equal(await waitForOthers(() => sign([live]), { pollMs: 60_000, wait: async ms => { now += ms; }, clock: () => now }), 'stale');
  assert.ok(now >= Date.parse('2026-11-11T06:35:00-08:00') && now < Date.parse('2026-11-11T06:37:00-08:00'), 'waited 95 minutes, until the deadline plus grace');
  // A line that states no deadline at all is waited for at most an hour.
  now = base;
  assert.equal(await waitForOthers(() => sign(['- Main stale｜a｜b｜独占']), { pollMs: 60_000, wait: async ms => { now += ms; }, clock: () => now }), 'stale');
  assert.equal(now - base, 60 * 60_000);
  // No sign: nothing to wait for.
  assert.equal(await waitForOthers(() => null, { wait: async () => {} }), 'free');
});

// Fix the interleaving: both queues have observed zero slots before either publishes.
test('only one of two contenders that saw the same free slot can proceed', () => withDir(dir => {
  const presence = { present: true };
  const isAlive = () => true;
  const admitted = pid => mayStart(presence, liveSlots({ dir, isAlive, except: pid }).length);
  const publish = pid => takeSlot('queue-' + pid, { dir, isAlive, pid, presence, startTimes: noProc });
  for (const [a, b] of [[111, 222], [222, 111]]) {
    assert.ok(admitted(a) && admitted(b));
    const releaseA = publish(a);
    assert.equal(typeof releaseA, 'function');
    assert.equal(publish(b), null, 'a stale free-slot observation cannot authorize the second start');
    assert.deepEqual(liveSlots({ dir, isAlive }).map(x => x.pid), [a]);
    releaseA();
    const releaseB = publish(b);
    assert.equal(typeof releaseB, 'function');
    releaseB();
    assert.deepEqual(liveSlots({ dir, isAlive }), []);
  }
}));

test('a failed confirmation retracts only the tentative slot', () => withDir(dir => {
  const first = takeSlot('already running', { dir, pid: 111, startTimes: noProc });
  assert.throws(() => takeSlot('late', {
    dir, pid: 222, presence: { present: true }, startTimes: noProc, isAlive: () => { throw new Error('lookup failed'); },
  }), /lookup failed/u);
  assert.deepEqual(liveSlots({ dir, isAlive: () => true }).map(x => x.pid), [111]);
  first();
}));

test('the away tray still allows simultaneous claims', () => withDir(dir => {
  const claim = pid => takeSlot('work', { dir, pid, presence: { present: false }, isAlive: () => true, startTimes: noProc });
  const a = claim(111), b = claim(222);
  assert.equal(liveSlots({ dir, isAlive: () => true }).length, 2);
  a(); b();
}));

// ---- 2026-12-14: DeepSeek review of T-817 (.local/deepseek/c552/report.md 一.2 / 一.3 / 一.4): the tests below fail on the
// mutations listed in scripts/dev/mutations/scripts.json.
const slotFile = (dir, pid) => path.join(dir, 'slots', pid + '.json');
const slotPids = dir => readdirSync(path.join(dir, 'slots')).map(name => Number(name.slice(0, -5))).sort((a, b) => a - b);

test('two contenders that both counted before either wrote: at most one is accepted (the real interleaving, not one after the other)', () => withDir(dir => {
  const presence = { present: true };
  for (const [first, second] of [[111, 222], [222, 111]]) {
    rmSync(path.join(dir, 'slots'), { recursive: true, force: true });
    mkdirSync(path.join(dir, 'slots'), { recursive: true });
    // A dead decoy slot: while the first contender counts, it asks isAlive about the decoy, and that is the moment the second
    // contender runs its whole claim. Count-first code has written nothing yet; write-first code has already published.
    writeFileSync(slotFile(dir, 1), JSON.stringify({ pid: 1, label: 'decoy' }));
    let secondResult = 'not run';
    const isAlive = pid => {
      if (pid === 1) {
        if (secondResult === 'not run') secondResult = takeSlot('second', { dir, pid: second, presence, startTimes: noProc, isAlive: p => p !== 1 });
        return false;
      }
      return true;
    };
    const firstResult = takeSlot('first', { dir, pid: first, presence, startTimes: noProc, isAlive });
    const accepted = [firstResult, secondResult].filter(result => typeof result === 'function');
    assert.ok(secondResult !== 'not run', 'the second contender ran in the middle of the first one\'s count');
    assert.equal(accepted.length, 1, 'both accepted: each counted before the other wrote');
    accepted[0]();
    assert.deepEqual(readdirSync(path.join(dir, 'slots')), [], 'the loser withdrew, the winner released');
  }
}));

test('a folder that cannot be listed is "cannot tell": nothing accepted, our slot withdrawn, others\' slots untouched (never read as empty)', () => withDir(dir => {
  const other = takeSlot('someone else', { dir, pid: 111, startTimes: noProc });
  const broken = () => { throw Object.assign(new Error('EIO: cannot list'), { code: 'EIO' }); };
  let thrown;
  try { takeSlot('late', { dir, pid: 222, presence: { present: true }, isAlive: () => true, readDir: broken, startTimes: noProc }); } catch (error) { thrown = error; }
  assert.ok(thrown instanceof SlotUnknown, 'a listing failure is reported, not accepted');
  assert.deepEqual(slotPids(dir), [111], 'ours is withdrawn, theirs is still there');
  assert.throws(() => liveSlots({ dir, strict: true, readDir: broken, startTimes: noProc }), /cannot list/u);
  assert.deepEqual(liveSlots({ dir, readDir: broken, startTimes: noProc }), [], 'the advisory read stays lenient');
  assert.deepEqual(slotPids(dir), [111]);
  other();
}));

test('claimHeavySlot waits through a listing failure instead of crashing, then takes the slot, and never starts on a guess', async () => {
  await withDirAsync(async dir => {
    let failures = 2; const waits = [], logs = [];
    const io = { dir, pid: 333, isAlive: () => true, startTimes: noProc, readDir: path_ => { if (failures-- > 0) { const error = new Error('EBUSY: busy'); throw error; } return readdirSync(path_); } };
    // The pre-check (advisory) also lists: it reads [] on failure, takeSlot then fails strictly and withdraws.
    const release = await claimHeavySlot('suite', { io, read: () => ({ present: true }), wait: async ms => { waits.push(ms); }, log: line => logs.push(line), pollMs: 5_000 });
    assert.equal(typeof release, 'function');
    assert.ok(waits.length >= 1 && waits.every(ms => ms <= 5_000), 'backed off, bounded by pollMs');
    assert.equal(logs.length, 1, 'said so once');
    assert.deepEqual(slotPids(dir), [333]);
    release();
  });
});

async function withDirAsync(run) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'claude-presence-test-'));
  try { return await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a slot whose PID now belongs to a different process is stale; the same process keeps its slot; "cannot tell" keeps it too', () => withDir(dir => {
  const started = now - 60_000;
  const put = (pid, extra) => { mkdirSync(path.join(dir, 'slots'), { recursive: true }); writeFileSync(slotFile(dir, pid), JSON.stringify({ pid, label: 'job ' + pid, startedAt: new Date(started).toISOString(), ...extra })); };
  put(10, { procStart: started });         // the same process
  put(20, { procStart: started });         // PID reused after a reboot: another process started much later
  put(30, { procStart: started });         // identity unreadable (no rights)
  const seen = new Map([[10, started + 800], [20, now - 5_000]]); // 800 ms: two readings of one process
  const live = liveSlots({ dir, isAlive: () => true, now, startTimes: () => seen });
  assert.deepEqual(live.map(slot => slot.pid), [10, 30]);
  assert.deepEqual(slotPids(dir), [10, 30], 'the stale file is removed so it cannot queue anyone later');
  assert.deepEqual(live[0], { pid: 10, label: 'job 10', startedAt: new Date(started).toISOString() }, 'the queue line gets label and startedAt');
}));

test('age backstop: only a slot we cannot identify and that is older than the longest legitimate job is dropped', () => withDir(dir => {
  assert.ok(MAX_UNIDENTIFIED_SLOT_AGE_MS >= 2 * 60 * 60_000, 'longer than any full suite, packaging or mutation sweep');
  const put = (pid, ageMs, extra = {}) => { mkdirSync(path.join(dir, 'slots'), { recursive: true }); writeFileSync(slotFile(dir, pid), JSON.stringify({ pid, label: 'x', startedAt: new Date(now - ageMs).toISOString(), ...extra })); };
  put(1, MAX_UNIDENTIFIED_SLOT_AGE_MS + 60_000);                         // old, unidentified: stale
  put(2, 30 * 60_000);                                                    // old-version slot, a normal-length job: kept
  put(3, MAX_UNIDENTIFIED_SLOT_AGE_MS + 60_000, { procStart: now - MAX_UNIDENTIFIED_SLOT_AGE_MS - 60_000 }); // identified as still the same process: never dropped for age
  const live = liveSlots({ dir, isAlive: () => true, now, startTimes: () => new Map([[3, now - MAX_UNIDENTIFIED_SLOT_AGE_MS - 60_000]]) });
  assert.deepEqual(live.map(slot => slot.pid), [2, 3]);
}));

test('takeSlot records the process start time and the slot of a killed job with a reused PID does not block a new one', () => withDir(dir => {
  const release = takeSlot('suite', { dir, pid: 555, now: new Date(now), startTimes: pids => new Map(pids.map(pid => [pid, 1_700_000_000_000])) });
  assert.equal(JSON.parse(readFileSync(slotFile(dir, 555), 'utf8')).procStart, 1_700_000_000_000);
  // Reboot: PID 555 is alive again but is another process (start time moved).
  const later = takeSlot('next', { dir, pid: 666, presence: { present: true }, isAlive: () => true, startTimes: pids => new Map(pids.map(pid => [pid, 1_800_000_000_000])) });
  assert.equal(typeof later, 'function', 'the stale slot did not queue the new job');
  assert.deepEqual(slotPids(dir), [666]);
  later(); release();
}));

test('processStartTimes reads real processes the same way twice and tells two processes apart (real system)', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  // One reading may run out of time on a busy machine; it then says "cannot tell", which is right. Read again until it can.
  const read = async pids => { const until = Date.now() + 60_000; for (;;) { const times = processStartTimes(pids); if (times.size === pids.length || Date.now() > until) return times; await new Promise(done => setTimeout(done, 250)); } };
  try {
    await new Promise(done => setTimeout(done, 400));
    const a = await read([process.pid, child.pid]);
    if (!a.size) return; // no tool on this machine: the code falls back to "alive" plus the age backstop
    const b = await read([child.pid]);
    assert.ok(Math.abs(a.get(child.pid) - b.get(child.pid)) < 2_000, 'two readings of one process agree');
    assert.ok(Math.abs(a.get(process.pid) - a.get(child.pid)) > 100 || a.get(process.pid) !== a.get(child.pid), 'two processes differ');
    assert.ok(Math.abs(a.get(child.pid) - Date.now()) < 120_000, 'it is the real start time');
    assert.equal(processStartTimes([2 ** 31 - 5]).size, 0, 'no such process: cannot tell');
  } finally { child.kill(); }
});

test('the queue line names who is running and since when', async () => {
  await withDirAsync(async dir => {
    const io = { dir, pid: 444, isAlive: () => true, startTimes: noProc };
    const other = takeSlot('full test suite', { dir, pid: 111, now: new Date(Date.now() - 3_600_000), startTimes: noProc });
    const logs = []; let waits = 0;
    const read = () => ({ present: true });
    const release = await claimHeavySlot('pretrial', { io, read, log: line => logs.push(line), wait: async () => { if (++waits === 2) other(); } });
    assert.match(logs[0], /full test suite/u);
    assert.match(logs[0], /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z 开始/u);
    assert.equal(logs.length, 1);
    release();
  });
});

// --- Cost and wrong-drop fixes (DeepSeek c560 findings 4, 5, 8): asking for start times launches a child process (0.3 to 1.2 s). ---
// A runner that stands in for PowerShell: counts launches, answers from `table` (pid -> start ms) as the script's output.
function fakePowerShell(table, { fail = null } = {}) {
  const launches = [];
  const output = list => list.filter(pid => table.has(pid)).map(pid => pid + ' ' + table.get(pid)).join('\n');
  const pidsIn = script => [...(/@\(([\d,]+)\)/u.exec(script)?.[1] ?? '').split(',')].filter(Boolean).map(Number);
  return {
    launches,
    run: (command, args) => { launches.push(['sync', ...pidsIn(args.at(-1))]); if (fail) throw fail; return output(pidsIn(args.at(-1))); },
    launch: async (command, args) => { launches.push(['async', ...pidsIn(args.at(-1))]); if (fail) throw fail; return output(pidsIn(args.at(-1))); },
  };
}
const peerSlot = (dir, pid, extra = {}) => { mkdirSync(path.join(dir, 'slots'), { recursive: true }); writeFileSync(slotFile(dir, pid), JSON.stringify({ pid, label: 'job ' + pid, startedAt: new Date(now - 60_000).toISOString(), ...extra })); };

test('a queued job does not launch a child process on every poll while the same peer keeps running', async () => {
  await withDirAsync(async dir => {
    const peerStart = now - 3_600_000;
    peerSlot(dir, 111, { procStart: peerStart });
    const shell = fakePowerShell(new Map([[111, peerStart + 300]]));
    let clock = now;
    const startTimes = createStartTimeReader({ ...shell, platform: 'win32', clock: () => clock, warn: () => {} });
    let polls = 0;
    const release = await claimHeavySlot('suite', { io: { dir, isAlive: () => true, startTimes }, read: () => ({ present: true }), log: () => {}, wait: async () => { clock += 5_000; if (++polls === 6) rmSync(slotFile(dir, 111)); } });
    assert.equal(typeof release, 'function');
    assert.equal(polls, 6, 'queued through six polls');
    assert.ok(shell.launches.length <= 1, 'the same peer was looked at once, not every poll: ' + JSON.stringify(shell.launches));
    assert.ok(shell.launches.every(([how]) => how === 'async'), 'the queue loop does not block on it');
    release();
  });
});

test('taking a slot does not start a child process for our own PID, and "不在" verifies nobody', () => withDir(dir => {
  const shell = fakePowerShell(new Map());
  const startTimes = createStartTimeReader({ ...shell, platform: 'win32', warn: () => {} });
  const first = takeSlot('one', { dir, startTimes });
  const info = JSON.parse(readFileSync(slotFile(dir, process.pid), 'utf8'));
  assert.ok(Number.isFinite(info.procStart), 'our slot still records our start time');
  first();
  peerSlot(dir, 111, { procStart: now });
  takeSlot('two', { dir, startTimes, presence: { present: false }, isAlive: () => true })();
  const alone = takeSlot('three', { dir, startTimes, presence: { present: true } });
  assert.equal(typeof alone, 'function');
  alone();
  assert.deepEqual(shell.launches, [], '"在" with nobody else there, and "不在" with a peer: no launches');
}));

test('our own start time (no child process) agrees with what a peer reading us gets (real system)', () => {
  const read = processStartTimes([process.pid]).get(process.pid);
  if (read === undefined) return; // no tool on this machine
  assert.ok(Math.abs(ownStartTime() - read) < START_TOLERANCE_MS / 2, `own ${ownStartTime()} vs read ${read}`);
});

test('a slot whose start time cannot be read now is kept like one without it: for the longest real job, then it ages out (DeepSeek c598 item 4)', () => withDir(dir => {
  const old = new Date(now - 7 * 3_600_000).toISOString(), recent = new Date(now - 3_600_000).toISOString();
  peerSlot(dir, 10, { procStart: now - 7 * 3_600_000, startedAt: old });    // PowerShell timed out or cannot see the PID: a reused PID must not hold it for ever
  peerSlot(dir, 11, { procStart: now - 3_600_000, startedAt: recent });     // the same, an hour old: a job that may well still run
  peerSlot(dir, 20, { startedAt: old });                                    // written by an old version: age is all we have
  const live = liveSlots({ dir, isAlive: () => true, now, startTimes: () => new Map() });
  assert.deepEqual(live.map(slot => slot.pid), [11]);
  assert.deepEqual(slotPids(dir), [11]);
}));

test('a dead PID is dead whatever its start time, also when the start-time reader cannot read (slots and tickets)', () => withDir(dir => {
  peerSlot(dir, 10, { procStart: now - 60_000 });
  mkdirSync(path.join(dir, 'queue'), { recursive: true });
  writeFileSync(path.join(dir, 'queue', '30.json'), JSON.stringify({ pid: 30, label: 'waiter', since: new Date(now - 60_000).toISOString(), procStart: now - 60_000 }));
  const broken = () => { throw new Error('no PowerShell'); };
  assert.deepEqual(liveSlots({ dir, isAlive: () => false, now, startTimes: () => new Map() }), []);
  assert.deepEqual(liveSlots({ dir, isAlive: () => false, now, startTimes: broken, sub: 'queue', heartbeatMs: 120_000 }), [], 'never asked: the PID is gone');
  assert.deepEqual(slotPids(dir), []);
}));

test('a missing PowerShell is said once, and the slots it could not verify stay (for the longest real job)', () => withDir(dir => {
  const shell = fakePowerShell(new Map(), { fail: Object.assign(new Error('spawn powershell ENOENT'), { code: 'ENOENT' }) });
  const warnings = [];
  const startTimes = createStartTimeReader({ ...shell, platform: 'win32', warn: line => warnings.push(line) });
  peerSlot(dir, 10, { procStart: now - 2 * 3_600_000, startedAt: new Date(now - 2 * 3_600_000).toISOString() });
  for (let i = 0; i < 3; i++) assert.deepEqual(liveSlots({ dir, isAlive: () => true, now, startTimes: pids => startTimes(pids, new Map([[10, now - 2 * 3_600_000]])) }).map(slot => slot.pid), [10]);
  assert.equal(warnings.length, 1, 'said once: ' + warnings.join(' | '));
  assert.match(warnings[0], /PowerShell/u);
}));

test('the read memory never vouches for a new process that took over a PID: a changed claim is read afresh', () => {
  const table = new Map([[10, now - 3_600_000]]);
  const shell = fakePowerShell(table);
  let clock = now;
  const startTimes = createStartTimeReader({ ...shell, platform: 'win32', clock: () => clock, warn: () => {} });
  assert.equal(startTimes([10], new Map([[10, now - 3_600_000]])).get(10), now - 3_600_000);
  clock += 60_000; // out of the short window, inside the confirmed one
  assert.equal(startTimes([10], new Map([[10, now - 3_600_000]])).get(10), now - 3_600_000);
  assert.equal(shell.launches.length, 1, 'the same claim: remembered');
  table.set(10, now - 1_000); // a new job took the PID; its slot claims the new start
  assert.equal(startTimes([10], new Map([[10, now - 1_000]])).get(10), now - 1_000, 'a different claim is checked, not answered from memory');
  assert.equal(shell.launches.length, 2);
  clock += 11 * 60_000; // past the confirmed window: asked again
  startTimes([10], new Map([[10, now - 1_000]]));
  assert.equal(shell.launches.length, 3);
});

// DeepSeek C-571 item 5: inside the short memory (RECENT_READ_MS) the reader used to hand back what it remembered whatever the slot claimed, so a
// new heavy job that took a PID within five seconds had its slot read as the OLD process and dropped by liveSlots: the one-heavy-job cap broke.
test('C-571 item 5: a PID taken by a new job within the short memory is read afresh, and its slot is not dropped', () => withDir(dir => {
  const oldStart = now - 3_600_000, newStart = now - 500;
  const table = new Map([[10, oldStart]]);
  const shell = fakePowerShell(table);
  let clock = now;
  const startTimes = createStartTimeReader({ ...shell, platform: 'win32', clock: () => clock, warn: () => {} });
  peerSlot(dir, 10, { procStart: oldStart });
  assert.equal(startTimes([10], new Map([[10, oldStart]])).get(10), oldStart);
  assert.equal(shell.launches.length, 1);
  clock += 1_000; // inside RECENT_READ_MS
  assert.equal(startTimes([10], new Map([[10, oldStart]])).get(10), oldStart, 'the same claim is still remembered');
  assert.equal(shell.launches.length, 1);
  table.set(10, newStart); peerSlot(dir, 10, { procStart: newStart }); // the old job is gone; a new one took PID 10 and wrote its slot
  assert.equal(startTimes([10], new Map([[10, newStart]])).get(10), newStart, 'a changed claim is read afresh even inside the short memory');
  const live = liveSlots({ dir, isAlive: () => true, now: clock, startTimes });
  assert.deepEqual(live.map(slot => slot.pid), [10], 'the new job still holds its slot');
  assert.deepEqual(slotPids(dir), [10]);
}));

test('a writer that cannot tell its own start time says so once, and the slot is written without one', () => withDir(dir => {
  const lines = [], original = console.error;
  console.error = line => lines.push(String(line));
  try {
    takeSlot('a', { dir, ownStart: () => undefined, startTimes: noProc })();
    takeSlot('b', { dir, ownStart: () => undefined, startTimes: noProc })();
  } finally { console.error = original; }
  assert.equal(lines.length, 1, 'once, not silently and not every time: ' + lines.join(' | '));
  assert.match(lines[0], /启动时间/u);
  const release = takeSlot('c', { dir, ownStart: () => undefined, startTimes: noProc });
  assert.equal('procStart' in JSON.parse(readFileSync(slotFile(dir, process.pid), 'utf8')), false);
  release();
}));

test('with "不在" a queued claim neither counts nor verifies the others', async () => {
  await withDirAsync(async dir => {
    peerSlot(dir, 111, { procStart: now });
    const shell = fakePowerShell(new Map([[111, now]]));
    const startTimes = createStartTimeReader({ ...shell, platform: 'win32', warn: () => {} });
    const release = await claimHeavySlot('suite', { io: { dir, isAlive: () => true, startTimes }, read: () => ({ present: false }), log: () => {} });
    assert.equal(typeof release, 'function');
    assert.deepEqual(shell.launches, []);
    assert.deepEqual(slotPids(dir), [111, process.pid].sort((a, b) => a - b), 'the other job\'s slot is not touched');
    release();
  });
});

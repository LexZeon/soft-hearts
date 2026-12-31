// I-030 (docs/claude/2026-11-04-presence-tray-plan.md): Claude's heavy work follows the user's "我在用电脑" tray check box.
// Checked ("在", also when the tray is gone, its file is missing, unreadable or older than two minutes): one heavy job at a time,
// at below-normal priority on half the cores; the children it starts inherit both. Unchecked ("不在"): no cap, except that two jobs of
// one folder take turns (presence-tree.mjs).
// Heavy = the full test suite, preparing/packaging a candidate, the isolated smoke, the pretrial. They gate themselves through
// gateHeavy() (or run under scripts/dev/heavy.mjs); a process already gated passes CLAUDE_HEAVY_GATED=1 to its children so a
// nested heavy step (the smoke inside a prepare) never waits for its own parent's slot.
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { staleLines, withoutLines } from './occupancy-tidy.mjs';
import { joinQueue, leaveOnExit, olderTickets, QUEUE_SUBDIR } from './presence-queue.mjs';
import { unidentifiedStale } from './presence-stale.mjs';
import { inOurWay, treeFields, treeOf } from './presence-tree.mjs';

/** What "在" allows. One place to change: the user may turn the cores down (6) if it still stutters, or up (14) if too slow. */
export const PRESENT_LIMITS = Object.freeze({ maxHeavy: 1, cores: 10, priority: 'BelowNormal' });
const STALE_MS = 2 * 60_000;
export const GATED_ENV = 'CLAUDE_HEAVY_GATED';

/**
 * The folder the tray and Claude share: `%USERPROFILE%\.claude-presence`,
 * outside AppData. The Claude desktop app is a Windows package: everything it starts sees its own private copy of AppData, while
 * the tray (started at sign-in) sees the real one, so one path under AppData was two files. The tray said "不在" for days and
 * Claude read a copy from 11-05 that said nothing current. The user folder is not virtualized: both see the same file.
 */
export function presenceDir(env = process.env) {
  return env.CLAUDE_PRESENCE_DIR || path.join(env.USERPROFILE || os.homedir(), '.claude-presence');
}
/** Where a tray installed before 2026-11-12 still writes, until it is reinstalled; null when a folder is given explicitly. */
export function legacyPresenceDir(env = process.env) {
  return env.CLAUDE_PRESENCE_DIR ? null : path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'claude-presence');
}

/**
 * "在" unless the tray says "不在" and has said so within the last two minutes. With no folder given, a fresh answer in the
 * shared folder wins; without one there, a fresh answer from an older tray's folder is taken.
 */
export function readPresence({ dir, legacy, now = Date.now() } = {}) {
  const main = readPresenceFile(dir ?? presenceDir(), now);
  const old = dir === undefined ? (legacy === undefined ? legacyPresenceDir() : legacy) : (legacy ?? null);
  if (main.reason === 'present' || main.reason === 'away' || !old) return main;
  const fallback = readPresenceFile(old, now);
  return fallback.reason === 'present' || fallback.reason === 'away' ? fallback : main;
}

function readPresenceFile(dir, now) {
  let raw;
  try { raw = readFileSync(path.join(dir, 'presence.json'), 'utf8'); } catch { return { present: true, reason: 'no-tray' }; }
  let state;
  try { state = JSON.parse(raw.replace(/^﻿/u, '')); } catch { return { present: true, reason: 'unreadable' }; }
  const beat = Date.parse(state?.heartbeatAt ?? '');
  if (!Number.isFinite(beat) || now - beat > STALE_MS || beat - now > STALE_MS) return { present: true, reason: 'tray-stale' };
  if (state.present === false) return { present: false, reason: 'away' };
  return { present: true, reason: 'present' };
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; } };

/**
 * Which process is this PID right now? A PID alone is not enough: after a reboot, or when the system reuses it, an unrelated
 * process can carry the PID of a job that was killed hard and left its slot file behind, and the slot would look alive forever.
 * So the slot records the process start time (ms since epoch, read the same way when it is written and when it is checked) and a
 * slot whose PID now has another start time is stale. Returns Map<pid, startMs>; a PID missing from it is "cannot tell"
 * (no rights, no such tool), never "different". Windows: PowerShell Get-Process; elsewhere: ps lstart (whole seconds).
 * Every call starts a child process (about a third of a second to over a second on Windows): callers go through
 * createStartTimeReader, which asks only about PIDs it has no fresh answer for. `onError` hears why a launch failed.
 */
export const START_READ_TIMEOUT_MS = 8_000;
function startTimesCommand(list, platform) {
  if (platform === 'win32') {
    const script = '$ErrorActionPreference = "SilentlyContinue"; foreach ($id in @(' + list.join(',') + ')) { $p = Get-Process -Id $id; if ($p) { $t = $p.StartTime; if ($t) { "$id " + ([DateTimeOffset]$t).ToUnixTimeMilliseconds() } } }; exit 0';
    return { command: 'powershell', args: ['-NoProfile', '-NonInteractive', '-Command', script], options: { encoding: 'utf8', windowsHide: true, timeout: START_READ_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'] } };
  }
  return { command: 'ps', args: ['-o', 'pid=,lstart=', '-p', list.join(',')], options: { encoding: 'utf8', timeout: START_READ_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'] } };
}
function parseStartTimes(text, platform) {
  const out = new Map();
  for (const line of String(text).split(/\r?\n/u)) {
    if (platform === 'win32') {
      const match = /^(\d+) (\d+)$/u.exec(line.trim());
      if (match) out.set(Number(match[1]), Number(match[2]));
    } else {
      const match = /^\s*(\d+)\s+(.+)$/u.exec(line);
      const at = match ? Date.parse(match[2]) : NaN;
      if (Number.isFinite(at)) out.set(Number(match[1]), at);
    }
  }
  return out;
}
const validPids = pids => [...new Set(pids.map(Number).filter(pid => Number.isSafeInteger(pid) && pid > 0))];

export function processStartTimes(pids, { run = execFileSync, platform = process.platform, onError = () => {} } = {}) {
  const list = validPids(pids);
  if (!list.length) return new Map();
  const { command, args, options } = startTimesCommand(list, platform);
  try { return parseStartTimes(run(command, args, options), platform); }
  catch (error) { onError(error); return new Map(); } // Cannot tell: the caller keeps the slot (see liveSlots).
}

/** The same read without blocking the event loop (the queue loop). `launch(command, args, options)` returns a promise of stdout. */
export async function processStartTimesAsync(pids, { launch = launchAsync, platform = process.platform, onError = () => {} } = {}) {
  const list = validPids(pids);
  if (!list.length) return new Map();
  const { command, args, options } = startTimesCommand(list, platform);
  try { return parseStartTimes(await launch(command, args, options), platform); }
  catch (error) { onError(error); return new Map(); }
}
const launchAsync = (command, args, options) => new Promise((resolve, reject) => execFile(command, args, options, (error, stdout) => error ? reject(error) : resolve(stdout)));

/**
 * Our own start time costs no child process: performance.timeOrigin is the wall-clock time this process began (it is fixed
 * when node starts, so it does not drift if the machine sleeps, unlike now minus uptime). It runs about 40 ms after the
 * operating system's creation time on this machine (measured against Get-Process), far inside START_TOLERANCE_MS.
 */
export function ownStartTime() {
  const origin = performance.timeOrigin;
  return Number.isFinite(origin) && origin > 0 ? Math.round(origin) : undefined;
}

export const RECENT_READ_MS = 5_000;
export const CONFIRMED_READ_MS = 10 * 60_000;
/**
 * A start-time reader that does not launch a child process for what it already knows. `read(pids, expected)` takes the PIDs and,
 * optionally, a Map<pid, procStart> of what their slots claim. Answers it keeps: any reading under RECENT_READ_MS old that does not contradict the slot's claim, and a reading
 * that agreed with the slot's claim for CONFIRMED_READ_MS (the same process still holds the slot; a longer memory could keep the
 * slot of a job that was killed and whose PID was reused). Unreadable PIDs are never remembered. `read.prefetch(pids, expected)`
 * fills the memory with an asynchronous read so the next synchronous call launches nothing. The first launch that fails is
 * reported once through `warn` (no PowerShell: slots then cannot be verified and are kept up to MAX_UNIDENTIFIED_SLOT_AGE_MS; tickets by heartbeat).
 */
export function createStartTimeReader({ run = execFileSync, launch = launchAsync, platform = process.platform, clock = Date.now, warn = line => console.error(line) } = {}) {
  const known = new Map();
  let warned = false;
  const onError = error => {
    if (warned) return;
    warned = true;
    warn(`[我在用电脑] 读不到别的重活进程的启动时间（${error?.code === 'ENOENT' ? '找不到 ' + (platform === 'win32' ? 'PowerShell' : 'ps') : error?.message ?? error}）：带启动时间的登记无法核对，当作还在跑，最多 6 小时（排队的号看心跳）。`);
  };
  const answer = (pid, claimed) => {
    const entry = known.get(pid);
    if (!entry) return undefined;
    // The slot's claim first: a memory that disagrees with it is about another process (a new job took the PID), whatever its age.
    if (claimed !== undefined && Math.abs(entry.start - claimed) > START_TOLERANCE_MS) return undefined;
    const age = clock() - entry.at;
    if (age < RECENT_READ_MS) return entry.start;
    if (claimed !== undefined && age < CONFIRMED_READ_MS) return entry.start;
    return undefined;
  };
  const split = (pids, expected) => {
    const have = new Map(), missing = [];
    for (const pid of validPids(pids)) { const start = answer(pid, expected?.get(pid)); if (start === undefined) missing.push(pid); else have.set(pid, start); }
    return { have, missing };
  };
  const remember = (found, into) => { for (const [pid, start] of found) { known.set(pid, { start, at: clock() }); into.set(pid, start); } return into; };
  const read = (pids, expected) => {
    const { have, missing } = split(pids, expected);
    return missing.length ? remember(processStartTimes(missing, { run, platform, onError }), have) : have;
  };
  read.prefetch = async (pids, expected) => {
    const { missing } = split(pids, expected);
    if (missing.length) remember(await processStartTimesAsync(missing, { launch, platform, onError }), new Map());
  };
  return read;
}
/** The reader the gate uses unless a caller passes its own: one memory for the life of this process. */
const defaultStartTimes = createStartTimeReader();

/** Two readings of one process's start time differ by rounding only; two different processes start further apart than this. */
export const START_TOLERANCE_MS = 2_000;
/**
 * Second line, only for a slot whose process we cannot identify now (written by an older version without a start time, or its start time
 * could not be read this time): older than this and its PID alive means "stale". 6 hours: a full suite under the gate takes ~15 minutes,
 * packaging and the mutation sweeps tens of minutes; 6 h is far beyond any of them yet clears a dead slot the same day. A slot whose start
 * time is read and matches is never dropped for age; one whose start time cannot be read (no PowerShell, a timeout) is kept for 6 h and then
 * dropped (DeepSeek c598 item 4: kept for ever, a PID reused by another process blocked every heavy job while the reader was broken).
 * Tickets (the queue) are judged by their heartbeat instead (presence-stale.mjs, TICKET_STALE_MS): a waiter rewrites its ticket every poll.
 */
export const MAX_UNIDENTIFIED_SLOT_AGE_MS = 6 * 60 * 60_000;

/** Raised when we cannot tell who else holds a slot (the folder cannot be listed or written). Unknown is never "nobody". */
export class SlotUnknown extends Error {
  constructor(error) { super('slot state unknown: ' + (error?.message ?? error)); this.name = 'SlotUnknown'; this.cause = error; }
}

/**
 * Heavy jobs running now (their slot files), dropping the ones whose process is gone or is no longer the job that wrote the slot.
 * strict: a folder that cannot be listed throws instead of reading as empty. `only`: just the slots whose content it accepts (the others
 * are neither counted nor verified). Each entry: { pid, label, startedAt }.
 */
export function liveSlots({ dir = presenceDir(), isAlive = alive, except = null, strict = false, readDir = readdirSync, startTimes = defaultStartTimes, now = Date.now(), sub = 'slots', heartbeatMs = null, only = null } = {}) {
  const slots = path.join(dir, sub); // 'slots': jobs running; 'queue': the waiters' tickets (presence-queue.mjs)
  let names = [];
  try { names = readDir(slots).filter(name => /^\d+\.json$/u.test(name)); } catch (error) {
    if (strict) throw error;
    return [];
  }
  const drop = name => { try { rmSync(path.join(slots, name), { force: true }); } catch { /* Someone else cleans it. */ } };
  const candidates = [];
  for (const name of names) {
    const pid = Number(name.slice(0, -5));
    if (!isAlive(pid)) { drop(name); continue; }
    if (pid === except) continue;
    let info = {};
    try { info = JSON.parse(readFileSync(path.join(slots, name), 'utf8')) ?? {}; } catch { /* A slot being written. */ }
    if (only && !only(info)) continue;
    candidates.push({ name, pid, info });
  }
  const claimed = new Map(candidates.filter(slot => Number.isFinite(slot.info.procStart)).map(slot => [slot.pid, slot.info.procStart]));
  const seen = claimed.size ? startTimes([...claimed.keys()], claimed) : new Map(); // nobody to verify: no child process
  const live = [];
  for (const { name, pid, info } of candidates) {
    const was = Number.isFinite(info.procStart) ? info.procStart : null;
    const is = was === null ? undefined : seen.get(pid);
    // Identified and read: the same process keeps it, another process with that PID drops it. Not identified now (no start time written,
    // or "could not read": no PowerShell, timed out, PID not visible to us): a bounded age, never for ever (presence-stale.mjs).
    if (is !== undefined) { if (Math.abs(is - was) > START_TOLERANCE_MS) { drop(name); continue; } }
    else if (unidentifiedStale(info, { now, heartbeatMs, maxAgeMs: MAX_UNIDENTIFIED_SLOT_AGE_MS, modified: () => statSync(path.join(slots, name)).mtimeMs })) { drop(name); continue; }
    live.push({ pid, label: info.label ?? '', startedAt: info.startedAt ?? info.since ?? '' });
  }
  return live;
}

let warnedNoOwnStart = false;
/** A writer that cannot tell its own start time writes a slot that only ages out: say so once instead of silently. */
function warnNoOwnStart() {
  if (warnedNoOwnStart) return;
  warnedNoOwnStart = true;
  console.error('[我在用电脑] 读不到本进程的启动时间：这件重活的登记不带启动时间，别人只能按年龄（超过 6 小时）判断它还在不在。');
}

/** May a new heavy job start now? */
export function mayStart(presence, running, limits = PRESENT_LIMITS) {
  return !presence.present || running < limits.maxHeavy;
}

/**
 * Take a slot: write our file first, then count the others (T-817: two jobs that both counted before either wrote would both
 * start). With presence "不在" only the jobs of our own folder count (`tree`, `beside`: presence-tree.mjs). Returns the release function, or null when another job
 * holds the slot (ours is withdrawn). Throws SlotUnknown, after withdrawing ours, when the folder cannot be written or listed:
 * unknown is not "empty", and other jobs' slots are never touched.
 */
export function takeSlot(label, { dir = presenceDir(), pid = process.pid, now = new Date(), presence = null, isAlive = alive, readDir = readdirSync, startTimes = defaultStartTimes, ownStart = ownStartTime, tree = null, beside = false } = {}) {
  const slots = path.join(dir, 'slots');
  const file = path.join(slots, pid + '.json');
  const release = () => { try { rmSync(file, { force: true }); } catch { /* Swept by liveSlots. */ } };
  let accepted = false;
  try {
    mkdirSync(slots, { recursive: true });
    // Our own start time needs no child process; only a fake PID (tests) is asked of the reader.
    const procStart = pid === process.pid ? ownStart() : startTimes([pid]).get(pid);
    if (procStart === undefined && pid === process.pid) warnNoOwnStart();
    // An empty scan is only advisory. Publish our PID before confirming the slot:
    // any contender checking later must now see us until we release.
    writeFileSync(file, JSON.stringify({ pid, label, startedAt: now.toISOString(), ...(procStart === undefined ? {} : { procStart }), ...treeFields({ tree, beside }) }) + '\n');
    if (presence?.present || (presence && tree !== null)) {
      const others = liveSlots({ dir, except: pid, isAlive, strict: true, readDir, startTimes, only: presence.present ? null : inOurWay({ tree, beside }) });
      accepted = presence.present ? mayStart(presence, others.length) : others.length === 0;
    } else accepted = true;
  } catch (error) {
    release();
    throw new SlotUnknown(error);
  }
  if (!accepted) { release(); return null; }
  return release;
}

/** The affinity mask for "在" (the first N cores) or for no cap (every core). */
export function affinityMask(present, cores = os.availableParallelism(), limits = PRESENT_LIMITS) {
  const use = present ? Math.max(1, Math.min(limits.cores, cores)) : cores;
  return use >= 63 ? null : (2 ** use) - 1;
}

/** Windows only: set priority and cores on these processes (and, with `tree`, everything they started). Best effort. */
export function applyLimits(pids, present, { tree = false, run = execFileSync } = {}) {
  if (process.platform !== 'win32' || !pids.length) return false;
  const mask = affinityMask(present);
  const priority = present ? PRESENT_LIMITS.priority : 'Normal';
  const roots = pids.map(Number).filter(Number.isSafeInteger).join(',');
  const script = [
    `$roots = @(${roots});`,
    '$all = @($roots);',
    tree ? '$procs = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId; $added = $true; while ($added) { $added = $false; foreach ($p in $procs) { if ($all -notcontains $p.ProcessId -and $all -contains $p.ParentProcessId) { $all += $p.ProcessId; $added = $true } } }' : '',
    `foreach ($id in $all) { try { $p = Get-Process -Id $id -ErrorAction Stop; $p.PriorityClass = '${priority}';${mask === null ? '' : ` $p.ProcessorAffinity = [IntPtr]${mask};`} } catch { } }`,
  ].join(' ');
  try { run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'ignore', windowsHide: true, timeout: 30_000 }); return true; }
  catch { return false; }
}

const sleep = ms => new Promise(done => setTimeout(done, ms));

/**
 * Wait for a heavy slot (only while "在" and another heavy job runs), take it, limit this process (its children inherit), and
 * follow the check box while running: switching to "在" limits this process and everything it started, "不在" lifts it.
 * Already gated (CLAUDE_HEAVY_GATED=1): nothing to do. Returns the release function (also run on exit).
 */
/**
 * Codex X-403 (2026-11-11): our heavy jobs also put one line on the bridge's 真机占用.md while they run, so Codex can plan its
 * own heavy windows around them; the line is removed when the job ends (also on a crash, through process 'exit'). No bridge
 * file (another computer), no maintainer tooling (the public snapshot leaves out scripts/pretrial and scripts/test-env) or a
 * write error: nothing happens. Returns the remover.
 */
async function occupancyHelpers() {
  try {
    const [files, lib] = await Promise.all([import('../pretrial/files.mjs'), import('../test-env/lib.mjs')]); // optional: left out of the public snapshot
    return { addOccupancy: files.addOccupancy, removeOccupancy: files.removeOccupancy, formatOccupancyLine: files.formatOccupancyLine, file: lib.OCCUPANCY_FILE };
  } catch { return null; }
}

export async function registerHeavyOccupancy(label, { now = new Date(), pid = process.pid, log = () => {}, helpers = null, file = null, lookup = undefined, screen = false } = {}) {
  const tools = helpers ?? await occupancyHelpers();
  if (!tools) return () => {};
  const { addOccupancy, removeOccupancy, formatOccupancyLine } = tools;
  file ??= tools.file;
  const pad = value => String(value).padStart(2, '0');
  const offset = -now.getTimezoneOffset(), sign = offset < 0 ? '-' : '+';
  const zone = `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  const clean = String(label).replace(/[\r\n|｜]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 80) || 'heavy job';
  let line;
  try {
    line = formatOccupancyLine({ who: `Claude 重活 pid ${pid}（scripts/dev/presence.mjs）`, start: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())} ${zone}`,
      end: '跑完自动删掉这一行', purpose: `${clean}；${screen ? '会开测试窗口' : '无屏幕'}、无模型调用；按用户的 I-030：用户在用电脑时同时只跑一件、低优先级、${PRESENT_LIMITS.cores} 核` });
    // 2026-11-16: lines left behind by killed jobs of ours are cleared first, so Codex does not wait for a job that is gone.
    // Asked before the file is read again to be written: a line somebody adds meanwhile (another copy, Codex) stays (2026-12-27).
    const stale = staleLines(readFileSync(file, 'utf8'), { lookup });
    writeFileSync(file, addOccupancy(withoutLines(readFileSync(file, 'utf8'), stale), line), 'utf8');
  } catch { return () => {}; }
  log(`[真机占用] 登记：${line}`);
  let removed = false;
  return () => {
    if (removed) return; removed = true;
    try {
      writeFileSync(file, removeOccupancy(readFileSync(file, 'utf8'), line), 'utf8');
      const stale = staleLines(readFileSync(file, 'utf8'), { lookup });
      if (stale.length) writeFileSync(file, withoutLines(readFileSync(file, 'utf8'), stale), 'utf8');
    } catch { /* The bridge went away; nothing to clean. */ }
  };
}

/** The lines other workers (Codex) have under the sign's 「当前登记」 right now; ours start with "Claude". A line struck out (~~…~~) is over (2026-12-27: it kept Codex waiting). */
export function otherOccupancy(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const header = lines.findIndex(value => /^##\s*当前登记\s*$/u.test(value));
  if (header < 0) return [];
  const out = [];
  for (let index = header + 1; index < lines.length && !/^##\s/u.test(lines[index]); index++) {
    const line = lines[index].trim();
    if (line && !line.startsWith('<!--') && !/^(?:[-*]\s*)?~~/u.test(line) && !/^(?:[-*]\s*)?Claude[\s/]/u.test(line)) out.push(line);
  }
  return out;
}

/** A line that asks for the computer alone (「独占」). Since C-762 (2026-12-27) both sides have one place each and an ordinary line keeps nobody waiting. */
export const asksAlone = line => /(?<![不非])独占/u.test(String(line));

/**
 * The latest deadline a line states ("绝对截止 2026-11-11 05:05:13 -08:00", "最迟 …", "截止 …"), in ms; null when it states none.
 * A time without a zone is read as this computer's local time.
 */
export function occupancyDeadline(line) {
  let latest = null;
  for (const match of String(line).matchAll(/(?:绝对截止|截止|最迟)\s*[:：]?\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:\d{2})?/gu)) {
    const at = Date.parse(`${match[1]}T${match[2].length === 5 ? `${match[2]}:00` : match[2]}${match[3] ?? ''}`);
    if (Number.isFinite(at) && (latest === null || at > latest)) latest = at;
  }
  return latest;
}

/**
 * Codex C-211 / X-413 (2026-11-11), narrowed by C-762 (2026-12-27: a six-hour run of Codex's would have held every test of ours).
 * Before starting, wait while another worker has a line on the sign that asks for the computer alone (「独占」). A line that states a deadline is waited for until it is taken off, or until that deadline plus
 * `graceMs` has passed (then it is a forgotten line and we say so); there is no fixed timeout for it. Only a line that
 * states no deadline at all is waited for at most `noDeadlineMaxMs`. `read` returns the sign's text, or null when there is none.
 */
export async function waitForOthers(read, { noDeadlineMaxMs = 60 * 60_000, graceMs = 5 * 60_000, pollMs = 5_000, log = () => {}, label = '', wait = sleep, clock = () => Date.now() } = {}) {
  const started = clock();
  let announced = false;
  for (;;) {
    let others = [];
    try { others = otherOccupancy(read() ?? '').filter(asksAlone); } catch { return 'no-sign'; }
    const now = clock();
    const live = others.filter(line => {
      const deadline = occupancyDeadline(line);
      return deadline === null ? now - started < noDeadlineMaxMs : now <= deadline + graceMs;
    });
    if (!live.length) {
      if (others.length) log(`[真机占用] 对方还留着登记，但已过它自己写的截止时间（或没写截止、已等 ${Math.round(noDeadlineMaxMs / 60_000)} 分钟），当作忘了撤，"${label}" 开始：${others[0].slice(0, 80)}`);
      else if (announced) log(`[真机占用] 对方的登记撤了，"${label}" 开始。`);
      return others.length ? 'stale' : announced ? 'waited' : 'free';
    }
    if (!announced) { log(`[真机占用] 对方要独占这台电脑（${live[0].slice(0, 80)}），"${label}" 等它做完、撤掉登记再开始。`); announced = true; }
    await wait(pollMs);
  }
}

/** Fill the start-time reader's memory for the slots we are about to verify; nothing to ask means no child process. */
async function prefetchPeers({ dir = presenceDir(), pid = process.pid, isAlive = alive, readDir = readdirSync, startTimes = defaultStartTimes, only = null } = {}) {
  if (typeof startTimes.prefetch !== 'function') return;
  const claimed = new Map();
  for (const sub of ['slots', QUEUE_SUBDIR]) collectPeers(path.join(dir, sub), { pid, isAlive, readDir, only }, claimed);
  if (claimed.size) await startTimes.prefetch([...claimed.keys()], claimed);
}
function collectPeers(slots, { pid, isAlive, readDir, only }, claimed) {
  try {
    for (const name of readDir(slots)) {
      const other = /^(\d+)\.json$/u.exec(name) ? Number(name.slice(0, -5)) : null;
      if (other === null || other === pid || !isAlive(other)) continue;
      try { const info = JSON.parse(readFileSync(path.join(slots, name), 'utf8')); if (Number.isFinite(info?.procStart) && (!only || only(info))) claimed.set(other, info.procStart); } catch { /* Being written. */ }
    }
  } catch { /* The count that follows reports an unreadable folder. */ }
}

/**
 * Wait until a heavy slot is ours, first come, first served (scripts/dev/presence-queue.mjs: a free slot goes to the oldest live ticket;
 * the ticket is removed when we take the slot and on every exit). "在" with another job running: queue (the log line names who and since when). Two jobs that
 * both backed out retry apart; a folder we cannot list or write is "cannot tell": withdraw, back off (200 ms doubling, never
 * past pollMs, with jitter) and ask again, never start on a guess and never crash the job. Returns the release function.
 * "不在": the same queue, but only among the jobs of our own folder (`io.tree`, `io.beside`; no folder: no waiting).
 * `io` also carries the injectable folder access (dir, isAlive, readDir, startTimes), for tests.
 */
export async function claimHeavySlot(label, { log = () => {}, pollMs = 5_000, wait = sleep, read = readPresence, io = {}, hookExit = leaveOnExit } = {}) {
  // queuedAt: when we first had to queue. A ticket withdrawn while we could not tell is written again with it, so the spell costs no place.
  let announced = false, unknown = 0, ticket = null, unhook = () => {}, lastPlace = 0, queuedAt = null;
  const pid = io.pid ?? process.pid, dir = io.dir ?? presenceDir(), way = inOurWay(io), alone = (io.tree ?? null) === null;
  const leaveQueue = () => { ticket?.leave(); ticket = null; unhook(); unhook = () => {}; };
  const backOff = async error => {
    leaveQueue(); // cannot tell: our ticket must not hold the queue while we cannot decide (DeepSeek c598 item 4: a free slot stayed empty)
    if (unknown++ === 0) log("[我在用电脑] 读不到或写不了重活登记目录（" + (error.cause?.message ?? error.message) + "），不当作没人在跑；撤回自己的登记，稍后再试。");
    await wait(Math.min(pollMs, Math.floor((200 * 2 ** Math.min(unknown, 8)) * (0.5 + Math.random()))));
  };
  try {
    for (;;) {
      const presence = read();
      const only = presence.present ? null : way; // "不在": the jobs of other folders are neither counted nor verified
      const free = !presence.present && alone;
      if (!free) await prefetchPeers({ ...io, only }); // asks for the peers' start times without blocking the event loop
      const running = free ? [] : liveSlots({ ...io, except: pid, only });
      let older = [];
      if (!free) { // first come, first served: a free slot belongs to the oldest live ticket (presence-queue.mjs)
        try { older = olderTickets(liveSlots_({ ...io, only }), { dir, pid, since: queuedAt ?? Date.now() }); } catch (error) { await backOff(new SlotUnknown(error)); continue; }
      } else leaveQueue(); // no folder of ours to wait for
      if ((presence.present ? mayStart(presence, running.length) : running.length === 0) && older.length === 0) {
        try {
          const slot = takeSlot(label, { ...io, presence });
          if (slot) return slot;
          unknown = 0;
          // Both might have backed out. Avoid retrying in lockstep.
          await wait(Math.min(pollMs, 50 + Math.floor(Math.random() * 150)));
        } catch (error) {
          if (!(error instanceof SlotUnknown)) throw error;
          await backOff(error);
        }
        continue;
      }
      try {
        if (!ticket) {
          const procStart = pid === process.pid ? ownStartTime() : (io.startTimes ?? defaultStartTimes)([pid]).get(pid);
          ticket = joinQueue(label, { dir, pid, procStart, about: treeFields(io), ...(queuedAt === null ? {} : { now: new Date(queuedAt) }) });
          queuedAt = ticket.since;
          unhook = hookExit(leaveQueue);
        } else ticket.refresh(); // the heartbeat: a ticket nobody rewrites is a waiter that is gone (presence-stale.mjs)
      } catch (error) { await backOff(new SlotUnknown(error)); continue; }
      unknown = 0;
      const place = older.length + 1; // 1 = next to run (the job running now is not in the queue)
      if (!announced || place !== lastPlace) {
        const who = running.map(slot => (slot.label || slot.pid) + (slot.startedAt ? `（${slot.startedAt} 开始）` : '')).join('、');
        const ahead = older.map(t => t.label || t.pid).join('、');
        log(`[我在用电脑] ${presence.present ? `你在用电脑：同时只跑 ${PRESENT_LIMITS.maxHeavy} 件重活。` : '你不在，不设上限，但同一个文件夹里的重活一件接一件。'}"${label}" 排队（先来先得，第 ${place} 位），${who ? `等 ${who} 做完` : '等排在前面的先开'}${ahead ? `；前面还有 ${ahead}` : ''}。`);
        announced = true; lastPlace = place;
      }
      await wait(pollMs);
    }
  } finally { leaveQueue(); unhook(); }
}
// liveSlots with the test hooks the claim was given (dir, isAlive, readDir, startTimes), for the queue folder.
const liveSlots_ = io => options => liveSlots({ ...io, ...options });

export async function gateHeavy(label, { log = line => console.error(line), pollMs = 5_000, env = process.env, occupancy = true, screen = false, tree = treeOf(), beside = false } = {}) { // screen: this job opens test windows, so the sign must not say it needs no screen; tree, beside: presence-tree.mjs
  if (env[GATED_ENV] === '1') return () => {};
  if (occupancy && env.CLAUDE_HEAVY_IGNORE_OTHERS !== '1') {
    const tools = await occupancyHelpers();
    if (tools) await waitForOthers(() => { try { return readFileSync(tools.file, 'utf8'); } catch { return null; } }, { pollMs, log, label });
  }
  const slot = await claimHeavySlot(label, { log, pollMs, io: { tree, beside } });
  const unregister = occupancy ? await registerHeavyOccupancy(label, { log, screen }) : () => {};
  const release = () => { slot(); unregister(); };
  env[GATED_ENV] = '1';
  let present = readPresence().present;
  applyLimits([process.pid], present);
  if (present) log(`[我在用电脑] "${label}"：低优先级，只用 ${PRESENT_LIMITS.cores} 个核。`);
  const watch = setInterval(() => {
    const now = readPresence().present;
    if (now === present) return;
    present = now;
    applyLimits([process.pid], present, { tree: true });
    log(present ? `[我在用电脑] 你回来了："${label}" 降到低优先级、${PRESENT_LIMITS.cores} 个核。` : `[我在用电脑] 你不在："${label}" 放开。`);
  }, pollMs);
  watch.unref?.();
  let done = false;
  const finish = () => { if (done) return; done = true; clearInterval(watch); release(); };
  process.once('exit', finish);
  return finish;
}

/** `node scripts/dev/presence.mjs --tidy`: clear our stale lines on the sign now; prints what it removed. */
export async function tidyOccupancyFile({ file = null, lookup = undefined, now = Date.now(), log = console.log } = {}) {
  file ??= (await occupancyHelpers())?.file;
  if (!file) { log('[真机占用] 没有找到沟通桥的登记文件，什么都没动。'); return []; }
  let removed;
  try { removed = staleLines(readFileSync(file, 'utf8'), { lookup, now }); } catch { log('[真机占用] 读不到登记文件，什么都没动。'); return []; }
  if (removed.length) writeFileSync(file, withoutLines(readFileSync(file, 'utf8'), removed), 'utf8');
  log(removed.length ? `[真机占用] 清掉 ${removed.length} 条过期的登记：\n${removed.map(line => `  ${line}`).join('\n')}` : '[真机占用] 没有过期的登记，什么都没删。');
  return removed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--tidy')) await tidyOccupancyFile();

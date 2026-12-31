// A run that prints nothing for a long time is hung: end it, say where, and fail, instead of sitting there for ever.
// Used by test-all.mjs (2026-12-04, docs/claude/2026-12-04-soft-layer-batches-3-4-merge.md): a sub-agent's full suite hung inside one test
// file's native library and sat for two hours with no numbers. Node's own flags do not do this job here: `--test-timeout` fails the test but
// its process stays while a handle is alive, and `--test-force-exit` made two of this suite's files run out of memory.
import { spawnSync } from 'node:child_process';

/** Every process on this computer: [{ pid, parent, command, age, cpu }] (seconds since it started, seconds of processor used). Windows only (elsewhere, and on any error, an empty list). */
function processes() {
  if (process.platform !== 'win32') return [];
  try {
    const out = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $now = Get-Date; Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, CommandLine, @{ n = "Age"; e = { if ($_.CreationDate) { [int]($now - $_.CreationDate).TotalSeconds } } }, @{ n = "Cpu"; e = { [int](($_.KernelModeTime + $_.UserModeTime) / 1e7) } } | ConvertTo-Json -Compress'],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26, timeout: 30_000 });
    const rows = JSON.parse(out.stdout || '[]');
    return (Array.isArray(rows) ? rows : [rows]).map(row => ({ pid: row.ProcessId, parent: row.ParentProcessId, command: row.CommandLine ?? '', age: row.Age ?? undefined, cpu: row.Cpu ?? undefined }));
  } catch { return []; }
}

/**
 * The test files (x.test.ts, x.test.mjs) that processes under `pid` are running right now, each once, the oldest first with how long it has run:
 * the runner prints file by file, so one that does not end holds back every later one (2026-12-29: nineteen names, and no telling which). Best
 * effort: empty when it cannot tell.
 */
export function runningTestFiles(pid, all = processes()) {
  const under = new Set([pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const row of all) if (under.has(row.parent) && !under.has(row.pid)) { under.add(row.pid); grew = true; }
  }
  const files = new Map();
  for (const row of all) {
    if (!under.has(row.pid) || row.pid === pid) continue;
    const match = /([\w.\\/-]+\.test\.(?:ts|mjs))\s*"?\s*$/u.exec(row.command); // one file's process ends with its file; the runner's ends with a glob
    if (match && !((files.get(match[1])?.age ?? -1) >= (row.age ?? 0))) files.set(match[1], row);
  }
  return [...files].sort(([, a], [, b]) => (b.age ?? 0) - (a.age ?? 0)).map(([file, { age, cpu }]) => age === undefined ? file : `${file}（已跑 ${age} 秒，用了 ${cpu ?? 0} 秒处理器）`);
}

/** Ends a process and, on Windows, everything it started. Elsewhere only the process itself (its children are left: not tried on a Mac). */
export function killTree(pid) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
}

/**
 * Passes a child's output on and watches it: when it has printed nothing for `stallMs`, `stuck(pid)` is asked what was running and the whole
 * tree is ended. The child must have been started with its stdout and stderr piped.
 * Resolves when the child is gone: { code (1 when it was ended here), stalled, quietMs, lastLines, stuckFiles }.
 */
export function runWatched(child, { stallMs, checkMs = Math.max(50, Math.min(15_000, stallMs / 4)), out = process.stdout, err = process.stderr, kill = killTree, stuck = runningTestFiles, now = Date.now } = {}) {
  if (!(stallMs > 0)) throw new Error('runWatched needs stallMs');
  let last = now(), stalled = false, quietMs = 0, stuckFiles = [], rest = '';
  const lastLines = [];
  const pass = target => chunk => {
    last = now();
    target.write(chunk);
    const lines = (rest + String(chunk)).split(/\r?\n/u);
    rest = lines.pop() ?? '';
    for (const line of lines) if (line.trim()) { lastLines.push(line.length > 300 ? `${line.slice(0, 300)}…` : line); if (lastLines.length > 5) lastLines.shift(); }
  };
  child.stdout?.on('data', pass(out));
  child.stderr?.on('data', pass(err));
  const timer = setInterval(() => {
    if (stalled || now() - last <= stallMs) return;
    stalled = true; quietMs = now() - last;
    try { stuckFiles = stuck(child.pid); } catch { stuckFiles = []; }
    kill(child.pid);
  }, checkMs);
  return new Promise(resolve => {
    child.on('exit', (code, signal) => {
      clearInterval(timer);
      resolve({ code: stalled ? 1 : code ?? (signal ? 1 : 0), stalled, quietMs, lastLines, stuckFiles });
    });
  });
}

/** What to print when a run was ended for being quiet (the caller prints it). */
export function stallReport({ quietMs, lastLines, stuckFiles }) {
  const minutes = Math.round(quietMs / 60_000);
  return [
    `[卡死] ${minutes >= 1 ? `${minutes} 分钟` : `${Math.round(quietMs / 1000)} 秒`}没有任何输出，判定为卡死：已结束测试进程，这次算失败。`,
    stuckFiles.length ? `当时还在跑的测试文件（起得最早的在前，多半是它压着后面的输出）：${stuckFiles.join('、')}` : '没看出当时在跑哪个测试文件（只在 Windows 上能看）。',
    ...(lastLines.length ? ['最后几行输出：', ...lastLines.map(line => `  ${line}`)] : []),
  ].join('\n');
}

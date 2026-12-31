// The machine's nonpaged kernel pool before and after a big run (2026-12-21): one line, and a loud one when it grew by more than 300 MB.
// Why: Python opened through a folder link under AppData inside the Claude app leaked one kernel record per opened file; four days of it
// reached 56 GB and hung the machine. Nothing in our own runs said so while it happened. Windows only; no admin rights; a reading that takes
// longer than two seconds is given up (kernel-pool.ps1: one PowerShell start, no WMI, no compiler).
import { execFile } from 'node:child_process';
import path from 'node:path';

export const POOL_GROWTH_WARN_BYTES = 300 * 1024 * 1024;
/** Above this the pool is not normal any more (2 to 3 GB after a restart); a slow leak never reaches the growth limit in one run, the total shows it. */
export const POOL_HIGH_BYTES = 5 * 1024 ** 3;
export const POOL_READ_TIMEOUT_MS = 2_000;
const gb = bytes => `${(bytes / 1024 ** 3).toFixed(2)} GB`;
const mb = bytes => `${Math.round(bytes / 1024 ** 2)} MB`;

/** Bytes, or null (another system, no answer in time, an answer that is not a number). Never rejects. */
export function readKernelPool({ platform = process.platform, run = execFile, timeoutMs = POOL_READ_TIMEOUT_MS } = {}) {
  if (platform !== 'win32') return Promise.resolve(null);
  const program = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  return new Promise(resolve => {
    try {
      run(program, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, 'kernel-pool.ps1')],
        { windowsHide: true, timeout: timeoutMs, encoding: 'utf8' }, (error, stdout) => {
          const value = Number(String(stdout ?? '').trim());
          resolve(!error && Number.isFinite(value) && value > 0 ? value : null);
        });
    } catch { resolve(null); }
  });
}

/** Pure. { warn, text } for a run called `label`; text is null where there is nothing to say (not Windows). */
export function judgePool({ before, after, label, platform = process.platform }) {
  if (platform !== 'win32') return { warn: false, text: null };
  if (before === null || after === null) return { warn: false, text: `内核内存：没读到（${label}），这次没法比。` };
  const grown = after - before;
  const high = after > POOL_HIGH_BYTES ? `总量 ${gb(after)} 已经偏高（平常 2 到 3 GB），只有重启电脑才会还，请告诉用户。` : '';
  if (grown > POOL_GROWTH_WARN_BYTES) return { warn: true, text: [
    '!!!! 内核内存漏了 !!!!',
    `${label}期间 Windows 的内核内存（非分页池）涨了 ${mb(grown)}：${gb(before)} → ${gb(after)}。正常应该几乎不变，涨到几十 GB 会把电脑卡死，只有重启才会还。`,
    '先查这段时间谁在跑 python（经过 AppData 里的文件夹联接打开文件就会漏）：见 handbook/agent-brief.md 里「不要在 Claude 应用里跑 PATH 上的 python」那一条。', ...(high ? [high] : []),
  ].join('\n') };
  return { warn: false, text: `内核内存：${gb(before)} → ${gb(after)}（${label}前后${grown < 0 ? '少了' : '多了'} ${mb(Math.abs(grown))}）。${high}` };
}

/** Starts the "before" reading now (it runs beside the start of the work) and returns the function that reads again and prints. Never throws. */
export function watchKernelPool(label, { log = console.log, warn = console.error, read = readKernelPool, platform = process.platform } = {}) {
  const before = read();
  return async () => {
    const result = judgePool({ before: await before, after: await read(), label, platform });
    if (result.text) (result.warn ? warn : log)(result.text);
    return result;
  };
}

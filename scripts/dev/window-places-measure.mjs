// 知道你别的程序的窗口在哪: what the helper costs while it runs (processor time, memory). Prints counts and costs only, never a place.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/window-places-measure.mjs [seconds, default 60]
// `=` lines are seconds in which nothing moved; the reader is electron/senses/window-places/helper.ts, run exactly as the app runs it.
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { placesHelperScript, readPlacesLine } from '../../electron/senses/window-places/helper.ts';
const seconds = Number(process.argv[2]) || 60, shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const child = spawn(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(placesHelperScript(process.pid), 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
const began = performance.now(); let first = 0, lines = 0, same = 0, unknown = 0, most = 0, buffer = '';
child.stdout.setEncoding('utf8').on('data', chunk => {
  buffer += chunk;
  for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
    const read = readPlacesLine(buffer.slice(0, at)); buffer = buffer.slice(at + 1);
    first ||= performance.now() - began; lines++;
    if (read === 'same') same++; else if (read === 'unknown') unknown++; else if (read) most = Math.max(most, read.windows.length);
  }
});
const cost = () => execFileSync(shell, ['-NoProfile', '-Command', `$p = Get-Process -Id ${child.pid}; "$($p.TotalProcessorTime.TotalMilliseconds) $($p.WorkingSet64) $($p.PrivateMemorySize64)"`], { encoding: 'utf8' }).trim().split(' ').map(Number);
const wait = ms => new Promise(done => setTimeout(done, ms));
while (!first) await wait(100);
await wait(3000);
const a = cost(), t = performance.now(); await wait(seconds * 1000); const b = cost(), took = performance.now() - t;
console.log(JSON.stringify({ firstLineMs: Math.round(first), startCpuMs: Math.round(a[0]), cpuPercentOfOneCore: +((b[0] - a[0]) / took * 100).toFixed(3), cpuMsPerRead: +((b[0] - a[0]) / (took / 1000)).toFixed(2), workingSetMB: Math.round(b[1] / 1048576), privateMB: Math.round(b[2] / 1048576), lines, same, unknown, mostWindows: most }));
child.kill(); process.exit(0);

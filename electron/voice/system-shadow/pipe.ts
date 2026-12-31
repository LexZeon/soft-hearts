/**
 * I-286 step 4: one long-lived helper process with a way in (stdin) and a way out (stdout), started from a worker thread so the main
 * thread (the browser's UI thread: every mouse event passes it) never waits for Windows to create the process (802 ms measured for the
 * first PowerShell on 2026-11-23, electron/unbound/off-main-spawn.ts). electron/unbound/off-main-spawn.ts has no stdin; this is its sibling
 * for the system voice's shadow (./host.ts). stderr is ignored. One worker per pipe, `unref`'d: it never keeps the app from quitting, and the
 * helper ends by itself when its stdin closes.
 */
import { Worker } from 'node:worker_threads';

/** The part of the helper the shadow uses. */
export interface ShadowPipe {
  /** Lines from its stdout (UTF-8, without the newline), in order. */
  onLine(listener: (line: string) => void): void;
  /** Once, when it has ended (or could not start). */
  onExit(listener: () => void): void;
  write(line: string): void;
  kill(): void;
}
export type ShadowPipeSpawn = (command: string, args: readonly string[]) => ShadowPipe;

const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const { spawn } = require('node:child_process');
let child = null, ended = false;
const end = () => { if (ended) return; ended = true; parentPort.postMessage({ type: 'exit' }); };
try { child = spawn(String(workerData.command), (workerData.args || []).map(String), { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); }
catch { end(); }
if (child) {
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    if (buffer.length > workerData.maxLine) { buffer = ''; try { child.kill(); } catch {} return; }
    for (let at = buffer.indexOf('\\n'); at >= 0; at = buffer.indexOf('\\n')) { parentPort.postMessage({ type: 'line', line: buffer.slice(0, at).replace(/\\r$/, '') }); buffer = buffer.slice(at + 1); }
  });
  child.stdin.on('error', () => {});
  child.once('error', end);
  child.once('exit', end);
}
parentPort.on('message', message => {
  if (!child || ended || !message || typeof message !== 'object') return;
  if (message.type === 'write') { try { child.stdin.write(String(message.line) + '\\n'); } catch {} }
  else if (message.type === 'kill') { try { child.kill(); } catch {} }
});
`;

/** Starts `command` off the main thread; lines longer than `maxLine` characters end the helper (a shadow is a few MB at most). */
export function spawnShadowPipe(command: string, args: readonly string[], maxLine = 8 * 1024 * 1024): ShadowPipe {
  const lines: ((line: string) => void)[] = [], exits: (() => void)[] = [];
  let ended = false, worker: Worker | null = null;
  const finish = () => {
    if (ended) return;
    ended = true;
    for (const listener of exits) { try { listener(); } catch { /* its own */ } }
    const gone = worker; worker = null;
    void gone?.terminate().catch(() => 0);
  };
  try {
    worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { command, args: [...args], maxLine } });
    worker.unref();
    worker.on('message', (message: { type?: string; line?: string }) => {
      if (message?.type === 'line' && typeof message.line === 'string') for (const listener of lines) { try { listener(message.line); } catch { /* its own */ } }
      else if (message?.type === 'exit') finish();
    });
    worker.on('error', finish);
    worker.on('exit', finish);
  } catch { queueMicrotask(finish); }
  return {
    onLine: listener => { lines.push(listener); },
    onExit: listener => { if (ended) queueMicrotask(listener); else exits.push(listener); },
    write: line => { if (!ended) worker?.postMessage({ type: 'write', line }); },
    kill: () => { if (!ended) worker?.postMessage({ type: 'kill' }); },
  };
}

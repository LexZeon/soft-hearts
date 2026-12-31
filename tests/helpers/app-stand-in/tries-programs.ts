// Under the stand-ins, asks where the chat's program is and then tries to start a program in each way the app has (tests/app-stand-in-programs.test.ts). The "program" is node
// itself writing a marker file, so a hole in the guard shows as that file and nothing else happens.
import { refusedPrograms } from './boot';
import { execFile, execFileSync, execSync, spawn, spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';

const [mode, marker] = process.argv.slice(2) as [string, string];
if (mode === 'ask') {
  await import('../../../electron/brain/claude'); // what main.ts gets: the stand-in, which loads the real module too
  const { chatLaunch } = await import('../../../electron/brain/chat-slot/launch');
  process.stdout.write(`ASKED ${JSON.stringify((await chatLaunch()).program)}\n`);
  process.exit(0);
}
const code = marker ? `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran')` : '0';
const settled = (child: { on(event: string, listener: () => void): unknown }) => new Promise<void>(done => { child.on('error', done); child.on('close', done); });
const quiet = (run: () => unknown) => { try { run(); } catch { /* "not found" is what the app is told */ } };
await settled(spawn(process.execPath, ['-e', code, 'spawn']));
spawnSync(process.execPath, ['-e', code, 'spawnSync']);
quiet(() => execFileSync(process.execPath, ['-e', code, 'execFileSync']));
await new Promise<void>(done => { execFile(process.execPath, ['-e', code, 'execFile'], () => done()); });
quiet(() => execSync(`"${process.execPath}" -e 0`));
// The app starts its processes from eval workers (electron/brain/claude-launch/off-main.ts): the guard goes in with them.
await new Promise<void>(done => {
  const worker = new Worker(`const { parentPort, workerData } = require('node:worker_threads');
    const child = require('node:child_process').spawn(workerData.program, ['-e', workerData.code, 'worker']);
    child.on('error', () => parentPort.postMessage(1)); child.on('close', () => parentPort.postMessage(1));`, { eval: true, workerData: { program: process.execPath, code } });
  worker.once('message', () => { void worker.terminate().then(() => done()); });
});
process.stdout.write(`TRIED ${JSON.stringify(refusedPrograms())}\n`);

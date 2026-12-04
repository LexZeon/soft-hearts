// When may a script replace one of the app's IPC handlers? After the app has started: while it starts, a layer of shells sits on `ipcMain.handle`
// (electron/wiring/ipc-wiring.ts openIpcShells .. closeIpcShells). A stand-in put in before that takes the shell's place, the app's own registration then
// throws ("Attempted to register a second handler ...") and the start fails with a dialog that blocks the main process: the script hangs with an empty window.
import { setTimeout as sleep } from 'node:timers/promises';

/** True in the main process while something stands on `ipcMain.handle` (the shells, and the agent channel's recorder on top of them). Electron's own function names this error; the app's do not. */
export const shellsOpenInMain = ({ ipcMain }) => !String(ipcMain.handle).includes('Expected handler to be a function');

/** Call after firstWindow(). Resolves when the app has registered its last handler. */
export async function waitForAppStarted(instance, { timeout = 60_000 } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (!(await instance.evaluate(shellsOpenInMain))) return;
    await sleep(100);
  }
  throw new Error('The app did not finish starting (its IPC shells are still open)');
}

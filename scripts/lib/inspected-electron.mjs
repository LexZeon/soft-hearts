// Starts an Electron program and talks to its MAIN process only, through Node's inspector (--inspect). No Playwright and no
// --remote-debugging-port: Playwright attaches to every page and emulates focus there, and a page it is attached to draws in states where the
// user's does not (2026-12-01: a window hidden before it was ever shown; docs/claude/2026-12-01-emoji-not-shown.md). For checks of what the user
// really sees of hidden and just shown windows. Importing this module starts nothing.
import { spawn } from 'node:child_process';
import { killOwnElectron } from './electron-cleanup.mjs';

const START_MS = 20_000;

export async function startInspected(executable, args, { env, cwd }) {
  const child = spawn(executable, ['--inspect=0', ...args], { cwd, env, stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    let text = '';
    const url = await new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(Error('the inspector did not answer')), START_MS);
      child.stderr.on('data', data => { if (text.length > 20_000) return; text += data; const found = /ws:\/\/127\.0\.0\.1:\d+\/[\w-]+/.exec(text); if (found) { clearTimeout(late); resolve(found[0]); } });
      child.once('exit', code => { clearTimeout(late); reject(Error(`it ended at once (${code}): ${text.slice(-400)}`)); });
    });
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(Error('the inspector refused')); });
    let serial = 0; const waiting = new Map();
    socket.onmessage = event => { const message = JSON.parse(event.data); waiting.get(message.id)?.(message); waiting.delete(message.id); };
    const call = (method, params) => new Promise(resolve => { const id = ++serial; waiting.set(id, resolve); socket.send(JSON.stringify({ id, method, params })); });
    await call('Runtime.enable', {});
    /** Like Playwright's electronApp.evaluate: `work(electron, argument)` in the main process; the answer as JSON. */
    const evaluate = async (work, argument) => {
      const answer = await call('Runtime.evaluate', { awaitPromise: true, returnByValue: true, includeCommandLineAPI: true,
        expression: `(async()=>{const electron=process.getBuiltinModule('node:module').createRequire(process.execPath)('electron');return JSON.stringify(await (${work})(electron,${JSON.stringify(argument ?? null)}))})()` });
      const failure = answer.result?.exceptionDetails ?? answer.error;
      if (failure) throw Error(failure.exception?.description ?? JSON.stringify(failure));
      const value = answer.result?.result?.value;
      return value === undefined ? undefined : JSON.parse(value);
    };
    // Node answers before it has started itself: the first questions then fail.
    for (let tries = 0; ; tries++) { try { await evaluate('({ app }) => app.isReady()'); break; } catch (error) { if (tries >= 40) throw error; await new Promise(resolve => setTimeout(resolve, 150)); } }
    /** Asks it to quit, waits, then ends its own tree if it is still there. A process with the inspector attached waits for it at its end. */
    const close = async (milliseconds = 10_000) => {
      const gone = child.exitCode !== null ? Promise.resolve() : new Promise(resolve => child.once('exit', resolve));
      if (child.exitCode === null) await Promise.race([evaluate('({ app }) => { app.quit(); }').catch(() => {}), new Promise(resolve => setTimeout(resolve, 1_000))]);
      try { socket.close(); } catch { /* already */ }
      await Promise.race([gone, new Promise(resolve => setTimeout(resolve, milliseconds))]);
      const killed = child.exitCode === null && child.signalCode === null;
      if (killed) killOwnElectron(child);
      return { killed };
    };
    return { child, evaluate, close };
  } catch (error) { killOwnElectron(child); throw error; }
}

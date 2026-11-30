#!/usr/bin/env node
// soft hearts deep: is the user's DeepSeek Harness signed in? Asked the way the app itself asks (scripts/setup.ps1 runs this at the end
// of the one-line install): start `dsh --profile acp --patch chat-only.yml` with the app's chat-only patch in a throw-away folder,
// `initialize`, `session/new`, one `session/set_config_option` (thinking off, the setting the app makes on every session), read which
// routes the answers offer, close the session, stop, and remove the folder once the process has really ended. No prompt is sent (no model
// call), no API key is passed, and Harness's own files (its login, ~/.dsh) are never read or written by this script: Harness reads its own
// sign-in. (Harness itself rewrites its composed acp profile, ~/.dsh/profiles/acp/cordis.yml, whenever an acp process starts.)
//
// Why the second request: Harness lists the account route only once it has fetched the account's models, and a process's first
// session/new does not wait for that (measured 2026-11-28: the first answer offered only the official route; the next answer, about
// 0.4 s later, the account route too). The official route is listed whether or not an API key is saved in Harness, so it says nothing
// about a key: only a model call could tell, and this check makes none.
//
//   node scripts/editions/deep/harness-signed-in.mjs <path to dsh or dsh.cmd>
// prints one word: account (signed in to a DeepSeek account) | no-account (not signed in: only the official route, which works only if
// an API key is saved in Harness itself) | none (no route at all) | unknown
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARGS = ['--profile', 'acp', '--patch', 'chat-only.yml'];
const UNSAFE_IN_PATH = /["%^&|<>!\r\n]/;

/** The providers one answer's config options offer (the same reading as the app's routing.ts). Pure. */
function providersIn(configOptions) {
  const model = Array.isArray(configOptions) ? configOptions.find(option => option && option.id === 'model') : null;
  if (!model) return null;
  const values = [];
  const walk = list => { if (Array.isArray(list)) for (const item of list) { if (item && Array.isArray(item.options)) walk(item.options); else if (item && typeof item.value === 'string') values.push(item.value); } };
  walk(model.options);
  return new Set(values.map(value => { try { const pair = JSON.parse(value); return Array.isArray(pair) ? pair[0] : null; } catch { return null; } }));
}

/** The answer from every config option list Harness gave (session/new's, then the later ones). Pure. */
export function signedInFrom(...lists) {
  const seen = lists.map(providersIn).filter(Boolean);
  if (!seen.length) return 'unknown';
  if (seen.some(providers => providers.has('deepseek-account'))) return 'account';
  return seen.some(providers => providers.has('deepseek-official')) ? 'no-account' : 'none';
}

function start(program, cwd, env) {
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(program)) {
    if (UNSAFE_IN_PATH.test(program)) throw new Error('unsafe path');
    return spawn(env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${program}" ${ARGS.join(' ')}"`], { cwd, env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['pipe', 'pipe', 'ignore'] });
  }
  return spawn(program, ARGS, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
}

// A held timer: the clean-up waits on it with nothing else keeping the process alive (an unref'd one let it exit mid-wait, with no word).
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
/** Resolves when `child` has exited (or at once if it has), or after `ms`. */
const exitOf = (child, ms) => new Promise(resolve => {
  if (child.exitCode !== null || child.signalCode !== null) { resolve(true); return; }
  const timer = setTimeout(() => resolve(false), ms); timer.unref();
  child.once('exit', () => { clearTimeout(timer); resolve(true); });
});

/** Asks Harness; never throws. `work` is the throw-away folder (made here when not given). */
export async function harnessSignedIn(program, { work = null, timeoutMs = 45_000 } = {}) {
  if (!program) return 'unknown';
  const folder = work ?? mkdtempSync(path.join(os.tmpdir(), 'sh-deep-signin-'));
  let child = null;
  try {
    copyFileSync(path.join(HERE, 'harness', 'chat-only.yml'), path.join(folder, 'chat-only.yml'));
    copyFileSync(path.join(HERE, 'harness', 'soft-hearts-chat.mjs'), path.join(folder, 'soft-hearts-chat.mjs'));
    const env = { ...process.env, SH_SESSIONS: path.join(folder, 'sessions'), SH_STORAGES: path.join(folder, 'storages'), SH_ATTACHMENTS: path.join(folder, 'attachments'),
      SH_PERSONAS: path.join(folder, 'personas'), SH_FRAME: '', NO_COLOR: '1' };
    delete env.DEEPSEEK_API_KEY; delete env.DSH_PERMISSION_MODE; delete env.ELECTRON_RUN_AS_NODE;
    child = start(program, folder, env);
    let id = 0, buffer = '';
    const pending = new Map();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at).trim(); buffer = buffer.slice(at + 1);
        let message; try { message = JSON.parse(line); } catch { continue; }
        if (message.id != null && message.method) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'not offered' } }) + '\n'); continue; }
        const entry = pending.get(message.id); if (!entry) continue; pending.delete(message.id);
        if (message.error) entry.reject(new Error(String(message.error.message))); else entry.resolve(message.result);
      }
    });
    child.stdin.on('error', () => { /* gone */ });
    const request = (method, params) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs).unref());
    const exited = new Promise((_, reject) => child.on('exit', () => reject(new Error('exited'))));
    exited.catch(() => {});
    await Promise.race([request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }), timeout, exited]);
    const root = process.platform === 'win32' ? `${/^[A-Za-z]:$/.test(process.env.SystemDrive ?? '') ? process.env.SystemDrive : 'C:'}\\` : '/';
    const created = await Promise.race([request('session/new', { cwd: root, mcpServers: [] }), timeout, exited]);
    let later = null;
    if (created?.sessionId) {
      later = await Promise.race([request('session/set_config_option', { sessionId: created.sessionId, configId: 'reasoning_effort', value: 'off' }).catch(() => null), timeout, exited]).catch(() => null);
      await Promise.race([request('session/close', { sessionId: created.sessionId }).catch(() => {}), pause(2000)]);
    }
    return signedInFrom(created?.configOptions, later?.configOptions);
  } catch { return 'unknown'; }
  finally {
    if (child) {
      try { child.stdin.end(); } catch { /* gone */ }
      if (process.platform === 'win32' && child.pid && child.exitCode === null) {
        try { const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); await exitOf(killer, 5_000); } catch { /* gone */ }
      } else if (child.exitCode === null) { try { child.kill(); } catch { /* gone */ } }
      // The folder goes only once Harness has really ended (it keeps files open there while it runs).
      await exitOf(child, 5_000);
    }
    // cmd.exe ends first; DeepSeek Harness.exe (its child, ended by the same taskkill /T) can hold the folder for a few seconds more
    // (seen on 2026-11-28): try again until it lets go, for up to 15 seconds.
    if (!work) {
      for (let tries = 0; tries < 60 && existsSync(folder); tries++) {
        try { rmSync(folder, { recursive: true, force: true }); } catch { await pause(250); }
      }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  harnessSignedIn(process.argv[2]).then(word => { process.stdout.write(word + '\n'); process.exitCode = 0; });
}

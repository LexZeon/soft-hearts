#!/usr/bin/env node
// soft hearts deep: the pretrial's chat stand-in (./smoke-stand-in.mjs `pretrial`; scripts/pretrial/edition-fake.mjs). The fake DeepSeek
// Harness of ./fake-dsh.mjs (ACP over stdio, the plugin's stderr lines), except that every turn is relayed over the pipe named in
// <log folder>/relay.json to the pretrial runner (scripts/lib/claude-smoke-fixture.mjs), which streams that run's synthetic reply back,
// in fake-claude-relay.mjs's runner protocol:
//   to the runner: hello { spawn, pid, argvOk, model, systemPrompt, cwdEmpty }, turn { seq, text, images }, cancel { seq, reason };
//   from the runner: delta { seq, text }, done { seq }, fail { seq, message }.
// Harness keeps one process for many sessions and her persona is per session, so a hello goes before each session's first turn, with
// that session's model and persona (what the runner shows a scenario as the turn's system prompt). Started only by the pretrial's
// interposer in place of the inert placeholder DSH_PATH names: node fake-dsh-relay.mjs --fake-dsh-relay <dir>/spawn-<n>.jsonl <args>.
// No network, no account, no files except its own log and what fake-dsh.mjs writes into the app's own folders.
import { readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKE_DSH_DUMP, runFakeHarnessProgram } from './fake-dsh.mjs';

export const FAKE_DSH_RELAY_MARKER = '--fake-dsh-relay';
const RELAY_FILE = 'relay.json';

/** The relay's answer to turns, over one runner connection. `relay(message)` writes to the runner; `fromRunner` is fed its messages. */
export function createDshRelay({ relay, spawn, pid }) {
  const turns = new Map();
  const greeted = new Set();
  let seq = 0, runnerGone = false;
  const respond = async turn => {
    const mine = ++seq;
    const images = turn.blocks.filter(block => block?.type === 'image' && typeof block.data === 'string').map(block => ({ mediaType: String(block.mimeType), data: block.data }));
    turn.log({ event: 'user', seq: turn.seq, sessionId: turn.sessionId, parsed: null, promptLength: turn.text.length, imageCount: images.length });
    if (runnerGone) { turn.fail('fake dsh relay: the pretrial runner is gone'); return; }
    if (!greeted.has(turn.sessionId)) {
      greeted.add(turn.sessionId);
      let model = null;
      try { const pair = JSON.parse(String(turn.session.model)); model = Array.isArray(pair) ? String(pair[1]) : null; } catch { model = null; }
      relay({ type: 'hello', spawn, pid, argvOk: turn.argvOk, reason: turn.argvOk ? null : 'not the arguments the app starts Harness with', model, systemPrompt: turn.persona ?? '', cwdEmpty: turn.cwdEmpty });
    }
    let text = '';
    const finished = new Promise(resolve => {
      turns.set(mine, {
        delta(value) { text += value; turn.piece(value); },
        done() { turn.whole(text); turn.done(); turn.log({ event: 'reply', seq: turn.seq }); resolve(); },
        fail(message) { turn.log({ event: 'fail', seq: turn.seq }); turn.fail(message); resolve(); },
      });
      void turn.waitCancel().then(() => { if (!turns.has(mine)) return; relay({ type: 'cancel', seq: mine, reason: 'interrupt' }); turns.delete(mine); turn.done('cancelled'); resolve(); });
    });
    relay({ type: 'turn', seq: mine, text: turn.text, images });
    await finished;
    turns.delete(mine);
  };
  return {
    respond,
    fromRunner(message) {
      const open = turns.get(message?.seq);
      if (!open) return;
      if (message.type === 'delta' && typeof message.text === 'string' && message.text) open.delta(message.text);
      else if (message.type === 'done') { turns.delete(message.seq); open.done(); }
      else if (message.type === 'fail') { turns.delete(message.seq); open.fail(typeof message.message === 'string' && message.message ? message.message.slice(0, 2000) : 'fake dsh relay: synthetic failure'); }
    },
    runnerClosed() {
      runnerGone = true;
      for (const [key, open] of [...turns]) { turns.delete(key); open.fail('fake dsh relay: the pretrial runner is gone'); }
    },
  };
}

function main() {
  const argv = process.argv.slice(2);
  const logFile = argv[1] ?? '';
  const name = path.basename(logFile);
  const spawn = /^spawn-(\d{1,3})\.jsonl$/.test(name) ? parseInt(name.slice(6), 10) : -1;
  // The app's tree check before a start (--dump-config) prints a tree and ends: nothing to relay, so the runner never sees it.
  if (argv.includes(FAKE_DSH_DUMP)) { runFakeHarnessProgram({ marker: FAKE_DSH_RELAY_MARKER, argv, respond: () => async () => {} }); return; }
  const { pipe } = JSON.parse(readFileSync(path.join(path.dirname(logFile), RELAY_FILE), 'utf8'));
  const socket = net.createConnection(pipe);
  socket.setEncoding('utf8');
  const fake = createDshRelay({ relay: message => { if (!socket.destroyed) socket.write(JSON.stringify(message) + '\n'); }, spawn, pid: process.pid });
  let fromRunner = '';
  socket.on('data', chunk => {
    fromRunner += chunk;
    let at;
    while ((at = fromRunner.indexOf('\n')) >= 0) {
      const line = fromRunner.slice(0, at); fromRunner = fromRunner.slice(at + 1);
      try { fake.fromRunner(JSON.parse(line)); } catch { /* not JSON */ }
    }
  });
  socket.on('error', () => {});
  socket.on('close', () => fake.runnerClosed());
  runFakeHarnessProgram({ marker: FAKE_DSH_RELAY_MARKER, argv, respond: () => fake.respond });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

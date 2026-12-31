// 「清空原文」 reaches what is already on its way (docs/claude/2026-12-27-promises.md, second round): a request of the small model or of her added line that
// still waits for its turn to start is not sent afterwards, not on a retry either; and the page says "cleared" only once the file is. Made-up words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { streamClaude } from '../electron/brain/claude';
import { ClaudeStartGate, type ClaudeGatePass } from '../electron/brain/claude-start-gate';
import { resetChatModelFallback } from '../electron/brain/chat-model-fallback';
import { createSenseRouter } from '../electron/senses/sense-router/wiring';
import { ListenTogether, registerListenTogetherIpc } from '../electron/senses/listen-together/host';
import { ListenStore } from '../electron/senses/listen-together/store';
import { ListenKindHost } from '../shared/senses/listen-kind';
import type { ListenTogetherView } from '../shared/senses/listen-together';
import { until } from './helpers/until';
import { watchRun } from './helpers/watch-together-run';
import { senseAskWithClaude, senseLineWithClaude } from '../electron/senses/sense-router/model';

const LINE = '灯塔里的油撑不到天亮了', FACT = '台词说灯塔的油快没了';

/** A stand-in for the program: writes down what it was given, then refuses the model the way the real one does (so the app tries once more). */
async function program() {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'soft-clear-')), script = path.join(folder, 'fake.mjs'), given = path.join(folder, 'given.txt');
  await writeFile(given, '');
  await writeFile(script, `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(given)}, fs.readFileSync(0, 'utf8') + '\\n===\\n');
process.stderr.write("There's an issue with the selected model (opus). It may not exist or you may not have access to it."); process.exitCode = 1;`);
  const times = async () => (await readFile(given, 'utf8')).split('===').length - 1;
  return { script, times, text: () => readFile(given, 'utf8'), end: () => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) };
}

for (const what of ['look', 'line'] as const) for (const block of ['first', 'retry', 'never'] as const) test(`${what}: cleared while its request waits to start (${block}): the words are not sent`, async () => {
  resetChatModelFallback();
  const run = await watchRun({ on: false }), p = await program(); let round = 0, entered = 0, asked = 0, ended = 0;
  const gate = new ClaudeStartGate(), enter = gate.enter.bind(gate);
  let held: ((pass: ClaudeGatePass) => void) | null = null;
  const pass = { holding: false, answered() {}, failed() {}, release() {}, renew() {} };
  gate.enter = options => (++entered === (block === 'first' ? 1 : 2) && block !== 'never') ? new Promise((resolve, reject) => { held = resolve; options?.signal?.addEventListener('abort', () => reject(new Error('stopped'))); }) : (void enter, Promise.resolve(pass));
  const stream = (task: Parameters<typeof streamClaude>[0], signal: AbortSignal, emit: Parameters<typeof streamClaude>[2]) => { asked++; return streamClaude({ ...task, model: '' }, signal, emit, process.execPath, [p.script], { gate, quietFolder: '', firstResponseTimeoutMs: 180_000 }).finally(() => { ended++; }); };
  const router = createSenseRouter({ enabled: () => true, on: () => ({ camera: false, screen: false, transcript: true }), identity: () => 'i', conversation: () => 'c', capture: async () => null,
    // no-pet-ok: the port's own name
    heard: () => LINE, heardRound: () => round, character: () => ({ id: 'gene', persona: 'P', language: '' }), mood: () => '', free: () => true, speechStyle: () => {}, archive: async () => {}, send: () => true, chatModel: () => '', petSender: () => null, log: () => {},
    ports: { ask: (prompt, system, images, signal) => system.includes('感知判定员') ? Promise.resolve('{"senses":["transcript"]}') : what === 'look' ? senseAskWithClaude(prompt, system, images, signal, stream) : Promise.resolve(FACT),
    line: (prompt, signal) => senseLineWithClaude(prompt, '', signal, stream) } });
  try {
    router.host.userTurn('m', '他们刚才说什么', { merged: false, join: 'line', scope: '' }); router.firstChar('m'); await new Promise(resolve => setTimeout(resolve, 20)); router.replyDone('m', true, '嗯');
    if (block === 'never') { await until(() => entered === 2); let n = 0; while (n < 2) { n = await p.times(); await new Promise(resolve => setTimeout(resolve, 20)); } assert.ok((await p.text()).includes(what === 'look' ? LINE : FACT), 'fixture: both tries carry the words'); return; }
    await until(() => held !== null);
    assert.equal(await p.times(), block === 'first' ? 0 : 1);
    round++; run.listen.clearRaw();
    held!(pass); await until(() => ended === asked, 'the held request is over, sent or not');
    assert.equal(await p.times(), block === 'first' ? 0 : 1, 'nothing more was sent');
  } finally { router.dispose(); resetChatModelFallback(); await p.end(); await run.end(); }
});

/** The real file, store and panel; the disk can be made to refuse. */
test('the page says "cleared" only once the file is: a disk that refuses is told, the button stays, a second click clears it', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'soft-clear-disk-')), file = path.join(folder, 'listen-together.json');
  let refuse = false, clock = 2_000_000_000_000;
  const store = () => new ListenStore(folder, { now: () => clock, writeFile: async (target, text) => { if (refuse) throw new Error('EACCES'); await writeFile(target, text); } });
  const kinds = new ListenKindHost(), deps = { directory: folder, kinds, characterId: () => 'gene', listening: () => true, quick: async () => '', now: () => clock, nowPlaying: false as const };
  const listen = new ListenTogether(deps, store()), handlers = new Map<string, (...args: unknown[]) => unknown>();
  try {
    await listen.load(); kinds.set({ kind: 'show', confidence: 1, since: clock, revision: 1 }); listen.core.tick();
    listen.core.accept({ at: clock, end: clock + 1_000, text: LINE, language: 'zh' }); clock += 60_000; listen.core.tick(); await listen.core.flush();
    assert.ok((await readFile(file, 'utf8')).includes(LINE), 'fixture: saved');
    registerListenTogetherIpc((method, run) => { handlers.set(method, run); }, () => listen);
    const click = async () => handlers.get('clearListenRaw')!() as Promise<ListenTogetherView>, open = () => handlers.get('getListenTogetherView')!() as ListenTogetherView;
    refuse = true;
    await assert.rejects(click, /没清掉.*再点一次/u);
    assert.equal(open().raw.left, true, 'a page opened now still offers it');
    const again = new ListenTogether(deps, store()); await again.load(); assert.equal(again.view().raw.segments, 1, 'fixture: a restart would bring it back'); await again.dispose();
    refuse = false;
    const cleared = await click();
    assert.deepEqual([cleared.raw.segments, cleared.raw.left], [0, undefined]);
    assert.ok(!(await readFile(file, 'utf8')).includes(LINE));
  } finally { await listen.dispose(); await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
});

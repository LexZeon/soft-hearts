// c643-3 and c643-19 (docs/claude/2026-12-25-audit-c642-643-quit.md), through the app's own quit wiring (electron/wiring/quit-wiring.ts, real) over real
// stores in a temporary folder; only Electron and the two wiring files it reads are stand-ins.
// - Windows ends the session: the process is gone when the 'session-end' listeners return, so what counts is what the disk holds after the promise
//   continuations and before any turn of the event loop.
// - A flush step the disk never answers does not hold the quit, nor the stores after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { lastWrites } from '../electron/foundation/at-once';
import { AssetRegistry } from '../electron/foundation/assets';
import { MutationQueue } from '../electron/foundation/mutation-queue';
import { JournalWriter } from '../electron/memory/journal/writer';
import { SettingsStore } from '../electron/settings/settings';

type Listener = (event: { preventDefault(): void; defaultPrevented: boolean }) => void;
const world = { quit: [] as Listener[], onQuit: [] as (() => void)[], quits: 0 };
Object.assign(globalThis, { quitTestWorld: world });
const stand = (source: string) => 'data:text/javascript,' + encodeURIComponent(source);
const STAND_INS: readonly (readonly [string, string])[] = [
  ['/electron/wiring/brain-wiring.ts', stand('export const companion = {};')],
  ['/electron/wiring/parts-wiring.ts', stand('export const stepAs = step => step;')],
];
const ELECTRON = stand(`const w = globalThis.quitTestWorld;
export const app = { on: (event, run) => { if (event === 'before-quit') w.quit.push(run); }, once: (event, run) => { if (event === 'quit') w.onQuit.push(run); }, quit: () => { w.quits++; } };
export const BrowserWindow = { getAllWindows: () => [] };`);
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'electron') return { url: ELECTRON, shortCircuit: true };
  const resolved = next(specifier, context), stood = STAND_INS.find(([file]) => resolved.url.endsWith(file));
  return stood ? { url: stood[1], shortCircuit: true } : resolved;
} });
const quitWiring = await import('../electron/wiring/quit-wiring');

const { holdForFlush, wireQuit, wireSessionEnd } = quitWiring;
const beforeQuit = () => { const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; world.quit.at(-1)!(event); return event.defaultPrevented; };

test('a flush step the disk never answers: the stores after it are still written, the app quits within 15 s, and does not wait for the disk again on its way out', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const said: unknown[] = [], ran: string[] = [];
  t.mock.method(console, 'error', (line: unknown) => { said.push(line); });
  wireQuit([holdForFlush], [() => { ran.push('chats'); }, () => new Promise<void>(() => {}), () => { ran.push('stores'); }]);
  assert.equal(beforeQuit(), true, 'held for the flush');
  const turn = () => new Promise(resolve => { setImmediate(resolve); });
  let waited = 0;
  for (; !world.quits && waited < 60_000; waited += 500) { await turn(); await turn(); t.mock.timers.tick(500); }
  await turn();
  assert.equal(world.quits, 1, 'the app quits');
  // 6 s for the stuck step, then at most 15 s in all; the test's clock moves only the timers, so the two add up here.
  assert.ok(waited <= 21_500, `within the limits (${waited} ms)`);
  assert.deepEqual(ran, ['chats', 'stores']);
  assert.equal(world.onQuit.length, 1, 'the process is ended by itself: Node waits for a stuck file without a limit');
  assert.equal(beforeQuit(), false, 'and nothing holds the second before-quit');
});

test('a write no step waits for that takes a few seconds on a busy disk: the quit waits for it in the same 15 s, and does not cut it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const again = await import('../electron/wiring/quit-wiring.ts?again' as string) as typeof quitWiring;
  const before = { quits: world.quits, kills: world.onQuit.length };
  let done = false;
  again.wireQuit([again.holdForFlush], [() => { void lastWrites.run(() => new Promise<void>(resolve => { setTimeout(() => { done = true; resolve(); }, 3_000); }), () => {}); }]);
  assert.equal(beforeQuit(), true);
  const turn = () => new Promise(resolve => { setImmediate(resolve); });
  for (let waited = 0; world.quits === before.quits && waited < 60_000; waited += 500) { await turn(); await turn(); t.mock.timers.tick(500); }
  assert.deepEqual([done, world.quits - before.quits, world.onQuit.length - before.kills], [true, 1, 0]);
});

test('Windows ends the session: the last line, her mood, a setting just changed and the stop are on the disk when the listeners are done', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-session-end-'));
  const her = new CompanionService(directory, () => {});
  try {
    const provider = { kind: 'claude' as const, baseUrl: 'https://session-end.invalid/v1', model: 'fixture' };
    await her.load(); await her.context('gene', provider, '原创测试角色');
    const store = new SettingsStore(directory, { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' }, new AssetRegistry());
    await store.load();
    const journal = new JournalWriter({ directory: () => path.join(directory, 'journal'), enabled: () => true });
    journal.record({ type: 'journal', characterId: null, event: 'on' }); await journal.flush();
    const changes = new MutationQueue();
    wireQuit([], [() => changes.idle(), () => her.flush(), () => journal.flush()]);
    let end: (() => void) | undefined, told = 0;
    const windows = [{ on: (event: string, run: () => void) => { assert.equal(event, 'session-end'); end ??= run; } }, { on: () => {} }];
    wireSessionEnd(windows as never, () => { told++; journal.record({ type: 'app', characterId: null, event: 'quit', version: '9.9.9', commit: null, cause: 'session-end' }); });

    const turn = await her.begin('one', '你好', '原创测试角色', () => {});
    turn.push('delta', '我在。'); // she is in the middle of her answer
    const rate = store.current.voice.rate === 1.25 ? 1.5 : 1.25;
    // The save waits behind another change, and that one behind a write.
    void changes.run(() => store.update(now => ({ ...now, voice: { ...now.voice, volume: 0.31 } })));
    void changes.run(() => store.update(now => ({ ...now, voice: { ...now.voice, rate } })));
    const before = readFileSync(path.join(directory, 'memories.jsonl'), 'utf8');

    const disk = await new Promise<{ settings: { voice: { rate: number; volume: number } }; memories: string; mood: string; journal: string }>((resolve, reject) => {
      setImmediate(() => {
        end!(); end!();
        // Every continuation the listeners left has run when this does; no turn of the event loop in between.
        queueMicrotask(() => process.nextTick(() => { try {
          const read = (...file: string[]) => existsSync(path.join(directory, ...file)) ? readFileSync(path.join(directory, ...file), 'utf8') : ''; // not there: the assertions say so
          resolve({ settings: JSON.parse(read('settings.json') || '{"voice":{}}'), memories: read('memories.jsonl'), mood: read('mood-state.json'),
            journal: readdirSync(path.join(directory, 'journal')).map(name => read('journal', name)).join('') });
        } catch (error) { reject(error as Error); } }));
      });
    });
    assert.deepEqual([disk.settings.voice.rate, disk.settings.voice.volume], [rate, 0.31]);
    assert.ok(disk.memories.startsWith(before) && disk.memories.includes('你好') && disk.memories.includes('我在。'), 'what was said, by both');
    assert.ok(disk.memories.endsWith('\n') && disk.memories.trimEnd().split('\n').every(line => JSON.parse(line)), 'whole lines');
    assert.match(disk.memories, /"type":"finish"[^\n]*"status":"(?:stopped|interrupted)"|"status":"(?:stopped|interrupted)"[^\n]*"type":"finish"/, 'her answer is closed where it stood');
    assert.ok(disk.mood && JSON.parse(disk.mood).profiles.length, 'her mood');
    assert.match(disk.journal, /"event":"quit"/);
    assert.equal(told, 1, 'every window hears it; once is enough');
    assert.equal(quitWiring.exiting, true);
  } finally { await her.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});

test('a change that never comes back (a call still running) does not keep her mood from the disk when the session ends', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-session-end-'));
  const her = new CompanionService(directory, () => {});
  try {
    await her.load(); await her.context('gene', { kind: 'claude', baseUrl: 'https://session-end.invalid/v1', model: 'fixture' }, '原创测试角色');
    void her.forgetCurrentMemories(() => new Promise(() => {}));
    await new Promise(resolve => { setImmediate(resolve); });
    await rm(path.join(directory, 'mood-state.json'), { force: true });
    lastWrites.begin();
    void her.flush();
    await new Promise<void>(resolve => { queueMicrotask(() => process.nextTick(resolve)); });
    assert.ok(readdirSync(directory).includes('mood-state.json'));
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});

// c648 (quit), through the app's own wiring:
// - 648-5, the host's half: a change a page sends as its window is closed arrives after every store was flushed; 'will-quit' is held until it
//   is on the disk (electron/wiring/quit-wiring.ts wireLastSave), never past what the whole quit may wait.
// - 648-1: a card switch still waiting for her line is dropped by the quit (electron/wiring/cards-wiring.ts dropWaitingSwitch).
// Only Electron and the two wiring files quit-wiring reads are stand-ins; the store and the files are real, in a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { CharacterSwitchGate } from '../electron/cards/character-switch';
import { lastWrites } from '../electron/foundation/at-once';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { MutationQueue } from '../electron/foundation/mutation-queue';
import { wiringFunction, wiringSources } from './helpers/wiring-source';
import { until } from './helpers/until';

type Listener = (event: { preventDefault(): void }) => void;
const world = { on: {} as Record<string, Listener[]>, exits: 0, quits: 0 };
Object.assign(globalThis, { lateSaveWorld: world });
const stand = (source: string) => 'data:text/javascript,' + encodeURIComponent(source);
const STAND_INS: readonly (readonly [string, string])[] = [
  ['/electron/wiring/brain-wiring.ts', stand('export const companion = {};')],
  ['/electron/wiring/parts-wiring.ts', stand('export const stepAs = step => step;')],
];
const ELECTRON = stand(`const w = globalThis.lateSaveWorld;
export const app = { on: (event, run) => { (w.on[event] ??= []).push(run); }, once: () => {}, quit: () => { w.quits++; }, exit: () => { w.exits++; } };
export const BrowserWindow = { getAllWindows: () => [] };`);
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'electron') return { url: ELECTRON, shortCircuit: true };
  const resolved = next(specifier, context), stood = STAND_INS.find(([file]) => resolved.url.endsWith(file));
  return stood ? { url: stood[1], shortCircuit: true } : resolved;
} });
const { holdForFlush, wireQuit, wireLastSave } = await import('../electron/wiring/quit-wiring');

/** When the flush of this process began (the first test's before-quit): what the whole quit may wait is counted from here. */
let flushBegan = 0;
const emit = (name: string) => {
  const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  for (const run of world.on[name] ?? []) run(event);
  return event.defaultPrevented;
};

test('a change that arrives while the windows close is on the disk before the process ends; the quit is held once', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-late-save-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'volume.json'), queue = new MutationQueue();
  const mutate = <T>(operation: () => Promise<T>) => queue.run(operation);
  wireQuit([holdForFlush], []);
  wireLastSave(() => mutate(async () => {}));
  // The flush and this file must count from the same instant: a busy machine once put 2 ms or more between two readings, and the 0.1 s
  // the last test leaves came out as more than the 101 ms it waits (2026-12-25).
  flushBegan = Math.floor(performance.now());
  const clock = t.mock.method(performance, 'now', () => flushBegan);
  assert.equal(emit('before-quit'), true, 'held for the flush');
  clock.mock.restore();
  await until(() => world.quits === 1);
  assert.equal(emit('before-quit'), false);
  // The page's unload: its save waits its turn like any other, so nothing is being written yet when 'will-quit' comes.
  let release!: () => void;
  void mutate(() => new Promise<void>(resolve => { release = resolve; }));
  void mutate(() => atomicWriteFile(file, '{"volume":0.3}'));
  assert.equal(emit('will-quit'), true, 'held for the late save');
  assert.equal(world.exits, 0);
  await until(() => release);
  release();
  await until(() => world.exits === 1);
  assert.equal(readFileSync(file, 'utf8'), '{"volume":0.3}', 'written before the process ends');
  assert.equal(emit('will-quit'), false, 'held once only');
});

test('the late save never comes back: the process still ends, within 1.5 s', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const turn = () => new Promise(resolve => { setImmediate(resolve); });
  world.on = {}; world.quits = 0; world.exits = 0;
  wireQuit([holdForFlush], []); // the flush already ran in this process: nothing holds before-quit
  wireLastSave(() => new Promise<void>(() => {}));
  assert.equal(emit('will-quit'), true);
  await turn();
  assert.equal(world.exits, 0);
  t.mock.timers.tick(1_500);
  await turn(); await turn();
  assert.equal(world.exits, 1);
});

test('what is left of the quit\'s 15 s bounds the last save too: a slow flush leaves it less than 1.5 s, or nothing', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const turn = () => new Promise(resolve => { setImmediate(resolve); });
  let at = flushBegan + 14_900;
  t.mock.method(performance, 'now', () => at);
  world.on = {}; world.exits = 0;
  wireLastSave(() => new Promise<void>(() => {}));
  assert.equal(emit('will-quit'), true);
  await turn();
  t.mock.timers.tick(101);
  await turn(); await turn();
  assert.equal(world.exits, 1, 'ended with the 0.1 s that was left');
  at = flushBegan + 16_000;
  world.on = {};
  wireLastSave(() => new Promise<void>(() => {}));
  assert.equal(emit('will-quit'), false, 'nothing left: not held');
});

test('a write under way outside the settings queue is waited for too', async () => {
  world.on = {}; world.exits = 0;
  wireLastSave(async () => {});
  let release!: () => void;
  void lastWrites.run(() => new Promise<void>(resolve => { release = resolve; }), () => {});
  assert.equal(emit('will-quit'), true);
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(world.exits, 0, 'still being written');
  release();
  await until(() => world.exits === 1);
});

test('the app hands the last save the queue a settings change waits in', () => {
  const main = ts.createSourceFile('main.ts', readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const calls = main.statements.map(statement => statement.getText(main)).filter(text => text.startsWith('wireLastSave('));
  assert.deepEqual(calls, ['wireLastSave(flushSettings);']);
});

test('the switch the quit step drops is the one the app makes', () => {
  // The test below hands dropWaitingSwitch a gate of its own; without this line the step would have nothing to drop.
  const made = wiringSources().flatMap(source => source.ast.text.match(/\bwaitingSwitch = new CharacterSwitchGate\b/g) ?? []);
  assert.equal(made.length, 1);
});

test('quitting while a card switch waits for her line: it is dropped, and no card changes as the app closes', async () => {
  const activated: string[] = [], waiting: (string | null)[] = [];
  let busy = true, turns = 0;
  const gate = new CharacterSwitchGate<string>({ busy: () => busy, activate: async id => { activated.push(id); return id; },
    queue: change => change(), waiting: id => { waiting.push(id); }, wait: async () => { turns++; await new Promise(resolve => setImmediate(resolve)); } });
  const code = ts.transpileModule(wiringFunction('dropWaitingSwitch'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const dropWaitingSwitch = new Function('waitingSwitch', `${code}; return dropWaitingSwitch;`)(gate) as () => void;
  const request = gate.request('alice');
  await until(() => turns > 0);
  dropWaitingSwitch(); // the quit step
  busy = false; // the quit aborted her reply
  assert.equal(await request, null);
  assert.deepEqual(activated, []);
  assert.equal(waiting.at(-1), null, 'the windows are told nothing waits any more');
});

// c643-19, c643-21 (docs/claude/2026-12-25-audit-c642-643-quit.md): when Windows ends the session the process is gone as soon as the 'session-end'
// listeners return; the event loop never turns again. These tests look at the disk at exactly that point: after the promise continuations, before any
// turn of the loop (drained()), and once more afterwards, when a write that was cut short could still land an older copy.
import test from 'node:test';
import { until } from './helpers/until';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAtomicFileWriter } from '../electron/foundation/atomic-file';
import { LastWrites, appendWhole, makeFolder } from '../electron/foundation/at-once';
import { within } from './helpers/until';
import { deferred } from './helpers/r02-audio-world';

async function folder(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-last-writes-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
/** Runs `end` in one turn of the loop and `look` once every promise continuation it left has run, before the next turn. */
export const drained = <T>(end: () => void, look: () => T): Promise<T> => new Promise((resolve, reject) => {
  setImmediate(() => { end(); queueMicrotask(() => { process.nextTick(() => { try { resolve(look()); } catch (error) { reject(error as Error); } }); }); });
});
const later = (ms: number) => new Promise(resolve => { setTimeout(resolve, ms); });

test('a file being written when the session ends is whole before the listeners are done, wherever the write stood', () => folder(async directory => {
  for (const at of ['its temporary', 'its flush', 'a rename someone keeps refusing'] as const) {
    const entered = deferred<true>();
    const block = () => { entered.resolve(true); return new Promise<never>(() => {}); };
    const deps = at === 'its temporary' ? { writeFile: block } : at === 'its flush' ? { flush: block } : {
      rename: async () => { throw Object.assign(new Error('synthetic EPERM'), { code: 'EPERM' }); }, wait: block,
    };
    const last = new LastWrites(), file = path.join(directory, 'settings.json');
    await writeFile(file, 'old');
    void createAtomicFileWriter({ platform: 'win32', ...deps, last })(file, 'new');
    assert.equal(await within(entered.promise), true, `the write reached ${at}`);
    assert.equal(readFileSync(file, 'utf8'), 'old', `${at}: not there yet`);
    assert.equal(await drained(() => last.begin(), () => readFileSync(file, 'utf8')), 'new', at);
    assert.deepEqual((await readdir(directory)).filter(name => name.endsWith('.tmp')), [], `${at}: nothing left beside it`);
  }
}));

test('a store with a queue: what waits behind the write under way is written too, in its order, and nothing older lands afterwards', () => folder(async directory => {
  // Every moment the end can come at: `turns` turns of the loop after the first write was asked.
  for (let turns = 0; turns < 40; turns++) {
    const last = new LastWrites(), file = path.join(directory, `mood-${turns}.json`), write = createAtomicFileWriter({ last });
    let queue: Promise<unknown> = Promise.resolve();
    const save = (text: string) => { queue = queue.then(() => makeFolder(directory, last)).then(() => write(file, text)); };
    save('first'); save('second'); save('third');
    for (let turn = 0; turn < turns; turn++) await new Promise(resolve => { setImmediate(resolve); });
    assert.equal(await drained(() => last.begin(), () => readFileSync(file, 'utf8')), 'third', `after ${turns} turns`);
    await queue; await later(5); // pause-ok: nothing more lands
    assert.equal(await readFile(file, 'utf8'), 'third', `after ${turns} turns, and nothing older came back`);
  }
}));

test('the write that was cut short leaves the file alone once it goes on: its older copy is not put over a newer one', () => folder(async directory => {
  const last = new LastWrites(), file = path.join(directory, 'settings.json'), renamed: string[] = [];
  let removed = false;
  let goOn!: () => void;
  const write = createAtomicFileWriter({
    last, flush: () => new Promise<void>(resolve => { goOn = resolve; }),
    rename: async (_from, to) => { renamed.push(String(to)); },
    rm: async (...args) => { await rm(...args); removed = true; },
  });
  void write(file, 'older');
  await until(() => typeof goOn === 'function', 'the old write reached its flush');
  last.begin();
  await write(file, 'newer');
  goOn();
  await until(() => removed || renamed.length, 'the resumed write discarded its temporary or attempted a rename');
  assert.deepEqual([readFileSync(file, 'utf8'), renamed], ['newer', []]);
}));

test('lines appended: every one is there once, in order, whenever the end comes', () => folder(async directory => {
  for (let turns = 0; turns < 40; turns++) {
    const last = new LastWrites(), file = path.join(directory, `memories-${turns}.jsonl`);
    await writeFile(file, 'header\n');
    let queue: Promise<unknown> = Promise.resolve();
    for (const line of ['a', 'b', 'c', 'd']) queue = queue.then(() => appendWhole(file, `${line}\n`, last));
    for (let turn = 0; turn < turns; turn++) await new Promise(resolve => { setImmediate(resolve); });
    assert.equal(await drained(() => last.begin(), () => readFileSync(file, 'utf8')), 'header\na\nb\nc\nd\n', `after ${turns} turns`);
    await queue; await later(5); // pause-ok: nothing more lands
    assert.equal(await readFile(file, 'utf8'), 'header\na\nb\nc\nd\n', `after ${turns} turns, and none came twice`);
  }
}));

test('a file somebody holds: the save says so, and the good copy stays', { skip: process.platform !== 'win32' }, () => folder(async directory => {
  const last = new LastWrites(); last.begin();
  const target = path.join(directory, 'a-folder-where-the-file-should-be');
  await makeFolder(path.join(target, 'x'));
  await assert.rejects(createAtomicFileWriter({ last })(target, 'new'));
  assert.ok(existsSync(target)); assert.deepEqual(readdirSync(directory).filter(name => name.endsWith('.tmp')), []);
}));

test('settled(): waits for the write under way and for the one its store starts next', () => folder(async directory => {
  const last = new LastWrites(), file = path.join(directory, 'a.json'), write = createAtomicFileWriter({ last });
  await last.settled(); // nothing under way: at once
  void write(file, 'one').then(() => write(file, 'two')).then(() => write(file, 'three'));
  await last.settled();
  assert.equal(readFileSync(file, 'utf8'), 'three');
}));

test('while nothing ends, a write that fails still fails, and a handle is not left open', () => folder(async directory => {
  const last = new LastWrites();
  await assert.rejects(appendWhole(path.join(directory, 'missing', 'x.jsonl'), 'a\n', last), /ENOENT/);
  await last.settled();
  await appendWhole(path.join(directory, 'x.jsonl'), 'a\n', last);
  await (await open(path.join(directory, 'x.jsonl'), 'r+')).close();
}));

// Review c630 finding 1 (docs/claude/2026-12-24-review-c630.md): a character is deleted (or found back) while places are being saved. The
// step waits for the write that was on its way before it, never for one queued behind it; and two stores held together are always taken in the
// order the app itself takes them in, so a file she is writing into her own folder and the deletion do not wait for each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HerFolderHost } from '../electron/initiative/her-folder/host';
import { characterFilePorts } from '../electron/memory/recycle/character-files';
import { SharedPlaceBook } from '../electron/unbound/company/place-share';

const at = (across: number) => ({ version: 2 as const, across, size: 0.5 });
const book = (places: Record<string, unknown>) => ({ version: 2, places });
const turns = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };
/** 'done', 'failed', or 'stuck' when it has not settled after a while. */
const outcome = (work: Promise<unknown>, ms = 60_000) => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work.then(() => 'done', () => 'failed'), new Promise<string>(resolve => { timer = setTimeout(() => resolve('stuck'), ms); })]).finally(() => clearTimeout(timer));
};

/** A place file whose reads and writes the test lets through one by one. */
function disk(first: unknown) {
  let kept: unknown = first, openLoad: () => void = () => {};
  const gate = new Promise<void>(resolve => { openLoad = resolve; });
  const events: string[] = [], waiting: (() => void)[] = [];
  let hold = false;
  return {
    events, openLoad, holdWrites(on: boolean) { hold = on; }, letWrite() { waiting.shift()?.(); }, kept: () => kept as { places: Record<string, { across: number }> } | null,
    port: {
      load: async () => { await gate; return kept; },
      save: async (value: unknown) => { events.push('write'); if (hold) await new Promise<void>(resolve => waiting.push(resolve)); kept = structuredClone(value); events.push('written'); },
      clear: async () => { kept = null; events.push('cleared'); },
    },
  };
}

test('a place saved while the step is still waiting for the file to be read: the step finishes, and that place is kept with what the file had', async () => {
  const d = disk(book({ a: at(0.1), c: at(0.3) }));
  const shared = new SharedPlaceBook(d.port as never, () => 'a');
  const step = shared.recyclable.hold(async () => { d.events.push('step'); shared.recyclable.held('a', undefined); });
  await turns(1);
  const saved = Promise.resolve(shared.portFor(() => 'b', false).save(book({ b: at(0.7) }) as never));
  d.openLoad();
  assert.equal(await outcome(Promise.all([step, saved])), 'done');
  assert.equal(d.events[0], 'step', 'the save waits for the step');
  assert.deepEqual(Object.keys(d.kept()!.places).sort(), ['b', 'c'], 'a is gone, the one who was not read yet is still there, b has her new place');
});

test('two steps in a row with a place saved during the first: neither waits for the write queued behind it', async () => {
  const d = disk(book({ a: at(0.1), b: at(0.2) })); d.openLoad();
  const shared = new SharedPlaceBook(d.port as never, () => 'a');
  let finishFirst!: () => void;
  const first = shared.recyclable.hold(() => new Promise<void>(resolve => { finishFirst = resolve; }));
  const second = shared.recyclable.hold(async () => { d.events.push('second'); });
  await turns();
  const saved = Promise.resolve(shared.portFor(() => 'b', false).save(book({ b: at(0.9) }) as never));
  finishFirst();
  assert.equal(await outcome(Promise.all([first, second, saved])), 'done');
  assert.equal(d.kept()!.places.b!.across, 0.9);
});

test('the write that was on its way when the step was asked for is on the disk before the step reads the file', async () => {
  const d = disk(book({ a: at(0.1), b: at(0.2) })); d.openLoad();
  const shared = new SharedPlaceBook(d.port as never, () => 'a');
  await shared.portFor(() => 'b', false).load();
  d.holdWrites(true);
  const saved = Promise.resolve(shared.portFor(() => 'b', false).save(book({ b: at(0.9) }) as never));
  const step = shared.recyclable.hold(async () => { d.events.push('step'); });
  await turns();
  assert.deepEqual(d.events, ['write'], 'the step waits');
  d.letWrite(); await Promise.all([saved, step]);
  assert.deepEqual(d.events, ['write', 'written', 'step']);
});

test('she is writing a file into her own folder while a character is deleted: both finish', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c630-own-folder-')), hers = path.join(dir, 'hers');
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  await mkdir(hers);
  const record = (folder: string | null) => ({ state: folder ? 'created' : 'none', folder, real: folder, manifest: { files: {}, backups: {}, actions: [] } });
  await writeFile(path.join(dir, 'her-own-folders.json'), JSON.stringify({ v: 1, allowAsk: true, chars: { kept: record(hers), doomed: record(null) } }));
  await writeFile(path.join(dir, 'her-folder.json'), JSON.stringify({ v: 1, enabled: false, folder: null, real: null, manifest: { files: {}, backups: {}, actions: [] }, mentions: { doomed: { hints: 1, done: false } } }));
  let release!: () => void, inside!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }), writing = new Promise<void>(resolve => { inside = resolve; });
  const host = new HerFolderHost({ profileDirectory: () => dir, characterId: () => 'kept', pickFolder: async () => null, broadcast: () => {}, journal: () => {},
    writeAtomic: async (file: string, data: string) => { if (file.startsWith(hers)) { inside(); await gate; } await writeFile(file, data); } } as never);
  await host.load();
  const kept = host.keep(host.beginKeepsake(), '便条.txt', '今天也很开心。');
  await writing; // her file is on its way to the disk: the list of what she has there is saved after it
  const port = characterFilePorts(() => dir, () => ({ ownFolders: host.own.recyclable, folderMentions: host.recyclable }), { ids: () => [], persona: () => null })['her-own-folders'];
  const deleting = port.remove('doomed', null);
  await turns(); release();
  assert.equal(await outcome(Promise.all([kept, deleting])), 'done');
  assert.equal((await kept).ok, true);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(path.join(dir, 'her-own-folders.json'), 'utf8')).chars), ['kept']);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'her-folder.json'), 'utf8')).mentions, {});
});

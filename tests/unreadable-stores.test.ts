// A store that reads its file and later writes the whole of it never takes one it cannot use for "nothing yet"
// (docs/claude/2026-12-25-small-leftovers-stores.md): a damaged file is set aside before anything new is written, one that cannot be opened
// is left exactly as it is, and deleting what it holds takes the set-aside copies too. Temporary folders only. "Cannot be opened" is a folder
// standing where the file should be (the read fails with something other than "not there").
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { HerFolderHost } from '../electron/initiative/her-folder/host';
import { HerOwnFolders } from '../electron/initiative/her-folder/own';
import { KeepsakeHost, type KeepsakeHostOptions } from '../electron/initiative/her-folder/keepsake';
import { OwnTimeHost, type OwnTimeHostOptions } from '../electron/initiative/own-time/host';
import { AssistantStore } from '../electron/safety/assistant/store';
import { SongMemoryHost } from '../electron/senses/song-memory';
import { WatchNotesStore, type WatchNote } from '../electron/senses/watch-notes/store';
import { UnboundEntryStore } from '../electron/unbound/entry-store';
import { VoiceKeepHost } from '../electron/voice/voice-keep/host';

const temps: string[] = [];
after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-unreadable-')); temps.push(dir); return dir; };
const HALF = '{"v":1,"version":1,"chars":{"gene":';
const asides = (file: string) => readdirSync(path.dirname(file)).filter(name => name.startsWith(`${path.basename(file)}.unreadable-`));
const kept = (file: string) => asides(file).map(name => readFileSync(path.join(path.dirname(file), name), 'utf8'));
const writes: string[] = [];
const spy = async (file: string, data: string | Uint8Array) => { writes.push(file); writeFileSync(file, data); };

const keepsakes = (file: string) => new KeepsakeHost({ file: () => file, characterId: () => 'gene', recordingTexts: () => null, writeAtomic: spy,
  folder: { beginKeepsake: () => null, keepsakeCurrent: () => false, keep: async () => ({ ok: false, why: 'stale' }), fileNames: async () => [] } } as unknown as KeepsakeHostOptions);
const ownTime = (file: string) => new OwnTimeHost({ file: () => file, characterId: () => 'gene', language: () => 'zh-CN', folderReady: () => false, why: () => null,
  subscription: () => null, personality: () => ({}), talkScale: () => 1, confirmRaise: async () => true, withdraw: async () => false, writeAtomic: spy,
  make: async () => ({ ok: false, why: 'stale', usage: null }) } as unknown as OwnTimeHostOptions);

test('her keepsake ledger: a damaged one is set aside before the next write; one that cannot be opened is never written over', async () => {
  const file = path.join(temp(), 'her-keepsakes.json');
  writeFileSync(file, HALF);
  const host = keepsakes(file);
  await host.load();
  await host.forgetCharacter('other');
  assert.deepEqual(kept(file), [HALF]);

  const locked = path.join(temp(), 'her-keepsakes.json'); mkdirSync(locked);
  const held = keepsakes(locked); writes.length = 0;
  await held.load();
  await assert.rejects(() => held.forgetCharacter('gene'), /打不开/u, 'a deletion that did not happen is not reported as done');
  await assert.rejects(() => held.recycleRestore('gene', { character: null, specials: null }), /打不开/u);
  assert.deepEqual(writes, []);
  rmSync(locked, { recursive: true }); // free again
  writeFileSync(locked, JSON.stringify({ v: 1, specials: {}, characters: { gene: { special: 2, occasional: 3 } } }));
  await held.forgetCharacter('other');
  assert.equal(JSON.parse(readFileSync(locked, 'utf8')).characters.gene.special, 2, 'once it opens, what it held is what is written');
});

test('her own time ledger: the same', async () => {
  const file = path.join(temp(), 'her-own-time.json');
  writeFileSync(file, HALF);
  const host = ownTime(file);
  await host.load();
  await host.setPaused(true);
  assert.deepEqual(kept(file), [HALF]);

  const locked = path.join(temp(), 'her-own-time.json'); mkdirSync(locked);
  const held = ownTime(locked); writes.length = 0;
  await held.load();
  await held.tick();
  await assert.rejects(() => held.setQuota('small', 'confirmed'), /打不开/u);
  await assert.rejects(() => held.forgetCharacter('gene'), /打不开/u);
  held.recordRequested('gene', 'a.txt'); // something that writes by itself, without reading again
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, []);
});

test('the registry of her own folders: a damaged one is set aside; one that cannot be opened is not written over', async () => {
  const profile = temp(), file = path.join(profile, 'her-own-folders.json');
  writeFileSync(file, HALF);
  const own = (dir: string) => new HerOwnFolders({ profileDirectory: () => dir, characterId: () => 'gene', changed: () => {}, writeAtomic: spy } as never);
  const first = own(profile);
  await first.load();
  await first.setAllow(true);
  assert.deepEqual(kept(file), [HALF]);

  const other = temp(); mkdirSync(path.join(other, 'her-own-folders.json'));
  const held = own(other); writes.length = 0;
  await held.load();
  await assert.rejects(() => held.setAllow(true), /打不开/u);
  assert.equal(held.askMoment('gene'), null);
  assert.deepEqual(writes, []);
});

test('the shared folder record (which files are hers, the originals kept): the same', async () => {
  const profile = temp(), file = path.join(profile, 'her-folder.json'), picked = temp();
  writeFileSync(file, HALF);
  const host = (dir: string) => new HerFolderHost({ profileDirectory: () => dir, pickFolder: async () => picked, openPath: async () => '', broadcast: () => {}, sendNote: () => {}, writeAtomic: spy });
  const first = host(profile);
  await first.load();
  await first.choose();
  assert.deepEqual(kept(file), [HALF]);

  const other = temp(); mkdirSync(path.join(other, 'her-folder.json'));
  const held = host(other); writes.length = 0;
  await held.load();
  await assert.rejects(() => held.choose(), /打不开/u);
  assert.deepEqual(writes, []);
});

test('the songs she knows: a damaged file is set aside, and clearing her songs takes the copy too', async () => {
  const profile = temp(), file = path.join(profile, 'song-memory-gene-0001.json');
  writeFileSync(file, HALF);
  const host = new SongMemoryHost({ directory: () => profile, characterId: () => 'gene-0001', write: spy } as never);
  assert.deepEqual(await host.handle('control', { op: 'count' }), { count: 0 });
  assert.deepEqual(kept(file), [HALF]);
  await host.clear('gene-0001');
  assert.deepEqual(asides(file), []);

  const other = temp(); mkdirSync(path.join(other, 'song-memory-gene-0001.json'));
  const held = new SongMemoryHost({ directory: () => other, characterId: () => 'gene-0001', write: spy } as never);
  writes.length = 0;
  assert.equal(await held.songsCopy('gene-0001').catch(() => 'refused'), 'refused');
  assert.deepEqual(writes, []);
});

test('watch notes: a damaged file is set aside before the next note; forgetting takes the copy; one that cannot be opened keeps its notes', async () => {
  const root = temp(), store = new WatchNotesStore(root, {}, undefined, spy);
  const note: WatchNote = { id: 'n1', kind: 'frame', at: 1, text: '一只猫', keywords: [] };
  assert.equal(await store.add('gene', note), true);
  const file = writes.at(-1)!;
  writeFileSync(file, HALF);
  assert.equal(await store.add('gene', { ...note, id: 'n2' }), true);
  assert.deepEqual(kept(file), [HALF]);
  await store.forget('gene');
  assert.deepEqual(asides(file), []);

  mkdirSync(file); writes.length = 0;
  await assert.doesNotReject(async () => assert.equal(await store.add('gene', note), false), 'it says no, it does not try to write over it');
  assert.deepEqual(writes, []);
});

test('the assistant conversation: set aside when damaged; not written or cleared over one that cannot be opened', async () => {
  const profile = temp(), store = new AssistantStore(profile), file = path.join(store.directory, 'history.json');
  mkdirSync(store.directory); writeFileSync(file, HALF);
  assert.deepEqual(await store.loadHistory(), []);
  assert.deepEqual(kept(file), [HALF]);
  await store.clearHistory();
  assert.deepEqual(asides(file), [], '清空 takes the copy too');

  mkdirSync(file);
  await store.loadHistory();
  await assert.rejects(() => store.saveHistory([]), /打不开/u);
  await assert.rejects(() => store.clearHistory(), /打不开/u);
  assert.equal(existsSync(file), true);
});

test('the Unbound entry record: a damaged one is set aside; one that cannot be opened is not written over, and is joined once it opens', async () => {
  const profile = temp(), file = path.join(profile, 'unbound-entry.json');
  writeFileSync(file, HALF);
  const first = new UnboundEntryStore(profile);
  await first.setSkipAsk('a');
  assert.deepEqual(kept(file), [HALF]);

  writeFileSync(file, JSON.stringify({ version: 1, skipAsk: 'earlier', session: null, off: [] }));
  let busy = true; const written: string[] = [];
  const store = new UnboundEntryStore(profile, { write: async (_file, data) => { written.push(String(data)); },
    read: async target => { if (busy) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return readFileSync(target, 'utf8'); } });
  await store.setSession(null);
  assert.deepEqual(written, []);
  busy = false;
  await store.setSession(null);
  assert.equal(JSON.parse(written[0]).skipAsk, 'earlier');
});

test('saved voices: with settings that cannot be read, nothing the user may have chosen to keep is swept away', async () => {
  const profile = temp(), now = new Date(2026, 11, 25, 12).getTime();
  const root = path.join(profile, 'voice-keep'), old = path.join(root, '2026-12-05');
  mkdirSync(old, { recursive: true }); writeFileSync(path.join(old, 'a.wav'), 'x');
  writeFileSync(path.join(root, 'settings.json'), HALF);
  const host = new VoiceKeepHost({ profileDirectory: profile, available: () => true, now: () => now, character: () => null, confirmClear: async () => false,
    openFolder: () => {}, setTimer: () => 1, clearTimer: () => {} });
  await host.start();
  assert.equal(existsSync(old), true);
  assert.equal(host.view().on, false);
});

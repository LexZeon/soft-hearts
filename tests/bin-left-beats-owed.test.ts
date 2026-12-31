// Deleting a chat while the disk refuses the file of the grey lines beside it (docs/claude/2026-12-25-bin-left.md, 5): the deletion is tried again until the file
// has it (after a while, at the next write, on quitting), and deleting a whole character says that it did not go. Made-up data, a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../electron/foundation/atomic-file';
import { SpeechBeatArchive, speechBeatScopeKey } from '../electron/brain/speech-beats/archive';
import { recycleCharacter } from '../electron/memory/recycle/character';
import { withDirectory, world } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const full = () => Object.assign(new Error('disk full (made up)'), { code: 'ENOSPC' });
const scope = { characterId: 'card-one', providerScope: 'claude:default' }, key = speechBeatScopeKey(scope);
const keys = async (directory: string) => (JSON.parse(await readFile(path.join(directory, 'speech-beats.json'), 'utf8')) as { entries: { key: string }[] }).entries.map(entry => entry.key.split('|')[1]);

async function archive(directory: string) {
  const state = { refuse: false, writes: 0 }, later: (() => void)[] = [];
  const write: AtomicFileWriter = async (file, data) => { state.writes++; if (state.refuse) throw full(); await atomicWriteFile(file, data); };
  const beats = new SpeechBeatArchive(directory, write, undefined, run => { later.push(run); });
  for (const turn of ['t1', 't2']) await beats.record(scope, turn, { beats: [{ word: 'shy', at: 0 }], line: '她害羞地笑了', performanceOnly: false }, 1);
  assert.deepEqual(await keys(directory), ['t1', 't2']);
  return { beats, state, later };
}

test('a deleted reply whose lines could not leave the file: tried again later, until the file has it; then no more', async () => withDirectory(async directory => {
  const { beats, state, later } = await archive(directory);
  state.refuse = true;
  await beats.removeTurns(key, ['t1']);
  assert.deepEqual(await keys(directory), ['t1', 't2'], 'the disk refused');
  assert.equal(later.length, 1);
  later.shift()!(); await beats.flush();
  assert.ok(later.length >= 1, 'still refused: once more later');
  state.refuse = false;
  later.shift()!(); await beats.flush();
  assert.deepEqual(await keys(directory), ['t2']);
  const writes = state.writes;
  for (const run of later.splice(0)) run();
  await beats.flush();
  assert.equal(state.writes, writes, 'nothing owed: nothing written');
  assert.equal(later.length, 0);
}));

test('quitting writes what is still owed, and the next start does not see the deleted lines', async () => withDirectory(async directory => {
  const { beats, state } = await archive(directory);
  state.refuse = true; await beats.removeTurns(key, ['t1']); state.refuse = false;
  await beats.flush();
  assert.deepEqual(await keys(directory), ['t2']);
  assert.equal(new SpeechBeatArchive(directory).get(scope, 't1'), null);
}));

test('deleting a whole character: her lines that stay in the file are told, and go once the disk takes it', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const store = w.stores.speechBeats as unknown as { writeFile: AtomicFileWriter; flush(): Promise<void> }, hers = speechBeatScopeKey(w.scope(w.doomed));
    const left = async () => (JSON.parse(await readFile(path.join(directory, 'speech-beats.json'), 'utf8')) as { entries: { key: string }[] }).entries.filter(entry => entry.key.startsWith(hers)).length;
    assert.ok(await left() > 0);
    store.writeFile = async () => { throw full(); };
    const { failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
    assert.deepEqual(failed, ['speech-beats']);
    assert.ok(await left() > 0, 'as it says: still in its place');
    store.writeFile = atomicWriteFile;
    await store.flush();
    assert.equal(await left(), 0);
  } finally { await w.dispose(); }
}));

test('her whole chat goes right after one whose lines are still owed: it is not said to be gone while the file has them', async () => withDirectory(async directory => {
  const { beats, state } = await archive(directory);
  state.refuse = true;
  await beats.removeTurns(key, ['t1', 't2']);
  await assert.rejects(beats.removeScope(scope));
  state.refuse = false;
  await beats.removeScope(scope);
  assert.deepEqual(await keys(directory), []);
}));

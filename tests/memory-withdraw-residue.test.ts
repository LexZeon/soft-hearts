/**
 * What a deleted memory leaves behind in recall by meaning (Codex T-293, checked on main 2026-11-26: docs/claude/2026-11-26-memory-restore-and-residue.md).
 * The promise: once a memory is deleted, nothing derived from it can be recalled or shown, at once, and what a crash left behind goes at the
 * next start, while what came from other memories stays. Real modules: the chat archive (MemoryStore), the notebook host that forwards a
 * deletion (MemoryNotes), recall by meaning (SemanticRecall) and its files (VectorStore), in a temporary folder. The one stand-in is the model
 * process: a concept embedder whose answer the test holds back, so a deletion can land while it is working (as it can in the app: a batch
 * takes seconds, the user deletes from the memory page meanwhile). Made-up memories only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryStore } from '../electron/memory/memory';
import { MemoryNotes } from '../electron/memory/memory-notes/host';
import { SemanticRecall } from '../electron/memory/memory-semantic/recall';
import { SEMANTIC_MODEL_VERSION } from '../electron/memory/memory-semantic/manifest';
import { VECTOR_FOLDER, VectorStore } from '../electron/memory/memory-semantic/vectors';
import { characterKey } from '../electron/memory/memory-keywords/store';
import type { MemoryScope } from '../shared/memory/memory';
import { conceptVector } from './helpers/semantic-fakes';

const DAY = 86_400_000, T0 = 1_800_000_000_000, NOW = T0 + 30 * DAY;
const girl: MemoryScope = { characterId: 'girl', providerScope: 'claude:test-model' };
const flush = async () => { for (let i = 0; i < 25; i++) await new Promise(resolve => setImmediate(resolve)); };
/** Waits for something the test can see (a file read or a batch reaching the model), at most about two seconds. */
const until = async (seen: () => boolean) => { for (let i = 0; i < 400 && !seen(); i++) await new Promise(resolve => setTimeout(resolve, 5)); };

/** The model process, held: each batch waits for `release()` (or answers at once while `held` is false). */
function heldEmbedder() {
  const waiting: (() => void)[] = [];
  const value = { held: false, batches: 0,
    embed(texts: string[]): Promise<Float32Array[]> {
      value.batches++;
      const answer = () => texts.map(text => conceptVector(text));
      if (!value.held) return Promise.resolve(answer());
      return new Promise(resolve => waiting.push(() => resolve(answer())));
    },
    release() { for (const go of waiting.splice(0)) go(); } };
  return value;
}

interface Rig { directory: string; store: MemoryStore; notes: MemoryNotes; recall: SemanticRecall; vectors: VectorStore; embedder: ReturnType<typeof heldEmbedder>;
  restart(): Promise<SemanticRecall> }
async function withRig(run: (rig: Rig) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-withdraw-residue-'));
  const opened: MemoryNotes[] = [];
  try {
    const store = new MemoryStore(directory); await store.load();
    const embedder = heldEmbedder();
    const make = (vectors: VectorStore) => new SemanticRecall({ store: vectors, archive: store, embed: texts => embedder.embed(texts), active: () => true, busy: () => false,
      current: () => ({ characterId: girl.characterId, scope: store.noteScope(girl) }), now: () => NOW, random: () => 0 });
    const vectors = new VectorStore(directory, SEMANTIC_MODEL_VERSION);
    const recall = make(vectors);
    // The notebook host, as electron/wiring/memory-profile-wiring.ts makes it: a deleted record reaches it, and it tells recall by meaning.
    const notes = new MemoryNotes({ directory, archive: store, write: async () => '', userBusy: () => false, modelBusy: () => false, lastActivityAt: () => null,
      scope: () => girl, now: () => NOW, tickMs: 3_600_000, semantic: recall });
    opened.push(notes);
    await notes.start();
    await run({ directory, store, notes, recall, vectors, embedder,
      // A new start of the app on the same folder (after a crash): fresh recall, fresh files reader.
      restart: async () => make(new VectorStore(directory, SEMANTIC_MODEL_VERSION)) });
  } finally {
    for (const notes of opened) await notes.dispose().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
}
async function chat(store: MemoryStore, id: string, user: string, at: number): Promise<string> {
  const handle = await store.beginTurn(girl, { id, userText: user, at, conversationId: `c-${id}` });
  await store.appendAssistant(girl, id, '嗯嗯，我记着呢', at + 1_000);
  await store.finishTurn(girl, id, 'complete', at + 2_000);
  return handle.recordId;
}
async function onDisk(directory: string): Promise<string[]> {
  let text: string;
  try { text = await readFile(path.join(directory, VECTOR_FOLDER, `${characterKey(girl.characterId)}.json`), 'utf8'); } catch { return []; }
  return (JSON.parse(text) as { records: string[][] }).records.map(record => record[0]!).sort();
}
/** What recall by meaning offers for a line (candidates), and what reaches her prompt (the records retrieve hands the chat model). */
async function ask(rig: Rig, recall: SemanticRecall, text: string): Promise<{ candidates: string[]; prompt: string[] }> {
  await recall.prefetch(text);
  // Her vectors are read beside the line (prefetch starts that read and does not wait for it): wait until they are there (the memory that
  // is still there counts as indexed), so "not offered" is about what was read, never about a read not finished yet.
  await until(() => recall.progress().indexed >= 1);
  assert.ok(recall.progress().indexed >= 1, 'fixture: her vectors were read');
  return { candidates: [...recall.scores(text).keys()].sort(), prompt: rig.store.retrieve(girl, text, {}, NOW).map(item => item.id).sort() };
}
const CAT = '我家那只猫最近怎么样';

test('T-293 · a memory deleted while its meaning is being computed: no vector comes back, in memory or on disk; the other one stays', async () => withRig(async rig => {
  const cat = await chat(rig.store, 'a', '我养了一只橘猫叫团子', T0);
  const job = await chat(rig.store, 'b', '昨天面试被拒了，心里很沮丧', T0 + DAY);
  rig.embedder.held = true;
  const working = rig.recall.tick();
  await until(() => rig.embedder.batches === 1);
  assert.equal(rig.embedder.batches, 1, 'fixture: the batch is with the model');
  assert.ok(await rig.store.delete(girl, cat), 'the user deletes the cat memory meanwhile');
  await flush();
  rig.embedder.release();
  await working;
  await rig.recall.flush();
  rig.embedder.held = false;
  const asked = await ask(rig, rig.recall, CAT);
  assert.deepEqual(asked.prompt, [], 'its text never reaches her prompt');
  assert.deepEqual(asked.candidates, [], 'and it is not offered as a candidate either');
  assert.deepEqual(await onDisk(rig.directory), [job], 'on disk: only the memory that is still there');
  assert.equal(rig.recall.progress().indexed, 1, 'the other memory keeps its meaning');
}));

test('T-293 · forgetting her vectors (her memories deleted with her card) while a batch is with the model: the old file does not come back', async () => withRig(async rig => {
  await chat(rig.store, 'a', '我养了一只橘猫叫团子', T0);
  await chat(rig.store, 'b', '昨天面试被拒了，心里很沮丧', T0 + DAY);
  await rig.recall.tick();
  await rig.recall.flush();
  assert.equal((await onDisk(rig.directory)).length, 2, 'fixture: both have their meaning');
  await chat(rig.store, 'c', '我最近在学吉他，手指都磨疼了', T0 + 2 * DAY);
  rig.embedder.held = true;
  const working = rig.recall.tick();
  await until(() => rig.embedder.batches === 2);
  assert.equal(rig.embedder.batches, 2, 'fixture: the new chat is with the model');
  await rig.recall.forgetCharacter(girl.characterId);
  assert.deepEqual(await onDisk(rig.directory), [], 'fixture: her file is gone');
  rig.embedder.release();
  await working;
  await rig.recall.flush();
  assert.deepEqual(await onDisk(rig.directory), [], 'the batch that was running does not write her old vectors back');
  // The same when the model itself is removed ("delete it and what was computed with it") while a batch is running.
  rig.embedder.held = false;
  await rig.recall.tick(); await rig.recall.flush();
  assert.equal((await onDisk(rig.directory)).length, 3, 'fixture: computed again');
  await chat(rig.store, 'd', '最近失眠好几天了', T0 + 3 * DAY);
  rig.embedder.held = true;
  const sent = rig.embedder.batches;
  const again = rig.recall.tick();
  await until(() => rig.embedder.batches > sent);
  assert.equal(rig.embedder.batches, sent + 1, 'fixture: the new chat is with the model');
  await rig.recall.forgetAll();
  rig.embedder.release();
  await again;
  await rig.recall.flush();
  assert.deepEqual(await onDisk(rig.directory), [], 'nothing computed with the removed model comes back');
}));

test('T-293 · a crash after a memory went but before its vector did: at the next start the vector is not offered, and leaves the file', async () => withRig(async rig => {
  const cat = await chat(rig.store, 'a', '我养了一只橘猫叫团子', T0);
  const job = await chat(rig.store, 'b', '昨天面试被拒了，心里很沮丧', T0 + DAY);
  await rig.recall.tick();
  await rig.recall.flush();
  assert.deepEqual(await onDisk(rig.directory), [cat, job].sort(), 'fixture');
  // The record goes; the app stops before the vector does (no one tells recall by meaning).
  rig.store.onRecordsRemoved(null);
  assert.ok(await rig.store.delete(girl, cat));
  const fresh = await rig.restart();
  rig.embedder.held = false;
  const asked = await ask(rig, fresh, CAT);
  assert.deepEqual(asked.candidates, [], 'the first line after the start does not get it as a candidate');
  assert.deepEqual(asked.prompt, []);
  await fresh.flush();
  assert.deepEqual(await onDisk(rig.directory), [job], 'and the file loses it once her vectors are read');
}));

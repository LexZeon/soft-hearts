// 「允许记录」 off (docs/claude/2026-12-24-audit-c637-638-consent.md; the leads came from DeepSeek's c637 report, findings 1, 10 and R3):
// the switch is one for every character, so nothing kept under it is read for ANY character while it is off; what goes at that moment is
// finished before the app has quit; and nothing it took away comes back through the recycle bin while it is still off.
// Made-up characters and words only. Real stores in temporary folders; the wiring is read as its actual text (tests/helpers/wiring-source.ts).
// Reads as text (test-affected selects this test when they change): 'electron/wiring/memory-cleanup-wiring.ts', 'electron/wiring/brain-wiring.ts', 'electron/wiring/brain-companion-wiring.ts'.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHerNote } from '../electron/memory/her-note/wiring';
import { HerNoteStore } from '../electron/memory/her-note/store';
import { MovingMemoryStore } from '../electron/memory/moving-memory/store';
import { UserProfileStore, type UserProfileScope } from '../electron/memory/user-profile';
import { MemoryStore } from '../electron/memory/memory';
import { UpcomingMarks } from '../electron/memory/upcoming/marks';
import { chatRecordData, ITEM_RESTORERS } from '../electron/memory/recycle/items-wiring';
import { diaryWasCleared, eraseRecorded, keptUnreadRegistry, onRecordingOff, recordingOffSettled, recordingWentOff, type KeptUnreadRegistry } from '../electron/memory/privacy-wiring';
import { RpsStore } from '../electron/initiative/rps/store';
import { FeedRecognitionStore } from '../electron/senses/feed-recognition/store';
import { HandsStore } from '../electron/initiative/hands/store';
import { createHands } from '../electron/initiative/hands/wiring';
import { emptyHandsLedger } from '../shared/behaviors/hands/choose';
import { apart } from '../electron/foundation/quit-wait/apart';
import { settleWithin } from '../electron/foundation/settle-within';
import { WIRING_PRELUDE, wiringDeclaration } from './helpers/wiring-source';

const PROVIDER = 'claude:default';
const one: UserProfileScope = { characterId: 'card-one', providerScope: PROVIDER };
const two: UserProfileScope = { characterId: 'card-two', providerScope: PROVIDER };
async function inFolder<T>(run: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-recording-off-'));
  try { return await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const nothing = { off: null, erase: null };
const registryOf = (extra: Partial<Record<keyof KeptUnreadRegistry, unknown>> = {}) => ({ 'upcoming-plans': nothing, 'upcoming-marks': nothing, 'her-note': nothing, 'moving-memory': nothing, rps: nothing, feeding: nothing, hands: nothing, voiceprint: nothing, ...extra }) as KeptUnreadRegistry;
/** A function of the wiring, evaluated over `env`. */
function fromWiring<T>(name: string, env: Record<string, unknown>): T {
  const code = ts.transpileModule(`${WIRING_PRELUDE}\n${wiringDeclaration(name)}\nreturn ${name};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function(...Object.keys(env), code.replace(/^export /gmu, ''))(...Object.values(env)) as T;
}

test('c637-1: her page about the user is read by no character while 「允许记录」 is off, and by each of them while it is on', () => inFolder(async directory => {
  const profiles = new UserProfileStore(directory);
  await profiles.activate(one);
  const note = createHerNote(directory, { enabled: () => true, profiles, scope: () => one, messages: () => [], character: () => ({ persona: 'P', english: false }), model: () => null, lastChatAt: () => null, ask: async () => '' });
  await note.store.add(one, { text: '她写的第一页', writtenAt: 1, cutoffAt: 1 });
  await note.store.add(two, { text: '另一位写的一页', writtenAt: 1, cutoffAt: 1 });
  assert.equal(note.noteFor(one), '', 'never turned on: off');
  profiles.setEnabled(true);
  assert.equal(note.noteFor(one), '她写的第一页');
  assert.equal(note.noteFor(two), '另一位写的一页', 'on for everyone: also the one who is not the shown character');
  profiles.setEnabled(false);
  assert.equal(note.noteFor(one), '', 'off: not handed to her next opening, though the file is there');
  assert.equal(note.noteFor(two), '', 'one switch for every character');
  assert.ok(existsSync(note.store.file(two)), 'the page of a character who is not shown stays on the disk, unread');
  await profiles.settled();
  // A new run with the switch still off: the choice is read back, the pages stay unread.
  const next = new UserProfileStore(directory);
  await next.activate(two);
  const later = createHerNote(directory, { enabled: () => true, profiles: next, scope: () => two, messages: () => [], character: () => ({ persona: 'P', english: false }), model: () => null, lastChatAt: () => null, ask: async () => '' });
  assert.equal(later.noteFor(two), '');
  next.setEnabled(true);
  assert.equal(later.noteFor(two), '另一位写的一页');
  await next.settled();
}));

test('deleting what was recorded takes the promises and gestures of every character, also of those not on stage in this run', () => inFolder(async directory => {
  const folder = path.join(directory, 'hands'), ledger = { ...emptyHandsLedger(), own: 3, promises: [{ planId: 'plan-1', at: 1_700_000_000_000 }] };
  await mkdir(folder, { recursive: true });
  for (const id of ['card-one', 'card-two']) await writeFile(path.join(folder, `${id}.json`), JSON.stringify({ v: 1, ledger }) + '\n');
  await writeFile(path.join(folder, 'card-three.json'), '{ not readable');
  // no-pet-ok: the option's name (electron/initiative/hands/wiring.ts)
  const hands = createHands({ directory: () => directory, petSender: () => null, enabled: () => true, free: () => false, characterId: () => 'card-one', mood: () => null,
    send: () => true, moment: () => {}, journal: () => {}, recording: () => false, keepFirstHold: async () => true, recentPlans: () => [] } as never);
  await hands.store.load('card-one');
  assert.equal(hands.store.ledger('card-one')?.promises.length, 1);
  await hands.host.eraseRecorded();
  await hands.store.settled();
  for (const id of ['card-one', 'card-two']) {
    const kept = JSON.parse(await readFile(path.join(folder, `${id}.json`), 'utf8')).ledger;
    assert.deepEqual(kept.promises, [], id);
    assert.deepEqual({ ...kept, promises: 0 }, { ...ledger, promises: 0 }, `${id}: her own counts stay`);
  }
  assert.equal(await readFile(path.join(folder, 'card-three.json'), 'utf8'), '{ not readable', 'a file that does not read is never written over');
  hands.dispose();
}));

test('c637-10: a chat record found back brings its plan mark, also while 「允许记录」 is off (then it is only not read)', () => inFolder(async directory => {
  for (const recording of [false, true]) {
    const root = path.join(directory, String(recording));
    const memory = new MemoryStore(root); await memory.load();
    const { recordId } = await memory.beginTurn(one, { id: 'turn-1', userText: '你好', at: 1_000 });
    await memory.finishTurn(one, 'turn-1', 'complete', 1_001);
    const marks = new UpcomingMarks(root); await marks.load(); marks.add(recordId); await marks.flush();
    const stores = { profileDirectory: root, memory, upcoming: { marks }, notes: null, keywords: null, movingMemory: null, ambient: null, speechBeats: null, upcomingStore: { recording: () => recording } };
    const data = await chatRecordData(stores as never, one, recordId);
    assert.ok(data?.marks, 'the bin entry carries the mark');
    await memory.delete(one, recordId); await marks.wipe();
    const summary = { id: 'entry', characterId: one.characterId, characterName: 'One', part: 'chat-record', count: 1, label: '', deletedAt: 0, expiresAt: 999 };
    await ITEM_RESTORERS['chat-record'](summary as never, data as never, { stores: stores as never } as never);
    await marks.flush();
    assert.ok(memory.recordIds(one).includes(recordId), 'the chat itself is back either way');
    assert.equal(marks.has(recordId), true, String(recording));
  }
}));

test('R3: quitting waits for what is still being deleted, and for her page and the thing that moved her', () => inFolder(async directory => {
  const done: string[] = [];
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  void eraseRecorded(registryOf({ 'her-note': { off: null, erase: () => held.then(() => { done.push('note'); }) }, rps: { off: null, erase: () => { throw new Error('one that fails stops nothing'); } }, hands: { off: null, erase: () => Promise.reject(new Error('nor this')) } }));
  let settled = false;
  const waiting = recordingOffSettled().then(() => { settled = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false, 'still at work');
  release(); await waiting;
  assert.deepEqual(done, ['note']);
  await recordingOffSettled(); // nothing left: at once

  // The quit step as it is wired: each of these saves is on the disk when it resolves.
  const herNote = new HerNoteStore(directory), movingMemory = new MovingMemoryStore(directory);
  await herNote.add(one, { text: '她写的第一页', writtenAt: 1, cutoffAt: 1 });
  await movingMemory.add(one, { date: '2026-11-14', text: '那天的一句话', quoteRef: { at: 1, role: 'user' }, chosenAt: 1 });
  const order: string[] = [];
  const flush = fromWiring<() => Promise<void>>('flushMemoryStores', { textInvitationMemory: null, journalExtras: { readingLedger: { closing() {} }, reading: { flush() {} } }, appJournal: { flush: async () => {} },
    userProfiles: { settled: async () => { order.push('switch'); }, companionStores: () => ({ upcoming: { settled: async () => { order.push('plans'); } }, reviews: null }) }, herNote: { store: herNote }, movingMemory: { store: movingMemory }, recordingOffSettled, settleWithin, apart });
  void herNote.clear(one); void movingMemory.clear(one);
  await flush();
  assert.deepEqual(order, ['switch', 'plans']);
  assert.equal(existsSync(herNote.file(one)), false); assert.equal(existsSync(movingMemory.file(one)), false);
  // One that hangs does not hold the quit: the limit is settleWithin's.
  let limits = 0;
  const hanging = fromWiring<() => Promise<void>>('flushMemoryStores', { textInvitationMemory: null, journalExtras: { readingLedger: { closing() {} }, reading: { flush() {} } }, appJournal: { flush: async () => {} },
    userProfiles: { settled: () => new Promise(() => {}), companionStores: () => ({ upcoming: null, reviews: null }) }, herNote: undefined, movingMemory: undefined, recordingOffSettled, apart,
    settleWithin: (work: Promise<unknown>) => settleWithin(work, 0, callback => { limits++; callback(); return { clear: () => {} }; }) });
  await hanging();
  assert.ok(limits >= 1);
}));

test('c637-1: turned off, what she already read leaves her running chat too, once she is done; clearing the diary does not', async () => {
  const closed: (string | null)[] = [], waits: string[] = [];
  let quiet: (() => unknown) | null = null;
  const windows = { on: () => {} };
  const attach = fromWiring<(companion: unknown, controls: unknown) => void>('attachChatWindows', {
    companion: { onContextChange: () => {}, memory: { onTurnsRemoved: () => {}, characterOfScope: () => null } }, companionWindow: null, watchChatSeen: () => {}, onUnboundModeChanged: () => {},
    claudeChat: { close: () => {}, forgetCharacter: (id: string | null) => { closed.push(id); }, noteVisible: () => {}, prewarm: () => {} }, chatSettings: { invalidate() {} }, takeMeThere: { invalidate() {} },
    settleWhenQuiet: (what: string, action: () => unknown) => { waits.push(what); quiet = action; }, onRecordingOff, onReadGone: () => {},
    store: { current: { provider: { kind: 'none' } } } }); // no look for the program here (tests/first-day-missing-program.test.ts)
  attach(windows, windows);
  diaryWasCleared({ rps: () => {}, feeding: () => {} }, one);
  assert.deepEqual(waits, []);
  recordingWentOff(() => { throw new Error('a part is not there'); }); // she is told all the same
  assert.deepEqual(waits, ['recording-off'], 'its own kind, so it never takes the place of another change that waits');
  assert.deepEqual(closed, [], 'she is still talking: her sentence is not cut');
  quiet!();
  assert.deepEqual(closed, [null], 'every character: the switch is one for all of them');
});

// Second look (2026-12-24): 猜拳 and what she was fed are written through their own queues; turning the switch off and quitting at once must wait for them too.
test('R3: quitting waits for the game counts and the fed list to be taken off the disk', () => inFolder(async directory => {
  for (const which of ['rps', 'feeding'] as const) {
    let release!: () => void;
    const slow = new Promise<void>(resolve => { release = resolve; });
    const written: string[] = [];
    const write = async (file: string) => { await slow; written.push(path.basename(file)); };
    const rps = new RpsStore({ file: () => path.join(directory, 'rps.json'), write });
    const feeding = new FeedRecognitionStore({ file: () => path.join(directory, 'feed-recognition.json'), write });
    await rps.load(); await feeding.load();
    rps.recycleRestore('card-one', { at: 0, value: { games: [] } } as never);
    feeding.recycleRestore('card-one', { at: 0, value: { fed: [] } } as never);
    void eraseRecorded(registryOf({ [which]: keptUnreadRegistry({ rps, feeding } as never)[which] })); // each alone: neither hides the other
    let done = false;
    const waited = recordingOffSettled().then(() => { done = true; });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(done, false, `${which}: not written yet`);
    release();
    await waited;
    await Promise.all([rps.flush(), feeding.flush()]);
    assert.equal(written.length, 3, `${which}: the two made-up rows and the removal`);
  }
}));

test('the gestures of the two of you on the disk are not read while 「允许记录」 is off', () => inFolder(async directory => {
  const folder = path.join(directory, 'hands');
  const ours = { signs: [{ reach: 'high-five', answer: 'touch', when: 'parting', weight: 5 }], open: null, kept: null };
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'card-one.json'), JSON.stringify({ v: 1, ledger: { ...emptyHandsLedger(), ours } }) + '\n');
  const store = new HandsStore({ directory: () => directory });
  await store.load('card-one');
  assert.equal(store.ledger('card-one')?.ours?.signs.length, 1, 'the made-up file reads');
  assert.deepEqual(store.ours('card-one', false).signs, [], 'off: nothing of it is handed on');
  assert.equal(store.ours('card-one', true).signs.length, 1, 'on again: as it was');
}));

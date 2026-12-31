// The same kind elsewhere (docs/claude/2026-12-25-readings-held.md): a store whose file is there and cannot be opened at the start took it as empty, and wrote its own short
// list over it later, asked Claude again for what the file already had, or said that something was deleted. Real stores in a temporary folder; "held" is a
// folder in the file's place, or a read that is refused. Made-up data.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OutageLineBank } from '../electron/brain/outage-lines';
import { SpeechBeatArchive } from '../electron/brain/speech-beats/archive';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { MemoryNotes } from '../electron/memory/memory-notes/host';
import { MEMORY_NOTES_FILE, MemoryNotesStore } from '../electron/memory/memory-notes/store';
import { recycleCharacter } from '../electron/memory/recycle/character';
import { OverList } from '../electron/memory/recycle/over-list';
import { MoodWordNotes } from '../electron/mood/mood-word-notes';
import { ListenStore } from '../electron/senses/listen-together/store';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { MOOD_WAYS } from '../electron/mood/mood-words';
import { OUTAGE_LINE_KINDS } from '../shared/brain/chat-availability';
import { MEMORY_NOTES_KNOBS } from '../shared/memory/memory-notes/knobs';
import { settle, withDirectory, world } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';
import { until } from './helpers/until';

steadyClock();

async function folder(t: TestContext): Promise<string> { const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-held-')); t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 25 })); return directory; }
const hold = async (file: string) => { await rename(file, `${file}.elsewhere`); await mkdir(file); };
const letGo = async (file: string) => { await rmdir(file); await rename(`${file}.elsewhere`, file); };
const scope = { characterId: 'gene', providerScope: 'p' }, other = { characterId: 'other', providerScope: 'p' };

test('her lines for an outage: not asked for again while the file is held, and its lines are there once it opens', async t => {
  const file = path.join(await folder(t), 'outage-lines.json'), asked: string[] = [];
  const answer = JSON.stringify(Object.fromEntries(OUTAGE_LINE_KINDS.map(kind => [kind, [`甲${kind}`, `乙${kind}`]])));
  const make = () => new OutageLineBank({ file, generate: async prompt => { asked.push(prompt); return answer; } });
  const first = make(); assert.equal(await first.ensure('卡一'), 'generated'); await first.flush();
  const before = await readFile(file, 'utf8');
  await hold(file);
  const bank = make(); await bank.load();
  assert.equal(await bank.ensure('卡一'), 'failed'); assert.equal(asked.length, 1, 'no call while nobody knows what the file has');
  await letGo(file);
  assert.equal(await bank.ensure('卡一'), 'cached'); assert.equal(asked.length, 1); assert.equal(await readFile(file, 'utf8'), before);
});

test('the card\'s own mood notes: not asked for again while the file is held, and read once it opens', async t => {
  const directory = await folder(t), file = path.join(directory, 'mood-word-notes.json'), prompts: string[] = [], timers: (() => void)[] = [];
  const answer = JSON.stringify(Object.fromEntries(MOOD_WAYS.map(way => [way, '你的句子比平时短一点，先问对方，再说自己的事。'])));
  const make = () => new MoodWordNotes({ directory: () => directory, busy: () => false, later: run => { timers.push(run); }, ask: async prompt => { prompts.push(prompt); return answer; } });
  const pass = async (notes: MoodWordNotes) => { for (const run of timers.splice(0)) run(); await until(() => !(notes as unknown as { waiting: boolean }).waiting, 'the notes had their turn'); };
  const first = make(); first.want('卡一'); await pass(first); assert.equal(prompts.length, 1);
  const before = await readFile(file, 'utf8');
  await hold(file);
  const notes = make(); await notes.load();
  assert.equal(notes.want('卡一'), null); await pass(notes); assert.equal(prompts.length, 1, 'no call while nobody knows what the file has');
  await letGo(file);
  notes.want('卡一'); await pass(notes);
  assert.ok(notes.want('卡一')); assert.equal(prompts.length, 1); assert.equal(await readFile(file, 'utf8'), before);
});

test('reminders: a file held at the first look is read at a later one: what the user asked for still rings in this run', async t => {
  const file = path.join(await folder(t), 'reminders.json');
  const first = new ReminderStore(() => file); await first.load(); first.add('gene', { dueAt: 2_000, what: '喝水', guessed: false }, 1_000); await first.flush();
  await hold(file);
  const store = new ReminderStore(() => file); await store.load();
  assert.equal(store.ready, false); assert.equal(store.add('gene', { dueAt: 9_000, what: '别的', guessed: false }, 1_500), null, 'nothing is promised that cannot be kept');
  // Those looks started a read of their own: it ends while the file is still held (let go under it, it would see no file at all).
  await until(() => (store as unknown as { state: string }).state === 'unloaded', 'the last look is over');
  await letGo(file);
  await until(() => store.ready, 'it is read again');
  assert.equal(store.due('gene', 2_500).item?.what, '喝水');
});

test('what was ended for good in the bin: a held list is not written over; the two are joined once it opens', async t => {
  const directory = await folder(t), file = path.join(directory, 'over.json'), id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const first = new OverList(directory, atomicWriteFile); await first.load(); await first.add(id(1), [id(9)]);
  await hold(file);
  const list = new OverList(directory, atomicWriteFile); await list.load(); await list.add(id(2), [id(9)]);
  await letGo(file);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).over[id(9)].length, 1);
  await list.add(id(3), [id(8)]);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).over, { [id(9)]: [id(1), id(2)], [id(8)]: [id(3)] });
  assert.deepEqual(list.ids().sort(), [id(1), id(2), id(3)]);
});

test('the beats of her replies: a held file is not written over; new ones join it, and what was deleted meanwhile goes from it', async t => {
  const directory = await folder(t), file = path.join(directory, 'speech-beats.json'), beat = { beats: [{ word: 'shy' as const, at: 0 }], line: '', performanceOnly: false };
  const first = new SpeechBeatArchive(directory); await first.record(scope, 'old', beat, 1); await first.record(other, 'theirs', beat, 2);
  const before = await readFile(file, 'utf8');
  let held = true;
  const beats = new SpeechBeatArchive(directory, atomicWriteFile, name => { if (held) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return readFileSync(name, 'utf8'); }, () => {});
  await beats.record(scope, 'new', beat, 3);
  assert.equal(await readFile(file, 'utf8'), before);
  await assert.rejects(beats.opened(), 'the bin takes no copy of what is not known'); await assert.rejects(beats.removeScope(other), 'nor is it said to be gone');
  const one = beats.record(scope, 'newer', beat, 4), two = beats.record(scope, 'newest', beat, 5); held = false; await one; await two;
  const again = new SpeechBeatArchive(directory);
  for (const turn of ['old', 'new', 'newer', 'newest']) assert.ok(again.get(scope, turn), turn);
  assert.equal(again.get(other, 'theirs'), null);
});

test('notes of the chats and of what was heard together: a file that is only held stays where it is, whole, and nothing is written over it', async t => {
  const directory = await folder(t);
  for (const store of [new MemoryNotesStore(directory), new ListenStore(directory)]) {
    await mkdir(store.file);
    const value = await store.load();
    assert.equal(store.readOnly, true); await store.save(value as never);
  }
  assert.deepEqual((await readdir(directory)).sort(), ['listen-together.json', MEMORY_NOTES_FILE].sort());
});

test('the notes file held at the start: no chat is noted anew (each costs a call), and deleting a character is refused as a whole', () => withDirectory(async directory => {
  const w = await world(directory), file = path.join(directory, MEMORY_NOTES_FILE);
  await w.stores.notes!.dispose(); await hold(file);
  let calls = 0; const clock = { t: Date.UTC(2026, 10, 20) };
  const notes = new MemoryNotes({ directory, archive: w.stores.memory!, write: async () => { calls++; throw new Error('not needed'); }, userBusy: () => false, modelBusy: () => false, lastActivityAt: () => null,
    scope: () => w.scope(w.kept), now: () => clock.t, tickMs: 3_600_000 });
  await notes.start();
  for (let i = 0; i < 4; i++) { clock.t += (MEMORY_NOTES_KNOBS.pace.startDelaySeconds + MEMORY_NOTES_KNOBS.pace.spacingSeconds) * 1000; notes.core.tick(); await settle(); }
  assert.equal(calls, 0);
  w.stores.notes = notes;
  await assert.rejects(recycleCharacter(w.doomed, w.doomedName, true, w.ports()), /没能收进回收站，所以什么都没删/);
  assert.ok(w.ports().cardExists(w.doomed));
  await letGo(file); await w.dispose();
}));

test('her lines for an outage: once the held file opens, the limits it remembers still count (no call the file says is too soon)', async t => {
  const file = path.join(await folder(t), 'outage-lines.json'), asked: string[] = [];
  const answer = JSON.stringify(Object.fromEntries(OUTAGE_LINE_KINDS.map(kind => [kind, [`甲${kind}`, `乙${kind}`]])));
  const make = () => new OutageLineBank({ file, generate: async prompt => { asked.push(prompt); return answer; } });
  const first = make(); assert.equal(await first.ensure('卡一'), 'generated'); await first.flush();
  const before = await readFile(file, 'utf8');
  await hold(file);
  const bank = make(); await bank.load();
  await letGo(file);
  assert.equal(await bank.ensure('卡二'), 'limited'); assert.equal(asked.length, 1); assert.equal(await readFile(file, 'utf8'), before);
});

// c643-19, the second look (docs/claude/2026-12-25-audit-c642-643-quit.md): once Windows is ending the session the event loop never turns again, so a
// write that first waits for the disk (a folder made, a size asked) never happens at all, however it writes afterwards.
import test from 'node:test';
import { until } from './helpers/until';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LastWrites, lastWrites } from '../electron/foundation/at-once';
import { createAtomicFileWriter } from '../electron/foundation/atomic-file';
import { JournalWriter } from '../electron/memory/journal/writer';
import { MoodJudgeStore } from '../electron/mood/mood-judge/store';
import { UserProfileStore } from '../electron/memory/user-profile';
import { ReactionStore } from '../electron/mood/reactions/store';

/** The disk after every continuation `end` left has run, with no turn of the loop in between. */
const atTheEnd = <T>(end: () => void, look: () => T): Promise<T> => new Promise((resolve, reject) => {
  setImmediate(() => { end(); queueMicrotask(() => process.nextTick(() => { try { resolve(look()); } catch (error) { reject(error as Error); } })); });
});
const root = await mkdtemp(path.join(tmpdir(), 'soft-session-end-stores-'));
test.after(() => rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

// First in this file: it needs the writes to work as usual before the session ends.
test('the profile: a write its guard would refuse by now (she was let go meanwhile) does not land when the session ends', async () => {
  const directory = path.join(root, 'profiles'), atomic: { flush?: () => Promise<void> } = {};
  const store = new UserProfileStore(directory, { atomic });
  const stored = () => readdirSync(directory).filter(name => name.startsWith('profile-') && !name.endsWith('.tmp')).map(name => readFileSync(path.join(directory, name), 'utf8')).join('');
  await store.activate({ characterId: 'context-character', providerScope: 'context-provider' });
  store.setEnabled(true); await store.settled();
  const before = stored();
  atomic.flush = () => new Promise<void>(() => {});
  store.setEnabled(false);
  await new Promise(resolve => { setTimeout(resolve, 100); });
  store.dispose();
  assert.equal(await atTheEnd(() => lastWrites.begin(), stored), before);
});

test('the first line of a day, written while Windows ends the session: the day file has not been asked about yet', async () => {
  const directory = path.join(root, 'journal');
  const read = () => (existsSync(directory) ? readdirSync(directory) : []).map(name => readFileSync(path.join(directory, name), 'utf8')).join('');
  lastWrites.begin();
  const journal = new JournalWriter({ directory: () => directory, enabled: () => true });
  assert.match(await atTheEnd(() => { journal.record({ type: 'app', characterId: null, event: 'quit', version: '9.9.9', commit: null, cause: 'session-end' }); }, read), /"event":"quit"/);
  // And a day file that is already there without its last newline is still asked, without waiting.
  const name = readdirSync(directory)[0]!;
  await writeFile(path.join(directory, name), '{"cut');
  const later = new JournalWriter({ directory: () => directory, enabled: () => true });
  assert.match(await atTheEnd(() => { later.record({ type: 'journal', characterId: null, event: 'on' }); }, read), /^\{"cut\n\{[^\n]*"type":"journal"[^\n]*\n$/);
});

test('stores that make their folder before writing: what is asked while Windows ends the session is on the disk', async () => {
  lastWrites.begin();
  const directory = path.join(root, 'mood');
  const reactions = new ReactionStore({ directory: () => directory, defaultEnabled: false });
  const judge = new MoodJudgeStore({ file: () => path.join(directory, 'judge', 'mood-judge.json') });
  await reactions.load(); await judge.load();
  await atTheEnd(() => { reactions.setEnabled(true); judge.setEnabled(false); }, () => {
    assert.equal(JSON.parse(readFileSync(path.join(directory, 'reactions.json'), 'utf8')).enabled, true);
    assert.ok(existsSync(path.join(directory, 'judge', 'mood-judge.json')));
  });
});

test('a write somebody may still call off: one that is no longer wanted when the session ends does not land', async () => {
  for (const wanted of [true, false]) {
    const last = new LastWrites(), file = path.join(root, `profile-${wanted}.json`);
    await writeFile(file, 'old');
    let flushing = false;
    const flush = () => { flushing = true; return new Promise<void>(() => {}); };
    const written = createAtomicFileWriter({ last, flush, stillWanted: () => wanted })(file, 'new');
    await until(() => flushing, 'the temporary was written and the flush is blocked');
    last.begin();
    if (wanted) await written; else await assert.rejects(written);
    assert.equal(await readFile(file, 'utf8'), wanted ? 'new' : 'old');
    assert.deepEqual(readdirSync(root).filter(name => name.endsWith('.tmp')), []);
  }
});

// A save that waits for the disk before it asks for the write is lost at the end of the session: folders are made through makeFolder. What is listed
// here reads, or is a long job that the end of the session may cut as a whole.
const WAITS_ALLOWED: Readonly<Record<string, number>> = {
  'electron/cards/character-cards.ts': 1,            // load()
  'electron/cards/character-convert/service.ts': 2,  // a conversion: staged, committed or dropped as a whole
  'electron/cards/character-revision-store.ts': 1,   // load
  'electron/initiative/her-folder/store.ts': 1,      // a folder the user sees, made when she first puts something in it (not recursive)
  'electron/memory/memory.ts': 1,                    // load()
  'electron/mood/mood.ts': 1,                        // load()
  'electron/senses/watch-notes/screenshots.ts': 1,   // a frame of the screen is not to be written as the app goes (quitting deletes them all)
};

test('no save of a whole file waits to make its folder', () => {
  const found: Record<string, number> = {};
  for (const name of readdirSync('electron', { recursive: true }) as string[]) {
    const file = `electron/${name.replaceAll('\\', '/')}`;
    if (!file.endsWith('.ts') || file.startsWith('electron/foundation/')) continue;
    const source = readFileSync(file, 'utf8');
    if (!/\b(atomicWriteFile|createAtomicFileWriter|writeMoodFile|MoodFile|appendWhole)\b/.test(source)) continue;
    const count = source.match(/await mkdir\(/g)?.length ?? 0;
    if (count) found[file] = count;
  }
  assert.deepEqual(found, WAITS_ALLOWED);
});

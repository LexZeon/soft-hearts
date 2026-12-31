// 转换语言时，聊天那一段里有「允许记录」关着时说的话：带过去的那句回忆她聊天时记得，但不拿去写东西 (docs/claude/2026-12-26-together-convertoff.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CompanionService, memoryProviderScope } from '../electron/brain/companion';
import { compileCharacterPersona } from '../shared/cards/character-cards';
import { MEMORY_NOTES_FILE } from '../electron/memory/memory-notes/store';
import { UserProfileStore } from '../electron/memory/user-profile';
import { readSourceSnapshot } from '../electron/cards/character-convert/snapshot';
import type { ConversionWiring } from '../electron/cards/character-convert/electron-wiring';
import { ALL_KEPT, fakeEnglish as E, makeFixture, provider, providerScope, withDirectory, type Fixture } from './helpers/convert-fixture';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const BOOKSHOP = E('用户说最喜欢下雨天去老城区的书店。'), INTERVIEW = E('用户周五要去面试，有点紧张，她给他打气。');

async function convert(fixture: Fixture) {
  await fixture.service.start({ characterId: fixture.sourceId, language: 'en', names: ALL_KEPT });
  await fixture.service.idle();
  const done = fixture.service.view()!;
  assert.equal(done.state, 'done', done.error);
  return { characterId: done.newCardId!, providerScope };
}
/** What the diary, 「她眼中的你」 and the look-backs are written from. */
const written = (companion: CompanionService, scope: { characterId: string; providerScope: string }) =>
  companion.memory.conversationMessages(scope, 0, Date.now() + 1).map(line => line.content).join('\n');
const recalls = (companion: CompanionService, scope: { characterId: string; providerScope: string }, word: string) =>
  companion.memory.retrieve(scope, `remember the ${E(word).toLowerCase()}?`, {}, Date.now()).map(item => item.excerpt).join('\n');
/** A store that has opened no profile: it has to read the off times itself. */
const unopened = (directory: string) => (wiring: ConversionWiring): ConversionWiring => {
  const store = new UserProfileStore(path.join(directory, 'user-profiles'));
  return { ...wiring, profiles: () => store };
};
const gapsFile = (directory: string) => path.join(directory, 'user-profiles', 'recording-gaps.json');

test('only the stretch of chat with something said while 允许记录 was off stays out of what is written; she still remembers both', async () => withDirectory(async directory => {
  const fixture = await makeFixture(directory, { wiring: wiring => {
    const store = wiring.profiles()!;
    const profiles = Object.assign(Object.create(store) as typeof store, {
      withoutOffWords: <T extends { role: string }>(messages: readonly T[]) => messages.filter(message => !String((message as { content?: string }).content).includes('面试')) });
    return { ...wiring, profiles: () => profiles };
  } });
  const scope = await convert(fixture);
  assert.ok(written(fixture.companion, scope).includes(BOOKSHOP));
  assert.ok(!written(fixture.companion, scope).includes(INTERVIEW), 'the interview stretch had words said while it was off');
  assert.ok(recalls(fixture.companion, scope, '书店').includes(BOOKSHOP));
  assert.ok(recalls(fixture.companion, scope, '面试').includes(INTERVIEW), 'she still remembers it in chat');
  // Kept with the record: after a restart it is still left out (and still recalled).
  await fixture.companion.flush();
  const again = new CompanionService(directory, () => {});
  await again.load();
  assert.ok(!written(again, scope).includes(INTERVIEW));
  assert.ok(recalls(again, scope, '面试').includes(INTERVIEW));
}));

test('the off times are read from the file also when no profile was opened', async () => withDirectory(async directory => {
  const fixture = await makeFixture(directory, { wiring: unopened(directory) });
  await writeFile(gapsFile(directory), JSON.stringify({ version: 1, stretches: [{ from: 0, to: Date.now() + 60_000 }] }));
  const scope = await convert(fixture);
  assert.equal(written(fixture.companion, scope), '');
  assert.ok(recalls(fixture.companion, scope, '面试').includes(INTERVIEW));
}));

test('off times that cannot be opened: counted as off, nothing carried is written from', async () => withDirectory(async directory => {
  const fixture = await makeFixture(directory, { wiring: unopened(directory) });
  await mkdir(gapsFile(directory)); // there, and it does not open as a file
  const scope = await convert(fixture);
  assert.equal(written(fixture.companion, scope), '');
  assert.ok(recalls(fixture.companion, scope, '书店').includes(BOOKSHOP));
}));

test('no profile store to say when it was off: every stretch counts as said then', async () => withDirectory(async directory => {
  const fixture = await makeFixture(directory);
  const ports = (fixture.service as any).options.source;
  const marks = async () => (await readSourceSnapshot(fixture.sourceId, ports)).notes.map(note => note.offRecord);
  assert.deepEqual(await marks(), [undefined, undefined]);
  ports.recorded = async () => null;
  assert.deepEqual(await marks(), [true, true]);
}));

test('no off stretch: the carried records have exactly the fields they had before', async () => withDirectory(async directory => {
  const fixture = await makeFixture(directory);
  const scope = await convert(fixture);
  const lines = (await readFile(path.join(directory, 'memories.jsonl'), 'utf8')).split('\n').filter(line => line.includes(`converted-${scope.characterId}`));
  const records = lines.map(line => JSON.parse(line).record);
  assert.equal(records.length, 2);
  for (const record of records) {
    assert.deepEqual(Object.keys(record), ['id', 'scopeKey', 'conversationId', 'title', 'tags', 'category', 'manual', 'createdAt', 'updatedAt', 'lastFinishedAt', 'weight', 'weightAt', 'mentions', 'sealed', 'messages']);
    for (const message of record.messages) assert.deepEqual(Object.keys(message), ['id', 'turnId', 'role', 'content', 'createdAt', 'updatedAt', 'status']);
  }
  assert.ok(written(fixture.companion, scope).includes(BOOKSHOP));
}));

// A note from the model typed before lives under another connection's scope: asked under the current one, its chat reads as empty, which would pass as "said while on".
test('a note from an earlier model connection is judged by its own chat', async () => withDirectory(async directory => {
  const fixture = await makeFixture(directory);
  const earlier = { ...provider, model: 'typed-before' };
  const persona = compileCharacterPersona(fixture.cards.getActive());
  await fixture.companion.context(fixture.sourceId, earlier, persona);
  const turn = await fixture.companion.begin('earlier-1', '这一句是关着的时候说的话', persona, () => {}, {});
  turn.push('delta', '嗯。'); await turn.finish('complete');
  const key = fixture.companion.memory.noteScope({ characterId: fixture.sourceId, providerScope: memoryProviderScope(earlier) });
  const segment = fixture.companion.memory.noteSegments(Date.now()).find(item => item.scope === key)!;
  const file = path.join(directory, MEMORY_NOTES_FILE), stored = JSON.parse(await readFile(file, 'utf8'));
  stored.notes.push({ ...stored.notes[0], recordId: segment.id, source: 'earlier.x', body: { ...stored.notes[0].body, title: '旧连接' } });
  await writeFile(file, JSON.stringify(stored));
  const ports = (fixture.service as any).options.source;
  ports.recorded = async () => ({ withoutOffWords: (messages: readonly { content?: string }[]) => messages.filter(message => !message.content?.includes('关着的时候')) });
  const notes = (await readSourceSnapshot(fixture.sourceId, ports)).notes;
  assert.deepEqual(notes.filter(note => note.offRecord).map(note => note.recordId), [segment.id]);
  assert.equal(notes.length, 3);
}));

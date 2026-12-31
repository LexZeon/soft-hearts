// What this version writes, read by the previous one (ddc3ef8c7): going back a version after an update must not cost her memory of the user
// or what waits in the recycle bin (docs/claude/2026-12-25-night-downgrade.md). The old rules are copied here as that build has them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { profileTextFingerprint, UserProfileStore } from '../electron/memory/user-profile';
import { ReviewStore } from '../electron/memory/period-review/store';
import { readSourceProfile } from '../electron/memory/archive/readers';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';

/** ddc3ef8c7 electron/foundation/private-literal.ts: it judges what is on disk by this, and takes a web link's "s://" for drive S. */
const OLD_LITERAL = /(?:\bsk-[A-Za-z0-9._-]{8,}|Bearer\s+\S+|(?:api[_ -]?key|password|secret|token)\s*[:=]\s*\S+|[A-Za-z]:[\\/]|file:\/\/|\/Users\/|\/home\/)/i;
const scope = { characterId: 'character-a', providerScope: 'provider-a' };
const NOW = Date.parse('2026-12-26T12:00:00Z');

async function folder(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), 'older-build-'));
  try { await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
}

test('a web link she remembers or writes leaves the files readable to the previous version, and reads back as it was', () => folder(async root => {
  const directory = path.join(root, 'user-profiles');
  const said = '我常看 https://example.com/a 这个页面。';
  const wrote = '他发来 https://example.com/b 给我看。';
  const small = '记住 http://example.com';
  const store = new UserProfileStore(directory, { now: () => NOW });
  await store.activate(scope);
  store.setEnabled(true);
  const ticket = store.beginObservation(store.acceptUserMessage({ requestId: 'r', messageId: 'm', source: 'text', text: said, acceptedAt: NOW }));
  assert.ok(ticket);
  await store.completeObservation(ticket, 'r', [{ kind: 'fact', quoteStart: 0, quoteEnd: said.length }]);
  assert.equal(await store.saveDiary(store.diaryTicket()!, '2026-12-25', wrote, small), true);
  await store.settled();
  const name = (await readdir(directory)).find(file => file.startsWith('profile-') && file.endsWith('.json'))!;
  const disk = JSON.parse(await readFile(path.join(directory, name), 'utf8'));
  assert.equal(disk.entries.length, 1);
  assert.equal(disk.diary.length, 1);
  assert.deepEqual(strings(disk).filter(text => OLD_LITERAL.test(text)), [], 'the previous version refuses the whole profile for any of these');
  // It also checks that each entry's fingerprints are those of the text as written.
  assert.equal(disk.entries[0].fingerprint, profileTextFingerprint(disk.entries[0].text));
  assert.equal(disk.entries[0].key, profileTextFingerprint(disk.entries[0].source.quote));

  const again = new UserProfileStore(directory, { now: () => NOW });
  const view = (await again.activate(scope))!;
  assert.equal(view.entries[0].text, said);
  assert.equal(view.diary[0].text, wrote);
  assert.equal(view.diary[0].meme, small);
  const read = (await readSourceProfile(root, scope.characterId, scope.providerScope))!;
  assert.equal(read.entries[0].source.quote, said);
  assert.equal(read.diary[0].text, wrote);
  await again.settled();
}));

test('literal full-width slashes survive next to an encoded link, including old single-letter text', () => folder(async root => {
  const directory = path.join(root, 'user-profiles');
  const wrote = '今天练习符号 A:／ B:＼ xy:／ xy:＼ xy：／ xy：＼ xy\\uFF1A／ https://example.com';
  const first = new UserProfileStore(directory, { now: () => NOW });
  await first.activate(scope);
  first.setEnabled(true);
  assert.ok(await first.saveDiary(first.diaryTicket()!, '2026-12-25', wrote, '今天练习符号 A:／'));
  await first.settled(); first.dispose();
  const file = path.join(directory, (await readdir(directory)).find(name => name.startsWith('profile-') && name.endsWith('.json'))!);
  const bytes = await readFile(file, 'utf8');
  assert.deepEqual(strings(JSON.parse(bytes)).filter(s => OLD_LITERAL.test(s)), []);
  const previous = JSON.parse(bytes, (_, v) => typeof v === 'string' ? v.replace(/(?<=[A-Za-z]):[＼／]/gu, x => x === ':／' ? ':/' : ':\\') : v);
  assert.ok(!/[A-Z]:[\\/]/u.test(previous.diary[0].text));
  const open = async () => {
    const next = new UserProfileStore(directory, { now: () => NOW });
    const diary = (await next.activate(scope))!.diary[0];
    assert.equal(diary.text, wrote);
    assert.equal(diary.meme, '今天练习符号 A:／');
    await next.settled(); next.dispose();
  };
  await open();
  await writeFile(file, bytes.replaceAll('A\\uFF1A／', 'A:／'));
  await open();
}));

test('a web link in a look-back leaves its file readable to the previous version', () => folder(async directory => {
  const scopeId = 'a'.repeat(64), text = '这周他总提 https://example.com/c 。';
  const options = { recording: () => true, now: () => NOW };
  const store = new ReviewStore(directory, options);
  assert.equal(await store.change(scopeId, state => ({ ...state, items: [{ kind: 'week', key: '2026-12-14', text, words: [], writtenAt: NOW }] }), 'user'), true);
  const disk = JSON.parse(await readFile(store.file(scopeId), 'utf8'));
  assert.deepEqual(strings(disk).filter(value => OLD_LITERAL.test(value)), []);
  assert.equal((await new ReviewStore(directory, options).ensure(scopeId))!.items[0]!.text, text);
}));

test('after the days were shortened, the previous version (it reads only `days`) does not end what this one still keeps', () => folder(async directory => {
  const DAY = 86_400_000;
  let now = NOW;
  const bin = new MemoryRecycleBin(directory, () => now);
  await bin.load();
  await bin.setRetentionDays(30);
  await bin.put({ characterId: 'character-a', characterName: 'A', part: 'chat', count: 1, label: 'x' }, {});
  now += 5 * DAY;
  await bin.setRetentionDays(1);
  const saved = JSON.parse(await readFile(path.join(bin.directory, 'settings.json'), 'utf8'));
  const [kept] = bin.summaries();
  assert.ok(kept!.deletedAt + saved.days * DAY >= kept!.expiresAt, `an older build would delete it for good after ${saved.days} day(s)`);
  // This version still has the number that was chosen.
  const again = new MemoryRecycleBin(directory, () => now);
  await again.load();
  assert.equal(again.retentionDays, 1);
  // Lengthened again: one number, as before.
  await again.setRetentionDays(30);
  assert.deepEqual(JSON.parse(await readFile(path.join(bin.directory, 'settings.json'), 'utf8')), { version: 1, days: 30 });
}));

test('what the previous version puts in the bin after the days were shortened stays as long as that version showed', () => folder(async directory => {
  const DAY = 86_400_000;
  let now = NOW;
  const entry = { characterId: 'character-a', characterName: 'A', part: 'chat' as const, count: 1 };
  const bin = new MemoryRecycleBin(directory, () => now);
  await bin.load();
  await bin.setRetentionDays(30);
  await bin.setRetentionDays(1);
  now += DAY;
  await bin.put({ ...entry, label: 'here' }, {});
  // As ddc3ef8c7 puts an entry: the same two files, and no `ruled` (it shows `days` from settings.json, 30, as how long it stays).
  const id = '11111111-1111-4111-8111-111111111111';
  const [own] = (await readdir(bin.directory)).filter(name => name !== 'settings.json');
  const folderOfA = path.join(bin.directory, own!);
  await writeFile(path.join(folderOfA, `${id}.data.json`), JSON.stringify({ version: 1, id, data: {} }));
  await writeFile(path.join(folderOfA, `${id}.json`), JSON.stringify({ version: 1, id, ...entry, label: 'there', deletedAt: now }));
  now += 5 * DAY;
  const again = new MemoryRecycleBin(directory, () => now);
  await again.load();
  assert.deepEqual(again.summaries().map(kept => kept.label), ['there'], 'what was deleted under one day here goes, the other one stays');
  assert.equal(again.summaries()[0]!.expiresAt, again.summaries()[0]!.deletedAt + 30 * DAY);
}));

test('a full profile says so (nothing new is kept from there on)', () => folder(async directory => {
  let now = NOW;
  const store = new UserProfileStore(directory, { now: () => now });
  await store.activate(scope);
  store.setEnabled(true);
  for (let i = 0; i < 128; i++) {
    const said = `我喜欢第${i}种茶。`;
    assert.equal(store.view().full, undefined);
    const ticket = store.beginObservation(store.acceptUserMessage({ requestId: `r${i}`, messageId: `m${i}`, source: 'text', text: said, acceptedAt: now }));
    assert.ok(ticket, `entry ${i}`);
    await store.completeObservation(ticket, `r${i}`, [{ kind: 'preference', quoteStart: 0, quoteEnd: said.length }]);
    now += 1000;
  }
  assert.equal(store.view().full, true);
  // Something new is not kept and pushes nothing out; what is already there and said again is only dated anew.
  const say = async (id: string, said: string) => { const ticket = store.beginObservation(store.acceptUserMessage({ requestId: id, messageId: id, source: 'text', text: said, acceptedAt: now })); assert.ok(ticket, said);
    return store.completeObservation(ticket, id, [{ kind: 'preference', quoteStart: 0, quoteEnd: said.length }]); };
  const before = store.view().entries.map(entry => entry.text);
  assert.equal((await say('more', '我喜欢咖啡。')).added, 0);
  assert.deepEqual(store.view().entries.map(entry => entry.text), before);
  now += 1000;
  assert.equal((await say('again', '我喜欢第3种茶。')).added, 0);
  assert.deepEqual(store.view().entries.map(entry => entry.text), before);
  assert.equal(store.view().entries[3]!.updatedAt, now);
  await store.settled();
}));

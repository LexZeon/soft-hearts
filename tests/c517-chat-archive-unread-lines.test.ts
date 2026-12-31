// C-517, second round (docs/claude/2026-12-11-deepseek-c517.md「读不出的行是谁的」): a line of the chat archive that does not read takes the opening
// of a chat with it. Whatever is deleted afterwards, the memory still opens, what goes is what was deleted, and what stays is what was not.
// Real MemoryStore in a temporary folder; only the damaged bytes are made by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unreadWithoutChats, unreadWithoutScope } from '../electron/memory/archive-file';
import { MemoryStore } from '../electron/memory/memory';

const at = 1_800_000_000_000, day = 86_400_000;
const scope = { characterId: 'role', providerScope: 'provider' }, other = { characterId: 'someone', providerScope: 'provider' };
async function folder(run: (directory: string, file: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-c517-unread-'));
  try { await run(directory, path.join(directory, 'memories.jsonl')); } finally { await rm(directory, { recursive: true, force: true }); }
}
async function opened(directory: string) { const store = new MemoryStore(directory); await store.load(); return store; }
async function chat(store: MemoryStore, id: string, when: number, who = scope) {
  const { recordId } = await store.beginTurn(who, { id, userText: `${id}问的话`, at: when });
  await store.appendAssistant(who, id, `${id}答的话`, when + 1); await store.finishTurn(who, id, 'complete', when + 2);
  return recordId;
}
const said = (store: MemoryStore, who = scope) => store.list(who, { limit: 50 }, at + 99 * day).records
  .flatMap(record => store.read(who, record.id, { messageLimit: 10 }, at + 99 * day)!.messages.map(message => message.content)).sort();
const both = (...ids: string[]) => ids.flatMap(id => [`${id}问的话`, `${id}答的话`]).sort();
/** Cuts the end off the line holding what the user said in `id`; resolves to that line. */
async function damage(file: string, id: string, cut = 20): Promise<string> {
  const lines = (await readFile(file, 'utf8')).split('\n'), index = lines.findIndex(line => line.includes(`"${id}问的话"`));
  lines[index] = lines[index]!.slice(0, -cut);
  assert.throws(() => JSON.parse(lines[index]!));
  await writeFile(file, lines.join('\n'));
  return lines[index]!;
}

test('the opening of a chat does not read, and the chat before it (which that line names) is deleted: the memory opens, and every line of the other chat is still there', () => folder(async (directory, file) => {
  const first = await opened(directory);
  const before = await chat(first, '甲', at), after = await chat(first, '乙', at + 3 * day);
  assert.equal(await chat(first, '乙二', at + 3 * day + 10), after); assert.notEqual(before, after);
  const opening = await damage(file, '乙');
  assert.ok(opening.includes(`"previousId":"${before}"`), 'fixture: started by itself after a long while, so it names the one before');
  const store = await opened(directory);
  assert.deepEqual(said(store), both('甲'));
  assert.equal(await store.delete(scope, before), true);
  const text = await readFile(file, 'utf8');
  assert.ok(text.includes(`${opening}\n`), 'the line of the chat nobody deleted');
  assert.ok(['乙答的话', '乙二问的话', '乙二答的话'].every(words => text.includes(words)));
  assert.ok(!text.includes('甲问的话') && !text.includes('甲答的话'));
  const again = await opened(directory);
  assert.deepEqual(said(again), []);
  await chat(again, '丙', at + 4 * day);
  assert.deepEqual(said(await opened(directory)), both('丙'), 'chatting goes on');
}));

test('lines without a place, and nothing before them that did not read: they are kept like unreadable ones, the rest opens', () => folder(async (directory, file) => {
  const first = await opened(directory);
  await chat(first, '甲', at); await first.seal(scope); await chat(first, '乙', at + 10); await chat(first, '乙二', at + 20);
  const lines = (await readFile(file, 'utf8')).split('\n');
  // Exactly what an earlier build left behind when it dropped the opening line.
  const left = lines.filter(line => !line.includes('"乙问的话"')).join('\n');
  await writeFile(file, left);
  const store = await opened(directory);
  assert.deepEqual(said(store), both('甲'));
  assert.match(store.getNotice() ?? '', /里有 5 行读不出来/);
  assert.equal(await readFile(file, 'utf8'), left);
  await store.configure({ baseWeight: 2 }); await store.delete(scope, store.list(scope).records[0]!.id); // rewrites the file
  const text = await readFile(file, 'utf8');
  assert.ok(['乙答的话', '乙二问的话', '乙二答的话'].every(words => text.includes(words)));
  await opened(directory);
}));

test('lines without a place behind a header that does not read: it still opens', () => folder(async (directory, file) => {
  const first = await opened(directory);
  await chat(first, '甲', at); await chat(first, '甲二', at + 10);
  const lines = (await readFile(file, 'utf8')).split('\n');
  const text = [lines[0]!.slice(0, -9), ...lines.slice(2)].join('\n');
  await writeFile(file, text);
  assert.deepEqual(said(await opened(directory)), []);
  assert.equal(await readFile(file, 'utf8'), text);
}));

test('without a header, or with a line of a newer app among them, it is refused whole as before', () => folder(async (directory, file) => {
  const first = await opened(directory);
  await chat(first, '甲', at); await chat(first, '甲二', at + 10);
  const lines = (await readFile(file, 'utf8')).split('\n'), second = lines.findIndex(line => line.includes('甲二问的话'));
  for (const text of [lines.slice(second).join('\n'), [lines[0], ...lines.slice(second), '{"type":"from-a-newer-app"}', ''].join('\n'),
    [lines[0]!.replace('"version":1', '"version":2'), ...lines.slice(second)].join('\n')]) {
    await writeFile(file, text);
    await assert.rejects(opened(directory), /原文件已保留/);
    assert.equal(await readFile(file, 'utf8'), text);
  }
}));

test('a chat is deleted whose later turn does not read: what she answered in that turn goes with it', () => folder(async (directory, file) => {
  const first = await opened(directory);
  const hers = await chat(first, '甲', at); assert.equal(await chat(first, '甲二', at + 10), hers);
  await first.seal(scope); await chat(first, '乙', at + 20); await chat(first, '乙二', at + 30);
  await damage(file, '甲二'); const kept = await damage(file, '乙二');
  const store = await opened(directory);
  assert.deepEqual(said(store), both('甲', '乙'));
  assert.equal(await store.delete(scope, hers), true);
  const text = await readFile(file, 'utf8');
  assert.deepEqual(['甲问的话', '甲答的话', '甲二问的话', '甲二答的话'].filter(words => text.includes(words)), []);
  assert.ok(text.includes(`${kept}\n`) && text.includes('乙二答的话'), 'the turn of the chat nobody deleted stays');
  assert.deepEqual(said(await opened(directory)), both('乙'));
}));

test('a turn whose first line is gone altogether: its closing line says which chat it was, so it goes when that chat is deleted, and only then (DeepSeek c518)', () => folder(async (directory, file) => {
  const first = await opened(directory);
  const before = await chat(first, '甲', at), after = await chat(first, '乙', at + 3 * day);
  assert.equal(await chat(first, '乙二', at + 3 * day + 10), after); assert.equal(await chat(first, '乙三', at + 3 * day + 20), after);
  const lines = (await readFile(file, 'utf8')).split('\n');
  await writeFile(file, lines.filter(line => !line.includes('"乙二问的话"')).join('\n'));
  const store = await opened(directory);
  assert.deepEqual(said(store), both('甲', '乙', '乙三'));
  assert.equal(await store.delete(scope, before), true);
  assert.ok((await readFile(file, 'utf8')).includes('乙二答的话'), 'another chat was deleted');
  const again = await opened(directory);
  assert.equal(await again.delete(scope, after), true);
  const text = await readFile(file, 'utf8');
  assert.ok(!text.includes('乙二答的话') && !text.includes('"turnId":"乙二"'));
  assert.deepEqual(said(await opened(directory)), []);
}));

test('a reply the last session never ended: the closing line written at the next start names its chat too', () => folder(async (directory, file) => {
  const first = await opened(directory), hers = await chat(first, '甲', at);
  await first.beginTurn(scope, { id: '甲二', userText: '甲二问的话', at: at + 10 }); await first.appendAssistant(scope, '甲二', '甲二答', at + 11);
  await opened(directory);
  const last = JSON.parse((await readFile(file, 'utf8')).trimEnd().split('\n').at(-1)!);
  assert.deepEqual([last.type, last.turnId, last.recordId, last.status], ['finish', '甲二', hers, 'interrupted']);
}));

test('the same turn twice in the file is read once, whether it opens a chat or goes on in one; opening the memory does not grow the file (DeepSeek c518)', () => folder(async (directory, file) => {
  const first = await opened(directory);
  await chat(first, '甲', at); await chat(first, '甲二', at + 10); await chat(first, '甲三', at + 20);
  const lines = (await readFile(file, 'utf8')).split('\n');
  for (const id of ['甲', '甲二']) {
    const begin = lines.findIndex(line => line.includes(`"${id}问的话"`));
    for (const again of [[...lines.slice(0, begin + 1), ...lines.slice(begin)], [...lines.slice(0, -1), lines[begin]!, ''], [...lines.slice(0, -1), ...lines.slice(begin, begin + 3), '']]) {
      const text = again.join('\n');
      await writeFile(file, text);
      const store = await opened(directory);
      assert.deepEqual(said(store), both('甲', '甲二', '甲三'), id);
      assert.equal(store.getNotice(), undefined);
      await opened(directory);
      assert.equal(await readFile(file, 'utf8'), text, `${id}: nothing is added by opening it`);
    }
  }
}));

/** What builds before 2026-12-12 wrote: a closing line that does not name its chat. */
async function olderLines(file: string): Promise<void> {
  const text = await readFile(file, 'utf8');
  await writeFile(file, text.split('\n').map(line => line.startsWith('{"type":"finish"') ? line.replace(/"recordId":"[^"]*",/u, '') : line).join('\n'));
}
test('a turn that cannot be told whose it was stays (no line of it names a chat: older ones)', () => folder(async (directory, file) => {
  const first = await opened(directory);
  const hers = await chat(first, '甲', at); await chat(first, '甲二', at + 10); await olderLines(file);
  assert.ok(!/"type":"finish"[^\n]*recordId/u.test(await readFile(file, 'utf8')), 'fixture');
  await damage(file, '甲二', (await readFile(file, 'utf8')).split('\n').find(line => line.includes('"甲二问的话"'))!.length - 30); // not even the chat's id is left
  const store = await opened(directory);
  assert.equal(await store.delete(scope, hers), true);
  assert.ok((await readFile(file, 'utf8')).includes('甲二答的话'));
  await store.forgetScope(scope);
  assert.ok(!(await readFile(file, 'utf8')).includes('甲二答的话'), 'deleting all of her memory takes it');
}));

test('all of one character\'s memory goes: the turns of another one that do not read, or lost their place, stay', () => folder(async (directory, file) => {
  const first = await opened(directory);
  await chat(first, '甲', at);
  await chat(first, '她', at + 10, other); await chat(first, '她二', at + 20, other); // the second turn's line has no connection in it, only the chat's id
  await first.seal(other); await chat(first, '她三', at + 30, other); await chat(first, '她四', at + 40, other);
  // Asked, and never answered (the power went): no later line says whose this turn is, only the chat it names, which reads.
  const third = { characterId: 'third', providerScope: 'provider' };
  await chat(first, '它', at + 50, third); await first.beginTurn(third, { id: '它二', userText: '它二问的话', at: at + 60 });
  const unanswered = await damage(file, '它二');
  assert.ok(!unanswered.includes('scopeKey'), 'fixture');
  await damage(file, '甲'); await damage(file, '她二'); await damage(file, '她三'); // 她四 reads, but the chat it was in is gone
  const store = await opened(directory);
  await store.forgetScope(scope);
  const text = await readFile(file, 'utf8');
  assert.deepEqual(['她二问的话', '她二答的话', '她三问的话', '她三答的话', '她四问的话', '她四答的话', '它二问的话'].filter(words => !text.includes(words)), []);
  assert.ok(!text.includes('甲问的话') && !text.includes('甲答的话'));
  assert.deepEqual(said(await opened(directory), other), both('她'));
}));

test('naming a chat is not being part of it', () => {
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  const row = (text: string) => `${text},"cut`;
  const refers = [
    row(`{"type":"begin","recordId":"B","record":{"id":"B","scopeKey":"${a}","continuationOf":"A","messages":[]},"previousId":"A","user":{"turnId":"t9"`),
    row(`{"type":"record","record":{"id":"C","scopeKey":"${a}","mentions":[{"eventId":"t1","episodeId":"e","at":1}],"messages":[{"turnId":"t8"}]`),
  ];
  const own = [
    row(`{"type":"begin","recordId":"A","user":{"id":"m","turnId":"t2","content":"x"`),
    `{"type":"delta","scopeKey":"${a}","turnId":"t2","delta":"y","at":2}`,
    `{"type":"delta","scopeKey":"${a}","turnId":"t1","delta":"y","at":2}`,
    row(`{"type":"record","record":{"id":"A","scopeKey":"${a}"`),
  ];
  const elsewhere = [`{"type":"delta","scopeKey":"${b}","turnId":"t2","delta":"another connection used the same number","at":2}`, '{"type":"del'];
  assert.deepEqual(unreadWithoutChats([...refers, ...own, ...elsewhere], a, ['A', 't1']), [...refers, ...elsewhere]);
  const theirs = [`{"type":"delta","scopeKey":"${b}","turnId":"t5","delta":"z","at":2}`, row('{"type":"begin","recordId":"D","user":{"id":"m","turnId":"t5","content":"z"')];
  assert.deepEqual(unreadWithoutScope([...refers, ...own, '{"type":"del', ...theirs], a, []), theirs);
});

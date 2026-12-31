// C-517 (docs/claude/2026-12-11-deepseek-c517.md): the disk refuses a line of the chat archive, or takes only half of it. Nothing written
// later may be lost with the half, the reply gets an ending, the next chat starts, and what memory says is what the next start reads.
// Real MemoryStore / CompanionService / RelationshipHost in a temporary folder; only node's own appendFile / truncate fail, the way a full
// disk or a locked file makes them fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import fsp, { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { MemoryStore } from '../electron/memory/memory';
import { TurnSettlement, type TurnEnding } from '../electron/memory/turn-settlement';

const at = 1_800_000_000_000;
const scope = { characterId: 'role', providerScope: 'provider' }, other = { characterId: 'someone', providerScope: 'provider' };
const provider = { kind: 'claude' as const, baseUrl: 'https://c517.invalid/v1', model: 'fixture' };
const real = { appendFile: fsp.appendFile, truncate: fsp.truncate, rename: fsp.rename };
const full = (code = 'ENOSPC') => Object.assign(new Error(`synthetic ${code}`), { code });
const patch = (name: keyof typeof real, value: unknown) => { (fsp as unknown as Record<string, unknown>)[name] = value; syncBuiltinESMExports(); };
const restore = () => { for (const [name, value] of Object.entries(real)) patch(name as keyof typeof real, value); };

/** The next append holding `type` writes `share` of its bytes (0 none, 1 all of them) and then fails. */
function failNext(type: string, share: number): { failed(): boolean } {
  let failed = false;
  patch('appendFile', async (file: string, data: string | Buffer, options: object) => {
    const bytes = Buffer.from(data as Buffer);
    if (failed || !bytes.toString().includes(`"type":"${type}"`)) return real.appendFile(file, data, options as never);
    failed = true;
    if (share) await real.appendFile(file, bytes.subarray(0, Math.ceil(bytes.length * share)), options as never);
    throw full();
  });
  return { failed: () => failed };
}

async function folder(run: (directory: string, file: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-c517-'));
  try { await run(directory, path.join(directory, 'memories.jsonl')); }
  finally { restore(); await rm(directory, { recursive: true, force: true }); }
}
async function opened(directory: string, journal?: 'text-invitations') { const store = new MemoryStore(directory, journal); await store.load(); return store; }
async function chat(store: MemoryStore, id: string, user: string, reply: string, when: number, who = scope) {
  const { recordId } = await store.beginTurn(who, { id, userText: user, at: when });
  await store.appendAssistant(who, id, reply, when + 1);
  await store.finishTurn(who, id, 'complete', when + 2);
  return recordId;
}
const everything = (store: MemoryStore, who = scope) => store.list(who, { limit: 50 }, at + 10_000_000).records
  .map(record => store.read(who, record.id, { messageLimit: 10 }, at + 10_000_000));
const words = (store: MemoryStore, who = scope) => everything(store, who).flatMap(page => page!.messages.map(message => `${message.status}:${message.content}`));
const parses = (text: string) => text.endsWith('\n') && text.trimEnd().split('\n').every(line => { try { JSON.parse(line); return true; } catch { return false; } });

for (const [what, share] of [['refused', 0], ['half written', 0.5], ['written whole, then reported as failed', 1]] as const) {
  test(`the closing line is ${what}: the file is as it was, the reply ends without counting as complete, the next one starts, and a restart reads the same`, () => folder(async (directory, file) => {
    const store = await opened(directory);
    const told: TurnEnding[] = [], settlement = new TurnSettlement(() => true, ending => { told.push(ending); });
    await store.beginTurn(scope, { id: 'one', userText: '第一句', at }, settlement);
    await store.appendAssistant(scope, 'one', '她的回答', at + 1);
    const before = await readFile(file, 'utf8'), hit = failNext('finish', share);
    await assert.rejects(store.finishTurn(scope, 'one', 'complete', at + 2), /ENOSPC/);
    assert.ok(hit.failed());
    assert.equal(await readFile(file, 'utf8'), before, 'what the failed write left is taken back');
    assert.deepEqual(words(store), ['complete:第一句', 'interrupted:她的回答']);
    assert.deepEqual([told, settlement.standing, settlement.count()], [['error'], false, false], 'whoever waits for its ending is told, and it counts for nothing');
    assert.equal(await store.finishTurn(scope, 'one', 'complete', at + 3), false, 'it has ended: a late complete changes nothing');
    await chat(store, 'two', '第二句', '第二个回答', at + 10);
    await store.flush();
    assert.ok(parses(await readFile(file, 'utf8')));
    const again = await opened(directory);
    assert.equal(again.getNotice(), undefined);
    assert.deepEqual(everything(again), everything(store));
  }));
}

test('half of her text is written: the half goes, the reply ends as an error, the next line is whole', () => folder(async (directory, file) => {
  const store = await opened(directory);
  await store.beginTurn(scope, { id: 'one', userText: '第一句', at });
  failNext('delta', 0.6);
  await assert.rejects(store.appendAssistant(scope, 'one', '没写进去的字', at + 1), /ENOSPC/);
  await store.finishTurn(scope, 'one', 'error', at + 2);
  await store.flush();
  assert.ok(parses(await readFile(file, 'utf8')));
  assert.deepEqual(words(await opened(directory)), ['complete:第一句', 'error:']);
}));

test('taking the half back is refused as well: nothing is written after it until it works, then chatting goes on', () => folder(async (directory, file) => {
  const store = await opened(directory);
  await chat(store, 'one', '第一句', '第一个回答', at);
  const before = await readFile(file, 'utf8');
  failNext('begin', 0.5);
  patch('truncate', async () => { throw full('EPERM'); });
  await assert.rejects(store.beginTurn(scope, { id: 'two', userText: '第二句', at: at + 10 }), /ENOSPC/);
  const half = await readFile(file, 'utf8');
  assert.ok(half.length > before.length && !half.endsWith('\n'), 'the half line is there');
  await assert.rejects(store.beginTurn(scope, { id: 'two', userText: '第二句', at: at + 11 }), /EPERM/);
  assert.equal(await readFile(file, 'utf8'), half, 'no good line behind the half one');
  patch('truncate', real.truncate);
  await chat(store, 'two', '第二句', '第二个回答', at + 12);
  assert.ok(parses(await readFile(file, 'utf8')));
  assert.deepEqual(everything(await opened(directory)), everything(store));
}));

test('closing the app takes the half back; if even that was refused, the next start still opens', () => folder(async (directory, file) => {
  const store = await opened(directory);
  await chat(store, 'one', '第一句', '第一个回答', at);
  const before = await readFile(file, 'utf8');
  failNext('seal', 0.5);
  patch('truncate', async () => { throw full('EPERM'); });
  await assert.rejects(store.seal(scope), /ENOSPC/);
  await store.flush(); // never rejects
  assert.deepEqual(words(await opened(directory)), ['complete:第一句', 'complete:第一个回答']);
  await writeFile(file, before);
  const second = await opened(directory);
  failNext('seal', 0.5);
  await assert.rejects(second.seal(scope), /ENOSPC/);
  patch('truncate', real.truncate);
  await second.flush();
  assert.equal(await readFile(file, 'utf8'), before);
}));

test('bytes of somebody else behind ours are never cut away', () => folder(async (directory, file) => {
  const store = await opened(directory);
  await chat(store, 'one', '第一句', '第一个回答', at);
  const foreign = JSON.stringify({ type: 'seal', scopeKey: 'f'.repeat(64) }) + '\n';
  await real.appendFile(file, foreign);
  const before = await readFile(file, 'utf8');
  failNext('begin', 0.5);
  await assert.rejects(store.beginTurn(scope, { id: 'two', userText: '第二句', at: at + 10 }), /ENOSPC/);
  assert.ok((await readFile(file, 'utf8')).startsWith(before));
  await chat(store, 'two', '第二句', '第二个回答', at + 11);
  const again = await opened(directory);
  assert.deepEqual(everything(again), everything(store));
  assert.ok((await readFile(file, 'utf8')).split('\n').some(row => row.includes('第二句') && parses(row + '\n')), 'our next line began on a line of its own');
  assert.match(again.getNotice() ?? '', /1 行读不出来/);
}));

test('a last line that is whole but has no newline: the next line is not glued to it', () => folder(async (directory, file) => {
  await chat(await opened(directory), 'one', '第一句', '第一个回答', at);
  await writeFile(file, (await readFile(file, 'utf8')).trimEnd());
  const store = await opened(directory);
  await chat(store, 'two', '第二句', '第二个回答', at + 10);
  assert.ok(parses(await readFile(file, 'utf8')));
  assert.deepEqual(everything(await opened(directory)), everything(store));
}));

test('a line inside the archive does not read: the rest opens, the file is not touched, and the line stays through later rewrites until its own chat is deleted', () => folder(async (directory, file) => {
  const first = await opened(directory);
  const kept = await chat(first, 'one', '留下的话', '留下的回答', at);
  await first.seal(scope);
  await chat(first, 'two', '读不出的话', '它后面的回答', at + 10);
  await first.seal(scope);
  const last = await chat(first, 'three', '最后的话', '最后的回答', at + 20);
  const theirs = await chat(first, 'theirs', '别人的话', '别人的回答', at + 30, other);
  // The line that began the second chat is damaged: what follows of that reply has no place to go.
  const lines = (await readFile(file, 'utf8')).split('\n'), begin = lines.findIndex(line => line.includes('读不出的话'));
  lines[begin] = lines[begin].slice(0, -20);
  const damaged = lines.join('\n');
  await writeFile(file, damaged);
  const store = await opened(directory);
  assert.deepEqual(words(store).sort(), ['complete:最后的回答', 'complete:最后的话', 'complete:留下的回答', 'complete:留下的话'].sort());
  assert.equal(await readFile(file, 'utf8'), damaged, 'opening it changes nothing');
  assert.match(store.getNotice() ?? '', /memories\.jsonl 里有 3 行读不出来/);
  await chat(store, 'four', '之后的话', '之后的回答', at + 40, other);
  assert.equal(await store.delete(scope, last), true); // rewrites the file
  let text = await readFile(file, 'utf8');
  assert.ok(!text.includes('最后的话'), 'the deleted chat is gone');
  for (const row of lines.filter(line => line === lines[begin] || line.includes('它后面的回答'))) assert.ok(text.includes(`${row}\n`), 'the unreadable lines are still there');
  assert.equal((await opened(directory)).read(scope, kept, {}, at + 50)!.messages.length, 2);
  // "Delete her memory" takes what did not read of hers with it; another character's stays.
  const again = await opened(directory);
  await again.forgetScope(scope);
  text = await readFile(file, 'utf8');
  assert.ok(!text.includes('读不出的话') && !text.includes('它后面的回答') && !text.includes('留下的话'));
  assert.equal(again.read(other, theirs, {}, at + 50)!.messages[0].content, '别人的话');
}));

test('"delete her memory" also takes unreadable lines when no readable chat of hers is left', () => folder(async (directory, file) => {
  const first = await opened(directory);
  await chat(first, 'one', '只剩这一句', '和这个回答', at);
  await chat(first, 'theirs', '别人的一句', '别人的回答', at + 10, other);
  const lines = (await readFile(file, 'utf8')).split('\n'), theirs = lines.findIndex(line => line.includes('别人的一句'));
  lines[1] = lines[1].slice(0, -20);
  lines[theirs] = lines[theirs].slice(0, -1); // all of it but the end: whose it is can still be read
  assert.match(lines[theirs], /"scopeKey":/);
  await writeFile(file, lines.join('\n'));
  const store = await opened(directory);
  assert.deepEqual(words(store), []);
  assert.equal(await store.forgetScope(scope), 0);
  const left = await readFile(file, 'utf8');
  assert.ok(!left.includes('只剩这一句'));
  assert.ok(left.includes(`${lines[theirs]}\n`), 'what did not read of somebody else stays');
}));

test('a single deleted chat takes the unreadable lines that name it', () => folder(async (directory, file) => {
  const first = await opened(directory);
  const id = await chat(first, 'one', '要删的话', '要删的回答', at);
  const lines = (await readFile(file, 'utf8')).split('\n'), delta = lines.findIndex(line => line.includes('要删的回答'));
  lines[delta] = lines[delta].slice(0, -15);
  await writeFile(file, lines.join('\n'));
  const store = await opened(directory);
  assert.equal(await store.delete(scope, id), true);
  assert.ok(!(await readFile(file, 'utf8')).includes('要删的'));
}));

test('an older build glued a good line to a half one: the good one is read', () => folder(async (directory, file) => {
  const first = await opened(directory);
  await chat(first, 'one', '第一句', '第一个回答', at);
  const lines = (await readFile(file, 'utf8')).trimEnd().split('\n'), finish = lines.pop()!;
  await writeFile(file, `${lines.join('\n')}\n{"type":"delta","scopeKey":"${'a'.repeat(64)}","turnId":"one","delta":"半\\"句${finish}\n`);
  const store = await opened(directory);
  assert.deepEqual(words(store), ['complete:第一句', 'complete:第一个回答']);
  assert.match(store.getNotice() ?? '', /1 行读不出来/);
}));

test('the header line does not read: the chats after it still do', () => folder(async (directory, file) => {
  await chat(await opened(directory), 'one', '第一句', '第一个回答', at);
  const text = await readFile(file, 'utf8'), damaged = text.replace('{"type":"header"', '{"ty\0\0');
  await writeFile(file, damaged);
  assert.deepEqual(words(await opened(directory)), ['complete:第一句', 'complete:第一个回答']);
  assert.equal(await readFile(file, 'utf8'), damaged);
}));

test('what is not ours, or a newer app\'s, is refused whole and left as it is', () => folder(async (directory, file) => {
  await chat(await opened(directory), 'one', '第一句', '第一个回答', at);
  const good = await readFile(file, 'utf8');
  for (const text of ['unrecognized existing bytes', 'unrecognized\nexisting bytes\n', good.replace('"version":1', '"version":2'), `${good}{"type":"from-a-newer-app"}\n`, `${good}NOT_JSON\n{"type":"from-a-newer-app"}\n`]) {
    await writeFile(file, text);
    await assert.rejects(opened(directory), /原文件已保留/);
    assert.equal(await readFile(file, 'utf8'), text);
  }
}));

for (const journal of [undefined, 'text-invitations'] as const) test(`an archive nothing was ever written into (${journal ?? 'chat'}) opens empty`, () => folder(async directory => {
  const file = path.join(directory, journal ? 'text-invitations.jsonl' : 'memories.jsonl');
  for (const text of ['', '\0'.repeat(64), '{"type":"header","vers']) {
    await writeFile(file, text);
    const store = await opened(directory, journal);
    assert.equal(store.list(scope).total, 0);
    assert.ok(parses(await readFile(file, 'utf8')));
  }
}));

test('the disk takes nothing at start: the chats open all the same, and the next line goes on a line of its own', () => folder(async (directory, file) => {
  const first = await opened(directory);
  await first.beginTurn(scope, { id: 'one', userText: '第一句', at });
  await first.appendAssistant(scope, 'one', '没说完', at + 1);
  await real.appendFile(file, '{"type":"delta","scopeKey":"x","turnId":"one","del');
  patch('appendFile', async () => { throw full(); });
  patch('rename', async () => { throw full(); });
  const store = await opened(directory);
  assert.deepEqual(words(store), ['complete:第一句', 'interrupted:没说完']);
  restore();
  await chat(store, 'two', '第二句', '第二个回答', at + 10);
  assert.deepEqual(everything(await opened(directory)), everything(store));
}));

async function service(run: (her: CompanionService, directory: string) => Promise<void>) {
  await folder(async directory => {
    const her = new CompanionService(directory, () => {});
    await her.load(); await her.context('gene', provider, '原创测试角色');
    try { await run(her, directory); } finally { restore(); await her.flush(); }
  });
}
const rounds = async (her: CompanionService) => { await her.relationship.flush(); return (await her.relationship.snapshot('gene')).today.rounds; };

for (const share of [0, 0.5]) {
  test(`typed chat, closing line ${share ? 'half written' : 'refused'}: the error is told, nothing counts, the next message is an ordinary one`, () => service(async (her, directory) => {
    const turn = await her.begin('one', '你好', '原创测试角色', () => {});
    turn.push('delta', '我在。');
    const hit = failNext('finish', share);
    await assert.rejects(turn.finish('complete'), /ENOSPC/);
    assert.ok(hit.failed());
    assert.deepEqual([turn.speechMood(), turn.profileReplyAccepted?.(), await rounds(her)], [null, false, 0]);
    const next = await her.begin('two', '还在吗', '原创测试角色', () => {});
    next.push('delta', '在的。');
    await next.finish('complete');
    assert.equal(await rounds(her), 1);
    await her.flush();
    assert.deepEqual(words(await opened(directory), turn.scope), ['complete:你好', 'interrupted:我在。', 'complete:还在吗', 'complete:在的。']);
  }));

  test(`a spoken utterance, closing line ${share ? 'half written' : 'refused'}: the same`, () => service(async her => {
    const leg = { replyId: 'leg', epoch: 'fixture', kind: 'initial' as const, merged: false, inputText: '你好', priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: '你好', segments: [] };
    const say = async (id: string) => {
      const group = await her.beginVoiceGroup(id, '你好', '原创测试角色');
      const part = await group.beginLeg({ ...leg, groupId: id }, () => {});
      part.push('我在。'); await part.finish('complete');
      return { group, settle: () => group.settle({ groupId: id, epoch: 'fixture', lastSeq: 1, canonicalUserText: '你好', status: 'complete', appraisalReplyId: 'leg', unsentSequences: [] }) };
    };
    const one = await say('one');
    failNext('finish', share);
    await assert.rejects(one.settle(), /ENOSPC/);
    assert.deepEqual([one.group.speechMood(), await rounds(her)], [null, 0]);
    const two = await say('two');
    await two.settle();
    assert.equal(await rounds(her), 1);
  }));
}

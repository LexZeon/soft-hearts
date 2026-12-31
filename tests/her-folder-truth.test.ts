// 她的文件夹 says what really happened (2026-12-26): a long file is given to her in part and said so, and nothing she writes then can drop
// the rest; a folder that cannot be opened is not called empty; a block that wrote nothing is told to her next turn and noted under her reply.
// Only temporary folders; no model calls.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import type { HerFolderNoteView } from '../shared/initiative/her-folder';
import { HerFolderHost } from '../electron/initiative/her-folder/host';
import { herFolderNoteText, readHerFolderNote } from '../src/initiative/HerFolderPanel';

const temps: string[] = [];
after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = (label: string) => { const dir = mkdtempSync(path.join(os.tmpdir(), `sh-folder-truth-${label}-`)); temps.push(dir); return dir; };

async function hostIn(label: string, language: 'zh-CN' | 'en' = 'zh-CN', breaks?: (file: string) => boolean) {
  let ready = false;
  const folder = path.join(temp(label), 'gifts'), profile = temp(`${label}-profile`);
  mkdirSync(folder);
  const notes: HerFolderNoteView[] = [];
  const host = new HerFolderHost({ profileDirectory: () => profile, pickFolder: async () => folder, openPath: async () => '', broadcast: () => {},
    sendNote: (_owner, view) => notes.push(view), characterId: () => 'c1',
    ...(breaks ? { writeAtomic: async (file: string, data: string | Uint8Array) => { if (ready && breaks(file)) throw new Error('disk full'); writeFileSync(file, data); } } : {}), own: { language: () => language, characterName: () => '', desktop: () => null, documents: () => null,
      pickParent: async () => null, openPath: async () => '', owner: () => null, days: () => null, userState: () => null, unbound: () => false, dayKey: () => '', night: () => false } as never });
  await host.load();
  await host.choose();
  ready = true;
  return { host, folder, notes };
}
const block = (name: string, content: string, op = 'write') => `${JSON.stringify({ op, name })}\n${content}`;
const textOf = (turn: { instruction(s: string, e: string): string } | null) => turn!.instruction('<s>', '</s>');
const nextTurn = (host: HerFolderHost) => host.beginHint('嗯，好的')?.line ?? '';

const long = `${'前'.repeat(12_000)}后半段不能丢`;

test('a long file: she is told she sees only the start, and a whole rewrite is refused with the file untouched', async () => {
  const { host, folder, notes } = await hostIn('long');
  writeFileSync(path.join(folder, '长信.txt'), long);
  const turn = await host.beginTurn('帮我改一下文件 长信.txt');
  assert.match(textOf(turn), /只是开头/u);
  assert.match(textOf(turn), new RegExp(`${long.length}`, 'u'), 'the full length is said');
  assert.doesNotMatch(textOf(turn), /后半段不能丢/u);
  host.offer(turn, 1, block('长信.txt', '整篇换掉'));
  await host.idle();
  assert.equal(readFileSync(path.join(folder, '长信.txt'), 'utf8'), long);
  assert.equal(notes.at(-1)?.action, 'failed');
  assert.match(nextTurn(host), /长信\.txt.*没有整篇换掉/u);
  assert.equal(nextTurn(host), '', 'told once');
});

test('no spelling of the write gets around it: another case, no extension, a turn that did not show the file, a file too big to read', async () => {
  const { host, folder } = await hostIn('around');
  writeFileSync(path.join(folder, 'Long.md'), long);
  writeFileSync(path.join(folder, '巨大.md'), 'x'.repeat(300_000));
  for (const [name, file, before] of [['long.MD', 'Long.md', long], ['Long', 'Long.md', long], ['巨大.md', '巨大.md', 'x'.repeat(300_000)]] as const) {
    const turn = await host.beginTurn('帮我在文件夹里记一下');
    host.offer(turn, 1, block(name, '换掉'));
    await host.idle();
    assert.equal(readFileSync(path.join(folder, file), 'utf8'), before, name);
  }
});

test('append still adds to the end of a long file, and a short file can still be rewritten', async () => {
  const { host, folder, notes } = await hostIn('append');
  writeFileSync(path.join(folder, '长信.txt'), long);
  writeFileSync(path.join(folder, '短.txt'), '旧');
  host.offer(await host.beginTurn('帮我记在文件夹里'), 1, block('长信.txt', '又一行', 'append'));
  host.offer(await host.beginTurn('帮我记在文件夹里'), 1, block('短.txt', '新'));
  await host.idle();
  assert.equal(readFileSync(path.join(folder, '长信.txt'), 'utf8'), `${long}\n又一行`);
  assert.equal(readFileSync(path.join(folder, '短.txt'), 'utf8'), '新');
  assert.equal(notes.at(-1)?.action, 'changed');
  assert.equal(nextTurn(host), '', 'nothing failed');
});

test('a file that is not UTF-8 text (GBK) is neither shown as garbage nor rewritten by append or write', async () => {
  const { host, folder } = await hostIn('gbk');
  const gbk = Buffer.from([0xc4, 0xe3, 0xba, 0xc3]);
  writeFileSync(path.join(folder, '旧信.txt'), gbk);
  for (const op of ['append', 'write']) {
    const turn = await host.beginTurn('帮我改一下 旧信.txt');
    assert.doesNotMatch(textOf(turn), /\ufffd/u);
    assert.match(textOf(turn), /旧信\.txt」读不出/u);
    host.offer(turn, 1, block('旧信.txt', '加一句', op));
    await host.idle();
    assert.deepEqual(readFileSync(path.join(folder, '旧信.txt')), gbk, op);
  }
});

test('a folder that cannot be opened is not called empty, and the write that failed is said next turn (once), with a note under the reply', async () => {
  const { host, folder, notes } = await hostIn('gone');
  renameSync(folder, `${folder}-moved`);
  const turn = await host.beginTurn('帮我记在文件夹里');
  assert.match(textOf(turn), /打不开/u);
  assert.doesNotMatch(textOf(turn), /还是空的/u);
  host.offer(turn, 1, block('记事.md', '内容'));
  await host.idle();
  assert.equal(notes.at(-1)?.action, 'failed');
  const note = readHerFolderNote(notes.at(-1));
  assert.match(herFolderNoteText(note!, (s, ...v) => s.replace(/\{(\d)\}/gu, (_m, i) => String(v[Number(i)]))), /记事\.md/u);
  const again = await host.beginTurn('文件夹里现在有什么');
  assert.match(textOf(again), /记事\.md.*没有写进去/u);
  assert.equal(nextTurn(host), '', 'told once');
});

test('a block that does not parse, and one that arrives after the switch went off, are told to her too (English card: in English)', async () => {
  const { host } = await hostIn('said', 'en');
  host.offer(await host.beginTurn('帮我记在文件夹里'), 1, 'not a block');
  assert.match(nextTurn(host), /nothing was written/u);
  const turn = await host.beginTurn('帮我记在文件夹里');
  await host.turnOff();
  host.offer(turn, 1, block('a.md', 'x'));
  await host.idle();
  assert.match(nextTurn(host), /"a\.md" was not written/u);
});

const fill = (s: string, ...v: unknown[]) => s.replace(/\{(\d)\}/gu, (_m, i) => String(v[Number(i)]));
const noteText = (note: HerFolderNoteView) => herFolderNoteText(readHerFolderNote(note)!, fill);

test('of two names where one is inside the other, she is given the one the user said', async () => {
  const { host, folder } = await hostIn('named');
  writeFileSync(path.join(folder, '日记.md'), '甲的内容');
  writeFileSync(path.join(folder, '日记2.md'), '乙的内容');
  for (const said of ['帮我改一下文件 日记2.md', '帮我改一下文件夹里的 日记2']) {
    const text = textOf(await host.beginTurn(said));
    assert.match(text, /乙的内容/u, said);
    assert.doesNotMatch(text, /甲的内容/u, said);
  }
});

test('a folder renamed away is said to be moved, so the note offers no button that opens nothing', async () => {
  const { host, folder, notes } = await hostIn('renamed');
  const turn = await host.beginTurn('帮我记在文件夹里');
  renameSync(folder, `${folder}-moved`);
  host.offer(turn, 1, block('记事.md', '内容'));
  await host.idle();
  assert.equal(notes.at(-1)?.why, 'moved');
});

test('a delete that did nothing is not worded as a write', async () => {
  const { host, notes } = await hostIn('delete');
  host.offer(await host.beginTurn('帮我把文件夹里的删掉'), 1, block('没有这个.md', '', 'delete'));
  await host.idle();
  assert.doesNotMatch(noteText(notes.at(-1)!), /写进/u);
  assert.match(noteText(notes.at(-1)!), /回收站.*没有这个\.md/u);
  assert.match(nextTurn(host), /没有挪进回收站/u);
});

test('a block with no usable name, too late to write, leaves no empty name in what she is told', async () => {
  const { host } = await hostIn('noname');
  const turn = await host.beginTurn('帮我记在文件夹里');
  await host.turnOff();
  host.offer(turn, 1, 'not a block');
  const told = nextTurn(host);
  assert.ok(told);
  assert.doesNotMatch(told, /「」|""/u);
});

test('an error after which the file may be there is not noted as surely not written', async () => {
  const { host, folder, notes } = await hostIn('record', 'zh-CN', file => file.endsWith('her-folder.json'));
  const turn = await host.beginTurn('帮我记在文件夹里');
  host.offer(turn, 1, block('记事.md', '内容'));
  await host.idle();
  assert.equal(readFileSync(path.join(folder, '记事.md'), 'utf8'), '内容');
  assert.match(noteText(notes.at(-1)!), /没能确认/u);
});

test('a file she cannot be given: she is told up front that the app will not change it', async () => {
  const { host, folder } = await hostIn('wontchange');
  writeFileSync(path.join(folder, '巨大.md'), 'x'.repeat(300_000));
  assert.match(textOf(await host.beginTurn('改一下文件 巨大.md')), /超过 200 KB，内容这次没有给你，应用不会改它/u);
});

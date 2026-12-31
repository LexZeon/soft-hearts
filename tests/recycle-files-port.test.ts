// The recycle bin's file port (electron/memory/recycle/ports.ts filesPort): putting files back.
//  - a capture that is not whole stops before anything is removed (the message says "原文件已保留", and it has to be true);
//  - the store's forget gets the writing as its last part (around.after), so it happens inside the same step of the store's queue; putBack instead of it
//    for a store whose forget does more; a store that knows nothing of `around` still gets the files written.
// Real files in a temporary folder.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { filesPort, removeFiles } from '../electron/memory/recycle/ports';

const REL = 'things/one.json';
function setup() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'recycle-files-port-'));
  mkdirSync(path.join(root, 'things'), { recursive: true });
  writeFileSync(path.join(root, REL), 'now');
  const calls: string[] = [];
  return { root, calls, read: () => (existsSync(path.join(root, REL)) ? readFileSync(path.join(root, REL), 'utf8') : null),
    cleanup: () => { try { rmSync(root, { recursive: true, force: true }); } catch { /* temporary */ } } };
}
const captured = (text: string, rel = REL) => ({ files: { [rel]: Buffer.from(text).toString('base64') } });

test('a capture that is not whole throws before anything is removed: the file that is there stays', async () => {
  const w = setup();
  try {
    const port = filesPort<'character', string>('character', { root: () => w.root, rels: () => [REL],
      remove: async (_target, around) => { await around?.before?.(); w.calls.push('remove'); await removeFiles(w.root, [REL]); await around?.after?.(); w.calls.push(`after:${w.read()}`); },
      reloaded: () => { w.calls.push('reloaded'); } });
    for (const broken of [null, {}, { files: [] }, { files: { [REL]: 7 } }, captured('elsewhere', 'things/other.json'), captured('outside', '../outside.json')]) {
      await assert.rejects(() => port.restore('x', broken as never), /数据不完整，原文件已保留/u);
    }
    assert.deepEqual([w.calls, w.read()], [[], 'now']);
    await port.restore('x', captured('from the bin') as never);
    assert.deepEqual([w.calls, w.read()], [['remove', 'after:from the bin', 'reloaded'], 'from the bin'], 'a whole one: forgotten, written inside the same step, read again');
  } finally { w.cleanup(); }
});

test('a check that finds something else throws before anything is removed; a store that knows nothing of the hooks still gets its files back', async () => {
  const w = setup();
  try {
    const port = filesPort<'character', string>('character', { root: () => w.root, rels: () => [REL], remove: async (_target, around) => { await around?.before?.(); await removeFiles(w.root, [REL]); } });
    const seen: unknown[] = [];
    const refuse = (now: unknown) => { seen.push(now); throw new Error('newer'); };
    await assert.rejects(() => port.remove('x', null, refuse), /newer/u);
    await assert.rejects(() => port.restore('x', captured('from the bin') as never, refuse), /newer/u);
    assert.deepEqual([seen, w.read()], [[captured('now'), captured('now')], 'now'], 'the check is handed what is there, and that stays');
    await port.restore('x', captured('from the bin') as never);
    assert.equal(w.read(), 'from the bin');
  } finally { w.cleanup(); }
});

test('putBack: the store runs the write inside its own step instead of forgetting first', async () => {
  const w = setup();
  try {
    const port = filesPort<'character', string>('character', { root: () => w.root, rels: () => [REL],
      remove: async () => { w.calls.push('remove'); },
      reloaded: () => { w.calls.push('reloaded'); },
      putBack: async (target, around) => { await around.before(); w.calls.push(`putBack ${target} before:${w.read()}`); await around.after(); w.calls.push(`after:${w.read()}`); } });
    await assert.rejects(() => port.restore('x', { files: { [REL]: 7 } } as never), /数据不完整/u);
    assert.deepEqual(w.calls, [], 'a capture that is not whole never reaches the store');
    await port.restore('x', captured('from the bin') as never);
    assert.deepEqual(w.calls, ['putBack x before:now', 'after:from the bin', 'reloaded']);
  } finally { w.cleanup(); }
});

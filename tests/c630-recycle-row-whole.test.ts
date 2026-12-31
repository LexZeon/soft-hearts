// Review c630 finding 3 (docs/claude/2026-12-24-review-c630.md): a row of the recycle bin that has several files (her life and her needs, the
// three personalizations, her own folder's record) changes in all of them or in none, whichever step fails: reading, writing, a part of the
// entry that is not whole. What a running store holds in memory follows only once every file is written. Made-up data, real files.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileFlush } from '../electron/foundation/atomic-file';
import type { HeldFile } from '../electron/foundation/held-file';
import { characterFilePorts } from '../electron/memory/recycle/character-files';

const RECORD = { record: { activity: 'company', since: 1, until: 2, source: 'start' }, log: [] }, NEEDS = { day: '2026-12-24', used: [], lastStartAt: null };
const FILES = ['her-life.json', 'her-needs.json'] as const;

async function profile(t: TestContext) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c630-row-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  // Written with a space and a line end no store writes: "as it was" is then seen byte for byte.
  await writeFile(path.join(dir, FILES[0]), JSON.stringify({ version: 1, characters: { kept: RECORD, doomed: RECORD } }, null, 1) + '\n');
  await writeFile(path.join(dir, FILES[1]), JSON.stringify({ version: 1, characters: { doomed: NEEDS, kept: NEEDS } }, null, 1) + '\n');
  const told: string[] = [];
  const store = (name: string): HeldFile => ({ hold: run => run(), held: (key, value) => { told.push(`${name} ${key} ${value === undefined ? 'gone' : 'back'}`); } });
  const port = characterFilePorts(() => dir, () => ({ herLife: store('life'), herNeeds: store('needs') }), { ids: () => [], persona: () => null })['her-life'];
  const read = () => Promise.all(FILES.map(rel => readFile(path.join(dir, rel), 'utf8')));
  return { dir, told, port, read, characters: async (rel: string) => Object.keys(JSON.parse(await readFile(path.join(dir, rel), 'utf8')).characters) };
}
/** The disk refuses the writes `which` names (its temporary is taken away before it gets the file's name); the count is how many writes to that file came before. */
function refusing(t: TestContext, which: (rel: string, before: number) => boolean) {
  const run = fileFlush.run, seen = new Map<string, number>();
  t.after(() => { fileFlush.run = run; });
  fileFlush.run = async file => {
    const rel = path.basename(file).replace(/\.[0-9a-f-]{36}\.tmp$/u, ''), before = seen.get(rel) ?? 0;
    seen.set(rel, before + 1);
    if (which(rel, before)) await rm(file, { force: true });
  };
  return { stop() { fileFlush.run = run; } };
}

test('deleting her: the second file cannot be written, so the first is as it was, byte for byte, and the running stores keep her', async t => {
  const p = await profile(t), before = await p.read(), captured = await p.port.capture('doomed');
  const disk = refusing(t, rel => rel === FILES[1]);
  await assert.rejects(p.port.remove('doomed', captured));
  assert.deepEqual(await p.read(), before);
  assert.deepEqual(p.told, []);
  disk.stop();
  await p.port.remove('doomed', captured); // the next try goes through
  for (const rel of FILES) assert.deepEqual(await p.characters(rel), ['kept']);
  assert.deepEqual(p.told, ['life doomed gone', 'needs doomed gone']);
});

test('deleting her: the second file stops being readable after the check, so the first is not touched', async t => {
  const p = await profile(t), [life] = await p.read(), captured = await p.port.capture('doomed'), needs = path.join(p.dir, FILES[1]);
  await assert.rejects(p.port.remove('doomed', captured, () => { rmSync(needs, { force: true }); mkdirSync(needs); }));
  assert.equal(await readFile(path.join(p.dir, FILES[0]), 'utf8'), life);
  assert.deepEqual(p.told, []);
});

test('finding her back: the second file cannot be written, so she is in neither, a file that was not there is not left behind, and the next try brings both', async t => {
  const p = await profile(t), captured = await p.port.capture('doomed');
  await p.port.remove('doomed', captured);
  await rm(path.join(p.dir, FILES[0])); p.told.length = 0;
  const needs = await readFile(path.join(p.dir, FILES[1]), 'utf8');
  const disk = refusing(t, rel => rel === FILES[1]);
  await assert.rejects(p.port.restore('doomed', captured));
  await assert.rejects(readFile(path.join(p.dir, FILES[0])), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(p.dir, FILES[1]), 'utf8'), needs);
  assert.deepEqual(p.told, []);
  disk.stop();
  await p.port.restore('doomed', captured);
  assert.deepEqual(await p.characters(FILES[0]), ['doomed']);
  assert.deepEqual((await p.characters(FILES[1])).sort(), ['doomed', 'kept']);
  assert.deepEqual(p.told, ['life doomed back', 'needs doomed back']);
});

test('finding her back: an entry whose second part is not whole writes nothing at all', async t => {
  const p = await profile(t), captured = await p.port.capture('doomed') as { parts: Record<string, unknown> };
  await p.port.remove('doomed', captured); p.told.length = 0;
  const before = await p.read();
  await assert.rejects(p.port.restore('doomed', { parts: { ...captured.parts, [FILES[1]]: { at: 0 } } }), /不完整/u);
  assert.deepEqual(await p.read(), before);
  assert.deepEqual(p.told, []);
});

test('even the way back fails: it is said with the name of the file, and the stores still have her, so their next save writes her there again', async t => {
  const p = await profile(t), captured = await p.port.capture('doomed');
  refusing(t, (rel, before) => rel === FILES[1] || (rel === FILES[0] && before > 0));
  await assert.rejects(p.port.remove('doomed', captured), /her-life\.json 已经改过，没能写回原样；她的那一份还在回收站里/u);
  assert.deepEqual(p.told, []);
  assert.ok((await p.characters(FILES[1])).includes('doomed'));
});

test('three files in a row (the personalizations): the last one failing puts the first two back', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c630-row-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  await mkdir(dir, { recursive: true });
  const names = ['language', 'body', 'visual'].map(name => `personalize-${name}.json`);
  for (const name of names) await writeFile(path.join(dir, name), JSON.stringify({ version: 1, entries: ['kept', 'doomed'].map(characterId => ({ characterId, revision: 1, profile: {} })) }));
  const read = () => Promise.all(names.map(name => readFile(path.join(dir, name), 'utf8'))), before = await read();
  const port = characterFilePorts(() => dir, () => ({}), { ids: () => [], persona: () => null })['character-personalization'], captured = await port.capture('doomed');
  refusing(t, rel => rel === names[2]);
  await assert.rejects(port.remove('doomed', captured));
  assert.deepEqual(await read(), before);
});

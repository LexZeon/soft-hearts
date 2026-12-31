// A write cut off between its temporary and its rename (docs/claude/2026-12-25-readings-leftovers.md): deleted words do not stay in the
// profile, the only copy of a file is not thrown away, and nothing that is not ours, or behind a link, loses a byte.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createAtomicFileWriter } from '../electron/foundation/atomic-file';
import { sweepLeftoverTemps } from '../electron/foundation/leftover-temps';
import { MemoryStore } from '../electron/memory/memory';
import { leftoverOf } from '../shared/foundation/temp-names.mjs';

const temp = () => mkdtemp(path.join(os.tmpdir(), 'leftover-'));
const put = async (root: string, relative: string, text = relative) => {
  const file = path.join(root, ...relative.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  return file;
};
async function all(root: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(path.join(root, prefix), { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...await all(root, `${prefix}${entry.name}/`));
    else out.push(prefix + entry.name);
  }
  return out.sort();
}

test('after her memory is deleted no file of the profile still holds it, also one a killed save left', async () => {
  const directory = await temp();
  const secret = '编的一句话-只说给她听-7391', scope = { characterId: 'gene', providerScope: 'claude:haiku' };
  try {
    const first = new MemoryStore(directory);
    await first.load();
    const ids: string[] = [];
    for (const [turn, words, at] of [['a', secret, 1_800_000_000_000], ['b', '另一段', 1_800_000_000_000 + 3 * 86_400_000]] as const) {
      const handle = await first.beginTurn(scope, { id: turn, userText: words, at });
      await first.appendAssistant(scope, turn, '好呀', at + 1);
      await first.finishTurn(scope, turn, 'complete', at + 2);
      await first.seal(scope);
      ids.push(handle.recordId);
    }
    await first.flush();
    // The run that dies: deleting the other record writes the temporary and never renames it.
    let reached!: () => void;
    const written = new Promise<void>(resolve => { reached = resolve; });
    const dying = new MemoryStore(directory, 'conversation', createAtomicFileWriter({ rename: () => { reached(); return new Promise<void>(() => {}); } }));
    await dying.load();
    void dying.delete(scope, ids[1]!);
    await written;
    assert.ok((await all(directory)).some(name => name.endsWith('.tmp')), 'the premise: a temporary is left');
    sweepLeftoverTemps(directory); // the next start
    const next = new MemoryStore(directory);
    await next.load();
    await next.forgetScope(scope);
    await next.flush();
    const holding: string[] = [];
    for (const name of await all(directory)) if ((await readFile(path.join(directory, name), 'utf8')).includes(secret)) holding.push(name);
    assert.deepEqual(holding, []);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

const uuid = () => randomUUID();
/** One temporary as each writer names it, with the file it was written for. */
const OURS = (): [string, string][] => [
  ['memories.jsonl', `memories.jsonl.${uuid()}.tmp`],
  ['user-profiles/profile-ab.json', `user-profiles/profile-ab.json.${uuid()}.tmp`],
  ['her-day/gene.jsonl', `her-day/gene.jsonl.${uuid()}.taking`],
  ['our-things/gene/a1.png', 'our-things/gene/a1.png.0123456789ab.tmp'],
  ['motion-tag-annotations.json', 'motion-tag-annotations.json.0123456789abcdef01234567.tmp'],
  ['recycle-bin/over.json', 'recycle-bin/over.json.4321.0123abcd.tmp'],
  ['agent-channel.json', 'agent-channel.json.4321.0123abcd.tmp'],
  ['interconnect.json', 'interconnect.json.4321.1800000000000.tmp'],
  ['settings.json', 'settings.json.4321.tmp'],
  ['mood-state.json', 'mood-state.json.tmp'],
  ['app-session.json', 'app-session.json.now.tmp'],
  ['character-convert/staging/x1/job.json', `character-convert/staging/x1/job.json.${uuid()}.tmp`],
];

test('every writer’s temporary goes when its file is there, and the file is not touched', async () => {
  const root = await temp();
  try {
    const rows = OURS();
    for (const [real, left] of rows) { await put(root, real); await put(root, left); }
    assert.deepEqual(sweepLeftoverTemps(root), { removed: rows.length, kept: 0 });
    assert.deepEqual(await all(root), rows.map(row => row[0]).sort());
    for (const [real] of rows) assert.equal(await readFile(path.join(root, real), 'utf8'), real);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a temporary whose file is not there is kept beside it, and never over one kept earlier', async () => {
  const root = await temp();
  try {
    await put(root, `memories.jsonl.${uuid()}.tmp`, 'the only copy');
    await put(root, 'memories.jsonl.cut-off-1000', 'set aside earlier');
    await put(root, 'agent-channel.json.4321.0123abcd.tmp', 'a token');
    assert.deepEqual(sweepLeftoverTemps(root, 1000), { removed: 1, kept: 1 });
    assert.deepEqual(await all(root), ['memories.jsonl.cut-off-1000', 'memories.jsonl.cut-off-1001']);
    assert.equal(await readFile(path.join(root, 'memories.jsonl.cut-off-1000'), 'utf8'), 'set aside earlier');
    assert.equal(await readFile(path.join(root, 'memories.jsonl.cut-off-1001'), 'utf8'), 'the only copy');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('what is not ours stays: other names, other folders, folders of such a name, and whatever a link points at', async () => {
  const root = await temp(), elsewhere = await temp();
  try {
    const theirs = [
      'notes.tmp', 'memories.jsonl.tmp', 'memories.jsonl.old.tmp', 'memories.jsonl.123.tmp', `holiday.txt.${uuid()}.tmp`,
      `mine/memories.jsonl.${uuid()}.tmp`, `chat/memories.jsonl.${uuid()}.tmp`, 'our-things/gene/a1.png.tmp', 'hands/gene.json.tmp',
      `relationship/deeper/gene.json.${uuid()}.tmp`, `recycle-bin/gene/a.json.${uuid()}.tmp`, 'settings.json.tmp',
    ];
    for (const name of theirs) await put(root, name);
    for (const name of ['memories.jsonl', 'our-things/gene/a1.png', 'hands/gene.json', 'settings.json']) await put(root, name);
    await put(root, `rps.json.${uuid()}.tmp/inside`); // a folder, not a file
    // Links (junctions on Windows, which need no rights) in the place of folders we sweep.
    await put(elsewhere, 'gene.json'); await put(elsewhere, `gene.json.${uuid()}.tmp`);
    await put(elsewhere, `gene/a1.png.0123456789ab.tmp`);
    await symlink(elsewhere, path.join(root, 'people-things'), 'junction');
    await symlink(elsewhere, path.join(root, 'our-things', 'linked'), 'junction');
    const before = await all(elsewhere), inside = (await all(root)).filter(name => !name.startsWith('people-things') && !name.startsWith('our-things/linked'));
    assert.deepEqual(sweepLeftoverTemps(root), { removed: 0, kept: 0 });
    assert.deepEqual(await all(elsewhere), before);
    assert.deepEqual((await all(root)).filter(name => !name.startsWith('people-things') && !name.startsWith('our-things/linked')), inside);
  } finally { await rm(root, { recursive: true, force: true }); await rm(elsewhere, { recursive: true, force: true }); }
});

test('a few names that only look alike are not read as ours', () => {
  for (const name of ['memories.jsonl', 'a.tmp', 'x/.tmp', 'memories.jsonl.ABCDEF01-2345-6789-abcd-ef0123456789.tmp']) assert.equal(leftoverOf(name), null, name);
});

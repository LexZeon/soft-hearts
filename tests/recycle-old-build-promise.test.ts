// T-1969 (docs/claude/2026-12-26-codex-red-b.md): a build from before `kept` reads only `days` in settings.json, shows that as how long an
// entry stays, and marks its entries with no `ruled`. Coming back up, a later change of the days (longer or shorter, or the entry coming back
// with a found-again character) must not drop what that build promised. Real bin in a temporary folder.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryRecycleBin, recycleCharacterFolder } from '../electron/memory/memory-recycle-bin';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
const OLD = '11111111-1111-4111-8111-111111111111';
const HER = 'synthetic-a';
const input = { characterId: HER, characterName: 'A', count: 1, label: 'fixture' };

/** Day 0: the days go 30 → `chosen`. Day 28: an older build puts one entry, promising what settings.json says (30 days: until day 58). */
async function downgraded(t: TestContext, chosen: number) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bin-old-build-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const clock = { t: START };
  const open = async () => { const bin = new MemoryRecycleBin(root, () => clock.t); await bin.load(); return bin; };
  const first = await open();
  await first.setRetentionDays(30);
  await first.setRetentionDays(chosen);
  clock.t = START + 28 * DAY;
  const { days } = JSON.parse(await readFile(path.join(first.directory, 'settings.json'), 'utf8'));
  assert.equal(days, 30);
  const dir = path.join(first.directory, recycleCharacterFolder(HER));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${OLD}.data.json`), JSON.stringify({ version: 1, id: OLD, data: {} }));
  await writeFile(path.join(dir, `${OLD}.json`), JSON.stringify({ version: 1, id: OLD, ...input, part: 'chat', deletedAt: clock.t }));
  return { dir, open, clock, promised: clock.t + days * DAY };
}
const until = (bin: MemoryRecycleBin, id: string) => bin.summaries().find(entry => entry.id === id)?.expiresAt;

for (const [chosen, next] of [[1, 2], [5, 1], [1, 29]] as const) {
  test(`T-1969: after an older build, the days going ${chosen} → ${next} on day 32 keep its day-58 promise`, async t => {
    const { open, clock, promised } = await downgraded(t, chosen);
    clock.t = START + 32 * DAY;
    const bin = await open();
    await bin.setRetentionDays(next);
    assert.equal(until(bin, OLD), promised);
    assert.equal(until(await open(), OLD), promised);
    // A second change later on, and an older build again: still there, and settings.json still tells it at least that long.
    clock.t = START + 40 * DAY;
    const later = await open();
    await later.setRetentionDays(chosen);
    assert.equal(until(await open(), OLD), promised);
    const saved = JSON.parse(await readFile(path.join(later.directory, 'settings.json'), 'utf8'));
    assert.ok(saved.days * DAY >= promised - (START + 28 * DAY), `an older build reads ${saved.days}`);
    clock.t = promised + 1;
    assert.equal((await open()).summaries().length, 0, 'then it goes');
  });
}

test('T-1969: what this build puts in is not stretched to the older build’s days', async t => {
  const { open, clock } = await downgraded(t, 1);
  const bin = await open(); // the same day as the older build’s entry, so the same stretch of time
  const mine = await bin.put({ ...input, part: 'chat' }, {});
  await bin.setRetentionDays(2);
  assert.equal(until(bin, mine.id), mine.deletedAt + 2 * DAY);
});

test('T-1969: an older build’s entry carried inside a deleted character keeps its date when she is found again', async t => {
  const { open, clock, promised } = await downgraded(t, 5);
  clock.t = START + 29 * DAY;
  const bin = await open();
  const carried = await bin.rawEntries(HER);
  for (const one of carried) await bin.remove(one.id, true);
  await bin.put({ ...input, part: 'character' }, { entries: carried.map(one => one.raw) });
  clock.t = START + 32 * DAY;
  await (await open()).setRetentionDays(6);
  clock.t = START + 33 * DAY;
  const later = await open();
  await later.adoptRaw(HER, carried.map(one => one.raw));
  assert.equal(until(later, OLD), promised);
});

// A readable but unrecognised summary does not make the other entries unavailable.
// Only a refusal due to list readiness is this regression. Other exceptions still escape.
async function canChangeWithDamage(bin: MemoryRecycleBin) {
  await assert.doesNotReject(async () => {
    assert.equal(await bin.setRetentionDays(2), 2);
  }, (error: unknown) => error instanceof Error && error.message === '回收站里有些内容现在读不到，到期清理已暂停，保留天数没有改。请过一会儿再试。',
  'damaged bytes must not block a retention change for the rest of the bin');
  assert.equal(bin.retentionDays, 2, 'the new retention applies even while the damaged summary stays');
}

for (const issue of ['held', 'truncated', 'schema', 'wrong-id', 'wrong-owner', 'folder', 'root', 'duplicate'] as const) {
  test('C-818 #3: temporary trouble pauses changes, damaged bytes do not; preserve the old promise: ' + issue, async t => {
    const { dir, open, clock, promised } = await downgraded(t, 1);
    clock.t = START + 32 * DAY;
    const file = path.join(dir, OLD + '.json'), root = path.dirname(dir), settings = path.join(root, 'settings.json');
    const before = await readFile(settings), saved = await readFile(file);
    const meta = JSON.parse(saved.toString('utf8')), other = path.join(root, 'synthetic-b');
    const target = issue === 'root' ? root : file;
    if (issue === 'duplicate') {
      await mkdir(other);
      await writeFile(path.join(other, OLD + '.json'), JSON.stringify({ ...meta, characterId: 'synthetic-b' }));
      await writeFile(path.join(other, OLD + '.data.json'), '{}');
    } else if (issue !== 'folder') {
      await rename(target, target + '.saved');
      if (issue === 'held') await mkdir(target); // readFile fails without changing machine permissions
      else await writeFile(target, issue === 'schema' ? '{}' : issue === 'wrong-id' ? JSON.stringify({ ...meta, id: OLD.replace(/^1/, '2') })
        : issue === 'wrong-owner' ? JSON.stringify({ ...meta, characterId: 'synthetic-b' }) : '{');
    }
    const bin = await open(), initialDays = bin.retentionDays;
    // The directory remains a directory. Make the real readdir fail at the read boundary.
    const io = bin as unknown as { namesIn(folder: string): Promise<string[]> };
    const names = io.namesIn;
    if (issue === 'folder') { io.namesIn = () => readdir(file); await bin.load(); }
    const held = issue === 'held' || issue === 'root' || issue === 'folder';
    assert.equal(until(bin, OLD), undefined);
    if (held) {
      await assert.rejects(bin.setRetentionDays(2), /有些内容现在读不到，到期清理已暂停，保留天数没有改/);
      if (issue !== 'root') assert.deepEqual(await readFile(settings), before);
      assert.equal(bin.retentionDays, initialDays);
    } else {
      await canChangeWithDamage(bin);
      assert.equal(until(bin, OLD), undefined);
    }
    if (issue === 'folder') io.namesIn = names;
    else if (issue === 'duplicate') await rm(other, { recursive: true });
    else { await rm(target, { recursive: true }); await rename(target + '.saved', target); }
    if (held) assert.equal(await bin.setRetentionDays(2), 2);
    else await bin.load();
    assert.equal(until(bin, OLD), promised);
    assert.equal(until(await open(), OLD), promised);
  });
}

test('C-816 #3: a partial reload invalidates a previous complete list before queued changes or orphan sweeps', async t => {
  const { dir, open } = await downgraded(t, 1), bin = await open();
  const bad = path.join(dir, OLD.replace(/^1/, '3') + '.json');
  const orphan = path.join(dir, OLD.replace(/^1/, '4') + '.data.json');
  await mkdir(bad);
  await writeFile(orphan, 'orphan');
  const loading = bin.load(), change = bin.setRetentionDays(2);
  await loading;
  await assert.rejects(change, /有些内容现在读不到，到期清理已暂停，保留天数没有改/);
  await assert.rejects(readFile(bad));
  assert.ok((await readdir(dir)).includes(path.basename(orphan)), 'a partial list must not sweep an unpaired data file');
  assert.equal(await readFile(orphan, 'utf8'), 'orphan');
  await rm(bad, { recursive: true });
  const id = OLD.replace(/^1/, '5'), lone = path.join(dir, id + '.json');
  await writeFile(lone, JSON.stringify({ ...JSON.parse(await readFile(path.join(dir, OLD + '.json'), 'utf8')), id }));
  await bin.load();
  assert.equal(until(bin, id), undefined, 'a readable orphan cannot be restored');
  await assert.rejects(readFile(lone), { code: 'ENOENT' });
  await assert.rejects(readFile(orphan), { code: 'ENOENT' });
  assert.equal(await bin.setRetentionDays(2), 2);
});

test('C-818 #3: damaged standalone summary stays, and a new lock after load blocks changing days', async t => {
  const { dir, open } = await downgraded(t, 1);
  const broken = path.join(dir, OLD.replace(/^1/, '3') + '.json');
  await writeFile(broken, '{');
  const bin = await open(), file = path.join(dir, OLD + '.json');
  assert.ok((await readdir(dir)).includes(path.basename(broken)), 'an unreadable summary body must be preserved without a data file');
  assert.equal(await readFile(broken, 'utf8'), '{');
  await rename(file, file + '.saved'); await mkdir(file);
  await assert.rejects(bin.setRetentionDays(2), /有些内容现在读不到，到期清理已暂停，保留天数没有改/);
  await rm(file, { recursive: true }); await rename(file + '.saved', file);
  await canChangeWithDamage(bin);
  assert.ok((await readdir(dir)).includes(path.basename(broken)), 'changing days must not remove the damaged summary');
  assert.equal(await readFile(broken, 'utf8'), '{');
});

for (const recovers of [false, true]) test('C-818 #3: bounded timer retry, recovers=' + recovers, async t => {
  const { dir, open, promised } = await downgraded(t, 1), bin = await open();
  const pending: (() => void)[] = [], delays: number[] = [];
  const fixture = bin as unknown as { retryAfter(ms: number, run: () => void): () => void; queue: Promise<unknown> };
  fixture.retryAfter = (ms, run) => {
    delays.push(ms); pending.push(run);
    return () => { const i = pending.indexOf(run); if (i >= 0) pending.splice(i, 1); };
  };
  const file = path.join(dir, OLD + '.json');
  await rename(file, file + '.saved'); await mkdir(file);
  await bin.load();
  for (let i = 0; i < (recovers ? 2 : 3); i++) {
    assert.equal(pending.length, 1);
    if (recovers && i === 1) { await rm(file, { recursive: true }); await rename(file + '.saved', file); }
    pending.shift()!(); await fixture.queue;
  }
  // Timer callbacks are protected by a catch. Check their effects here, outside that catch.
  assert.deepEqual(delays, recovers ? [500, 1500] : [500, 1500, 4000]);
  assert.equal(pending.length, 0);
  assert.equal(until(bin, OLD), recovers ? promised : undefined);
});

test('C-819 #3: after a partial root with missing settings, re-read its promise before changing the days', async t => {
  const { dir, open, clock, promised } = await downgraded(t, 1);
  clock.t = START + 32 * DAY;
  const root = path.dirname(dir);
  await rename(root, root + '.saved');
  await mkdir(root);
  await mkdir(dir);
  await mkdir(path.join(dir, OLD + '.json')); // readFile on a directory really fails
  const bin = await open();
  await assert.rejects(bin.setRetentionDays(2), /有些内容现在读不到，到期清理已暂停，保留天数没有改/);
  await rename(root, root + '.partial');
  await rename(root + '.saved', root);
  await bin.setRetentionDays(2);
  assert.equal(until(bin, OLD), promised);
  assert.equal(until(await open(), OLD), promised);
});

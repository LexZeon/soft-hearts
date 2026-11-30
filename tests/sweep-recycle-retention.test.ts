// 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, item 2): when the recycle bin's retention setting cannot be read, the bin
// must not purge with the 7-day default (that deletes for good what the user asked to keep 30 days). It keeps the longest retention any
// setting allows (or the last one it knew) until the setting reads again. Real bin in a temporary folder; the failure is a real file that
// does not read (a folder where settings.json should be, or broken JSON).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryRecycleBin, RECYCLE_DEFAULT_DAYS, RECYCLE_MAX_DAYS } from '../electron/memory/memory-recycle-bin';

const DAY = 86_400_000;
const entry = { characterId: '11111111-2222-4333-8444-555555555555', characterName: '她', part: 'chat' as const, count: 1, label: '聊天记忆 1 段' };

async function binWithThirtyDays(dir: string, clock: { t: number }) {
  const bin = new MemoryRecycleBin(dir, () => clock.t); await bin.load();
  await bin.setRetentionDays(30);
  await bin.put(entry, { kind: 'chat', providerScope: 'p', records: [] });
  return bin;
}

for (const broken of ['folder', 'json'] as const) {
  test(`retention setting unreadable (${broken}): ten days later nothing the user kept for 30 days is deleted`, async t => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-recycle-')); t.after(() => rm(dir, { recursive: true, force: true }));
    const clock = { t: 1_800_000_000_000 };
    await binWithThirtyDays(dir, clock);
    const settings = path.join(dir, 'recycle-bin', 'settings.json');
    await rm(settings);
    if (broken === 'folder') await mkdir(settings); else await writeFile(settings, '{"version":1,"da');
    clock.t += 10 * DAY;
    const later = new MemoryRecycleBin(dir, () => clock.t); await later.load();
    assert.equal(later.summaries().length, 1, 'the entry is still there');
    assert.ok(later.retentionDays >= 30, `never shorter than what the user may have set (was ${later.retentionDays})`);
    clock.t += 21 * DAY; // 31 days after the deletion: past what any setting allows
    assert.equal(await later.purge(), 1, 'past the longest allowed retention it goes as before');
  });
}

test('no settings file at all: the default 7 days, as before (success path unchanged)', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-recycle-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const clock = { t: 1_800_000_000_000 };
  const bin = new MemoryRecycleBin(dir, () => clock.t); await bin.load();
  assert.equal(bin.retentionDays, RECYCLE_DEFAULT_DAYS);
  await bin.put(entry, { kind: 'chat', providerScope: 'p', records: [] });
  clock.t += (RECYCLE_DEFAULT_DAYS + 1) * DAY;
  const later = new MemoryRecycleBin(dir, () => clock.t); await later.load();
  assert.equal(later.summaries().length, 0, 'expired under the default and purged');
  assert.equal(RECYCLE_MAX_DAYS, 30);
});

test('a setting that reads keeps being used; a later unreadable read keeps the last known value', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-recycle-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const clock = { t: 1_800_000_000_000 };
  const bin = new MemoryRecycleBin(dir, () => clock.t); await bin.load();
  await bin.setRetentionDays(12);
  await writeFile(path.join(dir, 'recycle-bin', 'settings.json'), 'not json');
  await bin.load();
  assert.equal(bin.retentionDays, 12, 'the last value it knew, not 7 and not 30');
});

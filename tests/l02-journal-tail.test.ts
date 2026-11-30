// L-02 #3 (docs/claude/2026-11-26-l02-power-cut.md; the lead came from DeepSeek's L-02 report): the experience journal only appends.
// A power cut, a killed process or a full disk can leave the last line without its newline (or as zeros); before, the next line was
// glued onto it and both were unreadable, and so was every later line that day. Now the writer starts a fresh line first and leaves the
// damaged bytes exactly as they were. Real JournalWriter, a real temporary folder.
import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { JournalWriter, nodeJournalFs, type JournalFs } from '../electron/memory/journal/writer';
import { buildJournalEntry, readJournalLine, type JournalInput } from '../shared/memory/journal';

async function folder(t: TestContext): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sh-l02-journal-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = path.join(root, 'journal'); await mkdir(directory);
  return directory;
}
const NOON = new Date(2026, 10, 27, 12, 0).getTime();
const label = (characterId = 'gene'): JournalInput => ({ type: 'mood-label', characterId, from: 'calm', to: 'content' });
const complete = JSON.stringify(buildJournalEntry(label('earlier'), NOON - 60_000)) + '\n';
const readable = async (file: string) => (await readFile(file, 'utf8')).split('\n').map(line => readJournalLine(line)).filter(Boolean);

for (const [what, damaged] of [
  ['half a line (no newline)', complete + complete.slice(0, 30)],
  ['zeros where the last line should be (NTFS after a cut)', complete + '\0'.repeat(40)],
  ['a cut in the middle of a character', complete + Buffer.from('{"v":1,"type":"note","text":"她').subarray(0, 29).toString('latin1')],
] as const) {
  test(`L-02 · after ${what}, the next moment is kept readable and the damaged bytes stay as they were`, async t => {
    const directory = await folder(t), file = path.join(directory, '2026-11-27.jsonl');
    await writeFile(file, damaged, 'latin1');
    const before = await readFile(file);
    const writer = new JournalWriter({ directory: () => directory, enabled: () => true, clock: () => NOON });
    writer.record(label());
    writer.record(label('momo'));
    await writer.flush();
    const after = await readFile(file);
    assert.ok(after.subarray(0, before.length).equals(before), 'appended only: the damaged line is not changed or removed');
    const entries = await readable(file);
    assert.deepEqual(entries.map(entry => entry!.characterId), ['earlier', 'gene', 'momo'], 'both new moments read back');
    const restarted = new JournalWriter({ directory: () => directory, enabled: () => true, clock: () => NOON });
    await restarted.loadRecent();
    assert.deepEqual(restarted.recent().map(entry => entry.characterId), ['earlier', 'gene', 'momo'], '"刚才发生了什么" shows them');
  });
}

test('L-02 · a file that ends with its newline gets no extra one (the format is unchanged)', async t => {
  const directory = await folder(t), file = path.join(directory, '2026-11-27.jsonl');
  await writeFile(file, complete);
  const writer = new JournalWriter({ directory: () => directory, enabled: () => true, clock: () => NOON });
  const entry = writer.record(label())!;
  await writer.flush();
  assert.equal(await readFile(file, 'utf8'), complete + JSON.stringify(entry) + '\n');
});

test('L-02 · the fresh line counts against the daily ceiling: a damaged day near its limit never goes over', async t => {
  const directory = await folder(t), file = path.join(directory, '2026-11-27.jsonl'), limit = 2048;
  const marker = JSON.stringify(buildJournalEntry({ type: 'truncated', characterId: null, day: '2026-11-27' }, NOON)) + '\n';
  await writeFile(file, Buffer.alloc(limit - Buffer.byteLength(marker), 0x20)); // exactly a marker's room left, and no newline
  const writer = new JournalWriter({ directory: () => directory, enabled: () => true, clock: () => NOON, dayLimitBytes: limit });
  writer.record(label()); await writer.flush();
  assert.equal((await readFile(file)).length, limit - Buffer.byteLength(marker), 'the marker plus the newline would not fit: nothing more');
  assert.equal(writer.status().truncatedToday, true);
});

test('L-02 · an append that failed halfway in this run does not swallow the next moment', async t => {
  const directory = await folder(t), file = path.join(directory, '2026-11-27.jsonl');
  let failNext = true;
  const fs: JournalFs = { ...nodeJournalFs, append: async (target, text) => {
    if (failNext && text.length > 1) { failNext = false; await appendFile(target, text.slice(0, 25)); throw Object.assign(new Error('synthetic ENOSPC'), { code: 'ENOSPC' }); }
    await nodeJournalFs.append(target, text);
  } };
  const writer = new JournalWriter({ directory: () => directory, enabled: () => true, clock: () => NOON, fs });
  writer.record(label('lost'));
  await writer.flush();
  assert.equal(writer.status().failure, 'ENOSPC');
  writer.record(label('kept'));
  await writer.flush();
  assert.deepEqual((await readable(file)).map(entry => entry!.characterId), ['kept']);
  assert.equal(writer.status().failure, null);
});

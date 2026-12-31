// The month's Drama 3 spending never starts over because its file could not be read or written for a while, or because the computer's clock
// went back (docs/claude/2026-12-24-spending-record-survives.md). Real files in a throw-away folder; nothing paid is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { budgetedFishSynthesizer, FishBudget, FISH_USAGE_FILE, type FishBudgetOptions } from '../electron/voice/fish-voice-host';
import { validateTtsConfig } from '../electron/voice/tts';
import { fishBudgetExhausted, validFishBudgetView, type FishBudgetView } from '../shared/voice/fish-voice';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { until as waitUntil } from './helpers/until';

const DECEMBER = new Date('2026-12-20T10:00:00');
const cap = 10; // $10
const saved = (month: string, spentMicroUsd: number) => JSON.stringify({ version: 1, month, bytes: spentMicroUsd / 50, spentMicroUsd, noticedMonth: null });

async function world(t: { after(run: () => unknown): void }, content: string | null, options: Partial<FishBudgetOptions> = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fish-record-'));
  const file = path.join(directory, FISH_USAGE_FILE);
  if (content !== null) await writeFile(file, content);
  const fail = { read: false, write: false };
  const clock = { now: DECEMBER };
  const pushes: FishBudgetView[] = [], budgets: FishBudget[] = [];
  const open = () => {
    const budget = new FishBudget({
      directory: () => directory, now: () => clock.now, publish: view => pushes.push(view), retryMs: [5],
      read: name => { if (fail.read) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return readFileSync(name, 'utf8'); },
      write: async (name, data) => { if (fail.write) throw Object.assign(new Error('locked'), { code: 'EPERM' }); await atomicWriteFile(name, data); },
      ...options,
    });
    budgets.push(budget);
    return budget;
  };
  t.after(async () => { fail.read = fail.write = false; for (const b of budgets) { b.dispose?.(); await b.flush(); } await rm(directory, { recursive: true, force: true }); });
  const disk = async () => JSON.parse(await readFile(file, 'utf8')) as { month: string; spentMicroUsd: number };
  return { directory, file, fail, clock, pushes, open, disk };
}
const until = (done: () => unknown) => waitUntil(done);

test('no file at all is the first use: zero, admitted under a limit, nothing said', async t => {
  const w = await world(t, null), budget = w.open();
  assert.deepEqual(budget.view(), { month: '2026-12', bytes: 0, spentMicroUsd: 0 });
  assert.equal(budget.admit(cap), true);
});

test('a record that cannot be opened is not zero: a limit holds, no limit still speaks, and it is not written over', async t => {
  const w = await world(t, saved('2026-12', 9_000_000));
  w.fail.read = true;
  const budget = w.open();
  assert.equal(budget.admit(cap, 'a'), false, 'a set limit is not quietly passed');
  assert.equal(budget.view().unreadable, true);
  assert.equal(validFishBudgetView(budget.view())!.unreadable, true, 'the windows get it');
  assert.equal(fishBudgetExhausted(budget.view(), cap, DECEMBER), true, 'so the window reads in her instrument voice instead');
  assert.equal(fishBudgetExhausted(budget.view(), 0, DECEMBER), false);
  assert.equal(budget.admit(0, 'b'), true, 'no limit: she keeps her voice');
  budget.record(1000, 0, 'b');
  await budget.flush();
  assert.equal((await w.disk()).spentMicroUsd, 9_000_000, 'the record is as it was');
  // It opens again: what was on disk and what was spent meanwhile are both there, on disk too, and the windows are told.
  w.fail.read = false;
  await until(() => w.pushes.some(view => !view.unreadable && view.spentMicroUsd === 9_050_000));
  await until(async () => (await w.disk()).spentMicroUsd === 9_050_000);
  assert.equal(budget.view().unreadable, undefined);
  assert.equal(w.open().view().spentMicroUsd, 9_050_000);
});

test('the refusal says the record cannot be read, not that the month is used up', async t => {
  const w = await world(t, saved('2026-12', 0));
  w.fail.read = true;
  const synth = budgetedFishSynthesizer(w.open(), (async () => { throw new Error('sent'); }) as never);
  await assert.rejects(synth(validateTtsConfig({ provider: 'fish', fishApiKey: 'not-a-key', fishMonthlyCapUsd: cap }), '嗯', new AbortController().signal, () => {}), /读写不了/);
});

for (const [name, content] of [['not JSON', '{"version":1,"month":"2026-'], ['not a record', '{"version":1,"month":"2026-12","bytes":-3}']] as const)
  test(`a damaged record (${name}) is kept beside, the limit holds for that month, also after a restart`, async t => {
    const w = await world(t, content), budget = w.open();
    assert.equal(budget.admit(cap, 'a'), false);
    assert.equal(budget.admit(0, 'a'), true);
    budget.record(1000, 0, 'a');
    await budget.flush();
    const kept = (await readdir(w.directory)).filter(f => f.startsWith(`${FISH_USAGE_FILE}.unreadable-`));
    assert.equal(kept.length, 1);
    assert.equal(await readFile(path.join(w.directory, kept[0]), 'utf8'), content);
    const again = w.open();
    assert.equal(again.admit(cap), false, 'the month is still not known');
    assert.equal(again.view().spentMicroUsd, 50_000);
    w.clock.now = new Date('2027-01-02T10:00:00');
    assert.equal(again.admit(cap), true, 'the next month is known from its start');
    assert.equal(again.view().unreadable, undefined);
  });

test('a damaged record that cannot be copied beside is left exactly as it is', async t => {
  const w = await world(t, 'garbage', { keepAside: () => { throw new Error('disk full'); } }), budget = w.open();
  assert.equal(budget.admit(cap), false);
  budget.record(1000, 0);
  await budget.flush();
  assert.equal(await readFile(w.file, 'utf8'), 'garbage');
});

test('what could not be written is written as soon as it can be, without another sentence', async t => {
  const w = await world(t, saved('2026-12', 1_000_000)), budget = w.open();
  w.fail.write = true;
  budget.record(1000, cap);
  await budget.flush();
  assert.equal((await w.disk()).spentMicroUsd, 1_000_000);
  w.fail.write = false;
  await until(async () => (await w.disk()).spentMicroUsd === 1_050_000);
});

test('quitting tries the write once more', async t => {
  const w = await world(t, null, { retryMs: [60_000] }), budget = w.open();
  w.fail.write = true;
  budget.record(1000, cap);
  await budget.flush();
  w.fail.write = false;
  await budget.saveUnsaved();
  assert.equal((await w.disk()).spentMicroUsd, 50_000);
});

test('the clock set back a month keeps the record, counts into it, and coming forward again finds it', async t => {
  const w = await world(t, saved('2026-12', 9_000_000)), budget = w.open();
  w.clock.now = new Date('2026-11-05T10:00:00');
  for (const b of [budget, w.open()]) {
    assert.deepEqual([b.view().month, b.view().spentMicroUsd], ['2026-11', 9_000_000], 'shown as the clock\'s month, so the windows count it');
    assert.equal(fishBudgetExhausted(b.view(), 9, w.clock.now), true);
    assert.equal(b.admit(9), false);
  }
  budget.record(1000, cap);
  await budget.flush();
  assert.equal((await w.disk()).month, '2026-12', 'the month on disk only moves forward');
  w.clock.now = DECEMBER;
  assert.ok(budget.view().spentMicroUsd > 9_000_000);
  assert.ok(w.open().view().spentMicroUsd > 9_000_000);
});

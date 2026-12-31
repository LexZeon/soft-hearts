// Ways found to make the Drama 3 spending record remember less than was spent (review of docs/claude/2026-12-24-spending-record-survives.md):
// two writes in flight, the clock thrown forward and brought back, a read-only record under a limit, the launch price with the clock set back.
// Real files, a real read-only attribute and a real second process; nothing paid is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { budgetedFishSynthesizer, FishBudget, FISH_USAGE_FILE, type FishBudgetOptions } from '../electron/voice/fish-voice-host';
import { synthesizeFishSpeech, validateTtsConfig } from '../electron/voice/tts';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { until as waitUntil } from './helpers/until';

const DECEMBER = new Date('2026-12-20T10:00:00');
const FAR = new Date('2036-01-05T10:00:00'); // a clock thrown far forward
const cap = 10;
const saved = (month: string, spentMicroUsd: number) => JSON.stringify({ version: 1, month, bytes: spentMicroUsd / 50, spentMicroUsd, noticedMonth: null });

async function world(t: { after(run: () => unknown): void }, content: string | null, options: Partial<FishBudgetOptions> = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fish-break-'));
  const file = path.join(directory, FISH_USAGE_FILE);
  if (content !== null) await writeFile(file, content);
  const clock = { now: DECEMBER };
  const budgets: FishBudget[] = [];
  const open = () => {
    const budget = new FishBudget({ directory: () => directory, now: () => clock.now, retryMs: [5], ...options });
    budgets.push(budget);
    return budget;
  };
  t.after(async () => {
    await chmod(file, 0o600).catch(() => {});
    for (const b of budgets) { b.dispose(); await b.flush(); }
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  const disk = async () => JSON.parse(await readFile(file, 'utf8')) as { month: string; spentMicroUsd: number };
  return { directory, file, clock, open, disk };
}
const until = (done: () => unknown) => waitUntil(done);

test('two counts on their way, the second write fails: it is still written without another sentence', async t => {
  let writes = 0;
  const w = await world(t, null, { write: async (name, data) => {
    if (++writes === 2) throw Object.assign(new Error('locked'), { code: 'EPERM' });
    await atomicWriteFile(name, data);
  } });
  const budget = w.open();
  budget.record(1000, 0);
  budget.record(1000, 0);
  await budget.flush();
  await until(async () => (await w.disk()).spentMicroUsd === 100_000);
});

test('a clock thrown forward and brought back loses nothing, spoken or only looked at', async t => {
  for (const speaksThere of [false, true]) {
    const w = await world(t, saved('2026-12', 9_000_000)), budget = w.open();
    budget.view();
    w.clock.now = FAR;
    budget.view();
    if (speaksThere) { budget.record(1000, 0); await budget.flush(); }
    w.clock.now = DECEMBER;
    const spent = 9_000_000 + (speaksThere ? 50_000 : 0);
    assert.equal(budget.view().spentMicroUsd, spent, `same run, speaksThere=${speaksThere}`);
    assert.equal(budget.admit(9), false);
    budget.record(1000, 0);
    await budget.flush();
    assert.equal(w.open().view().spentMicroUsd, spent + 50_000, `after a restart, speaksThere=${speaksThere}`);
  }
});

test('started with the clock far forward, spoke, restarted with the right clock: the month is still there', async t => {
  const w = await world(t, saved('2026-12', 9_000_000));
  w.clock.now = FAR;
  const first = w.open();
  first.record(1000, 0);
  await first.flush();
  w.clock.now = DECEMBER;
  assert.equal(w.open().view().spentMicroUsd, 9_050_000);
});

test('a damaged month stays unknown after the clock went forward and came back', async t => {
  const w = await world(t, 'half a rec'), budget = w.open();
  assert.equal(budget.admit(cap), false);
  w.clock.now = FAR;
  budget.record(1000, 0);
  await budget.flush();
  w.clock.now = DECEMBER;
  assert.equal(budget.admit(cap), false);
  assert.equal(w.open().admit(cap), false);
});

test('a read-only record under a limit: nothing is sent that could not be written; no limit keeps her voice', async t => {
  const w = await world(t, saved('2026-12', 1_000_000));
  await chmod(w.file, 0o444);
  const budget = w.open();
  let sent = 0;
  const fake = (async () => { sent++; return new Response(Buffer.alloc(960), { headers: { 'content-type': 'audio/pcm' } }); }) as typeof fetch;
  const synth = budgetedFishSynthesizer(budget, (config, text, signal, emit, options) => synthesizeFishSpeech(config, text, signal, emit, options, { fetch: fake }));
  const say = (limit: number) => synth(validateTtsConfig({ provider: 'fish', fishApiKey: 'not-a-key', fishMonthlyCapUsd: limit }), '嗯', new AbortController().signal, () => {});
  await assert.rejects(say(cap), /读写不了/);
  await assert.rejects(say(cap), /读写不了/);
  assert.equal(sent, 0, 'a restart would forget it, so it is not spent');
  assert.equal(budget.view().unreadable, true, 'the windows switch to her instrument voice');
  await say(0);
  assert.equal(sent, 1);
  await chmod(w.file, 0o600);
  await until(() => !budget.view().unreadable);
  assert.equal((await w.disk()).spentMicroUsd, budget.view().spentMicroUsd);
  await say(cap);
  assert.equal(sent, 2);
});

test('the clock set back before the price change does not count at the old price', async t => {
  const w = await world(t, saved('2026-12', 0)), budget = w.open();
  w.clock.now = new Date('2026-11-05T10:00:00');
  budget.record(1000, 0);
  await budget.flush();
  assert.equal((await w.disk()).spentMicroUsd, 50_000);
});

test('the record held by another process: not zero, not written over, both amounts once it lets go', { skip: process.platform !== 'win32' }, async t => {
  const w = await world(t, saved('2026-12', 9_000_000));
  const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$s = [IO.File]::Open('${w.file.replaceAll("'", "''")}', 'Open', 'ReadWrite', 'None'); 'held'; [Console]::In.ReadLine() | Out-Null; $s.Close()`]);
  t.after(() => { holder.kill(); });
  await new Promise<void>((resolve, reject) => { holder.stdout.on('data', d => { if (String(d).includes('held')) resolve(); }); holder.on('error', reject); });
  const budget = w.open();
  assert.equal(budget.admit(cap), false);
  assert.equal(budget.admit(0), true);
  budget.record(1000, 0);
  await budget.flush();
  holder.stdin.end('\n');
  await until(async () => { try { return (await w.disk()).spentMicroUsd === 9_050_000; } catch { return false; } });
});

test('counted while the record could not be read, a month before it opens: that month is kept too', async t => {
  let busy = true;
  const w = await world(t, null, { retryMs: [60_000], read: () => { if (busy) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return saved('2026-11', 1_000_000); } });
  const budget = w.open();
  budget.record(1000, 0);
  w.clock.now = new Date('2027-01-02T10:00:00');
  budget.view();
  busy = false;
  await budget.saveUnsaved();
  await budget.flush();
  const file = JSON.parse(await readFile(w.file, 'utf8').catch(() => '{"earlier":[]}')) as { earlier: { month: string; spentMicroUsd: number }[] }; // never written: fails below, not as a thrown read
  assert.deepEqual(file.earlier.map(e => [e.month, e.spentMicroUsd]).sort(), [['2026-11', 1_000_000], ['2026-12', 50_000]]);
});

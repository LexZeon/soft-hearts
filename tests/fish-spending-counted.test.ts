// Every Drama 3 sentence that was sent counts in this month's spending and against the limit (docs/claude/2026-12-23-drama-3-spending-counted.md).
// The service is a stand-in: a local HTTP server, reached with the real fetch, that keeps the bytes of every body it received whole and
// would charge for. Nothing paid is called, no key is real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { budgetedFishSynthesizer, FishBudget, FISH_USAGE_FILE } from '../electron/voice/fish-voice-host';
import { retryingFishSynthesizer } from '../electron/voice/fish-retry';
import { synthesizeFishSpeech, TtsError, validateTtsConfig } from '../electron/voice/tts';
import { fishCostMicroUsd, type FishBudgetView } from '../shared/voice/fish-voice';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { seeded } from './helpers/seeded';
import { within } from './helpers/until';

const NOVEMBER = new Date('2026-11-10T10:00:00'), DECEMBER = new Date('2026-12-02T10:00:00');
const config = (capUsd = 0) => validateTtsConfig({ provider: 'fish', fishApiKey: 'not-a-key', fishMonthlyCapUsd: capUsd });
const WORDS = '嗯，我在。';

/** What the stand-in does with the next request it has received whole. */
type Fate = 'ok' | 'lost' | 'hang' | 'cut' | number;
interface Service {
  url: string;
  /** The text bytes of every request received whole and not refused before generating: what it charges for. */
  billed: number[];
  received(): number;
  next: Fate[];
  /** Settles the requests left hanging. */
  release(fate?: 'ok' | 'lost'): void;
  arrived(count: number): Promise<void>;
  /** Stop taking requests and let accepted sockets finish before comparing the bill. */
  drain(): Promise<void>;
  close(): Promise<void>;
}
/** Statuses Fish answers before generating anything. */
const REFUSED = [400, 401, 402, 403, 404, 413, 415, 422, 429];
async function service(): Promise<Service> {
  const billed: number[] = [], next: Fate[] = [], held: ServerResponse[] = [], waiting: [number, () => void][] = [];
  let count = 0;
  const audio = (response: ServerResponse) => { response.writeHead(200, { 'content-type': 'audio/pcm' }); response.end(Buffer.alloc(960)); };
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      const bytes = Buffer.byteLength((JSON.parse(Buffer.concat(chunks).toString('utf8')) as { text: string }).text, 'utf8');
      const fate = next.shift() ?? 'ok';
      if (typeof fate !== 'number' || !REFUSED.includes(fate)) billed.push(bytes);
      count++;
      for (const [at, resolve] of waiting) if (count >= at) resolve();
      if (typeof fate === 'number') { response.writeHead(fate); response.end(); }
      else if (fate === 'ok') audio(response);
      else if (fate === 'lost') response.destroy();
      else if (fate === 'cut') { response.writeHead(200, { 'content-type': 'audio/pcm' }); response.write(Buffer.alloc(960)); setImmediate(() => response.destroy()); }
      else held.push(response);
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, billed, next, received: () => count,
    release: (fate = 'ok') => { for (const response of held.splice(0)) if (!response.destroyed) fate === 'ok' ? audio(response) : response.destroy(); },
    arrived: at => count >= at ? Promise.resolve() : new Promise(resolve => waiting.push([at, resolve])),
    drain: () => new Promise(resolve => { server.close(() => resolve()); }),
    close: () => new Promise(resolve => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
/** The real synthesizer and the real fetch, sent to `url` instead of Fish. */
const sendTo = (url: () => string): typeof synthesizeFishSpeech => (c, text, signal, emit, options) =>
  synthesizeFishSpeech(c, text, signal, emit, options, { fetch: ((_: unknown, init?: RequestInit) => fetch(url(), init)) as typeof fetch });

async function world(t: { after(run: () => unknown): void }, options: { now?: () => Date; write?: typeof atomicWriteFile } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fish-spend-')), fake = await service();
  const pushes: FishBudgetView[] = [];
  const budget = new FishBudget({ directory: () => directory, now: options.now ?? (() => NOVEMBER), publish: view => pushes.push(view), write: options.write });
  let url = fake.url;
  const inner = budgetedFishSynthesizer(budget, sendTo(() => url));
  const synth = retryingFishSynthesizer(inner, { wait: async () => true });
  const say = (cap = 0, replyId?: string, signal = new AbortController().signal) => synth(config(cap), WORDS, signal, () => {}, replyId ? { replyId } : undefined);
  const onDisk = async () => { await budget.flush(); try { return JSON.parse(await readFile(path.join(directory, FISH_USAGE_FILE), 'utf8')) as { month: string; bytes: number; spentMicroUsd: number }; } catch { return { month: '', bytes: 0, spentMicroUsd: 0 }; } };
  t.after(async () => { await fake.close(); await budget.flush(); await rm(directory, { recursive: true, force: true }); });
  return { directory, fake, budget, pushes, inner, synth, say, onDisk, point: (to: string) => { url = to; } };
}
const sum = (rows: number[]) => rows.reduce((total, n) => total + n, 0);
/** One sentence's bytes, as the service saw them. */
async function sentence(w: Awaited<ReturnType<typeof world>>): Promise<number> { await w.say(); return w.fake.billed.at(-1)!; }

test('five sentences in a row, each interrupted after it was sent and before the service answered: all five are counted', async t => {
  const w = await world(t);
  for (let i = 0; i < 5; i++) {
    w.fake.next.push('hang');
    const stop = new AbortController(), reading = w.say(0, 'r' + i, stop.signal);
    await w.fake.arrived(i + 1); stop.abort();
    await assert.rejects(reading);
  }
  assert.equal(w.budget.view().bytes, sum(w.fake.billed));
  assert.equal((await w.onDisk()).bytes, sum(w.fake.billed));
  assert.equal(w.fake.billed.length, 5);
});

test('the answer is lost on the way and the sentence is sent again: both sends are counted', async t => {
  const w = await world(t);
  w.fake.next.push('lost', 'ok');
  await w.say();
  assert.equal(w.fake.billed.length, 2);
  assert.equal(w.budget.view().bytes, sum(w.fake.billed));
  w.fake.next.push('lost', 'lost');
  await assert.rejects(w.say(), (error: unknown) => error instanceof TtsError && error.retried);
  assert.equal(w.budget.view().bytes, sum(w.fake.billed));
});

test('refused before anything is generated, or never connected: nothing is counted, and no window is told anything', async t => {
  const w = await world(t);
  for (const status of REFUSED) { w.fake.next.push(status); await assert.rejects(w.say(1, 'r' + status)); }
  const closed = await service(); await closed.close();
  w.point(closed.url);
  await assert.rejects(w.say(), (error: unknown) => error instanceof TtsError && error.kind === 'network');
  w.point('http://no-such-host.invalid/');
  await assert.rejects(w.say(), (error: unknown) => error instanceof TtsError && error.kind === 'network');
  assert.deepEqual([w.budget.view().bytes, w.budget.view().spentMicroUsd, (await w.onDisk()).bytes, w.pushes.length], [0, 0, 0, 0]);
});

test('an answer that does not say whether it was charged stays counted', async t => {
  const w = await world(t);
  for (const fate of [408, 500, 502, 503, 504, 'cut'] as const) { w.fake.next.push(fate, fate); await assert.rejects(w.say()); }
  assert.equal(w.budget.view().bytes, sum(w.fake.billed));
});

test('the count is on disk before the request leaves (a crash then counts too much, never too little)', async t => {
  let slow = true;
  const w = await world(t, { write: async (file, data) => { if (slow) await new Promise(resolve => setTimeout(resolve, 80)); await atomicWriteFile(file, data); } });
  w.fake.next.push('hang');
  const stop = new AbortController(), reading = w.say(0, undefined, stop.signal);
  await w.fake.arrived(1);
  const written = JSON.parse(await readFile(path.join(w.directory, FISH_USAGE_FILE), 'utf8')) as { bytes: number };
  assert.equal(written.bytes, w.fake.billed[0]);
  // What a restart reads.
  assert.equal(new FishBudget({ directory: () => w.directory, now: () => NOVEMBER }).view().bytes, w.fake.billed[0]);
  stop.abort(); await assert.rejects(reading);
  slow = false;
});

test('stopped while the count is being written: nothing is sent and nothing is counted', async t => {
  const w = await world(t, { write: async (file, data) => { await new Promise(resolve => setTimeout(resolve, 40)); await atomicWriteFile(file, data); } });
  const stop = new AbortController(), reading = w.say(0, undefined, stop.signal);
  stop.abort();
  await assert.rejects(reading);
  assert.deepEqual([w.fake.received(), w.budget.view().bytes, (await w.onDisk()).bytes], [0, 0, 0]);
});

/** A limit of one dollar with room for one more sentence only. */
async function nearLimit(t: Parameters<typeof world>[0]) {
  const w = await world(t);
  w.budget.record(Math.ceil((1_000_000 - 100) / 10), 1);
  w.pushes.length = 0;
  return w;
}

test('three sentences on their way at once cannot squeeze past the limit together: one goes', async t => {
  const w = await nearLimit(t);
  w.fake.next.push('hang', 'hang', 'hang');
  const readings = [w.say(1, 'a'), w.say(1, 'b'), w.say(1, 'c')].map(reading => reading.then(() => 'read', () => 'refused'));
  await w.fake.arrived(1);
  await new Promise(resolve => setTimeout(resolve, 150)); // pause-ok: the other two are not sent
  assert.equal(w.fake.received(), 1);
  w.fake.release();
  assert.deepEqual(await Promise.all(readings), ['read', 'refused', 'refused']);
  assert.equal((w.pushes as FishBudgetView[]).filter(view => view.notice).length, 1);
});

test('"used up" is said once, only for money that stays spent: a request taken back says nothing', async t => {
  const w = await nearLimit(t);
  for (const status of [401, 429]) { w.fake.next.push(status); await assert.rejects(w.say(1, 'x' + status)); }
  assert.deepEqual(w.pushes, []);
  w.fake.next.push('hang');
  const first = w.say(1, 'r1');
  await w.fake.arrived(3);
  // Still on its way: the windows are told nothing, and a sentence refused meanwhile does not claim the month is used up.
  assert.equal(w.pushes.length, 0);
  assert.ok(w.budget.view().spentMicroUsd < 1_000_000);
  await assert.rejects(w.say(1, 'r2'), (error: unknown) => error instanceof TtsError && error.failure === 'quota' && !/用完/.test(error.publicMessage));
  w.fake.release(); await first;
  assert.equal((w.pushes as FishBudgetView[]).filter(view => view.notice).length, 1);
  await w.say(1, 'r1'); await w.say(1, 'r1'); // the reply that crossed is read to its end
  assert.equal((w.pushes as FishBudgetView[]).filter(view => view.notice).length, 1);
  await assert.rejects(w.say(1, 'r2'), (error: unknown) => error instanceof TtsError && /用完/.test(error.publicMessage));
});

test('money taken back returns to the month it was counted in, never out of the new one', async t => {
  let now = NOVEMBER;
  const w = await world(t, { now: () => now });
  await w.say();
  const late = w.budget.charge(500, 0)!;
  now = DECEMBER;
  await w.say();
  late.refund();
  assert.deepEqual([w.budget.view().month, w.budget.view().bytes], ['2026-12', w.fake.billed.at(-1)]);
  assert.equal((await w.onDisk()).bytes, w.fake.billed.at(-1));
  // Without a sentence in the new month yet, the old month's record on disk is the one corrected.
  now = NOVEMBER;
  const x = await world(t, { now: () => now });
  await x.say();
  const refused = x.budget.charge(500, 0)!;
  now = DECEMBER;
  refused.refund();
  const old = await x.onDisk();
  assert.deepEqual([old.month, old.bytes, old.spentMicroUsd], ['2026-11', x.fake.billed[0], fishCostMicroUsd(x.fake.billed[0], NOVEMBER)]);
  assert.equal(x.budget.view().bytes, 0);
});

test('random: interrupted, lost, refused, resent, several at once and across the month: the count is what the service charges for', async t => {
  const SEEDS = Number(process.env.FISH_SPEND_SEEDS ?? 30);
  for (let seed = 1; seed <= SEEDS; seed++) {
    const random = seeded(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
    let now = NOVEMBER;
    const w = await world(t, { now: () => now });
    const each = await sentence(w);
    let current = w.fake;
    for (let step = 0; step < 8; step++) {
      if (now === NOVEMBER && random() < 0.12) {
        // An aborted November request may reach its server after rollover. Give December its own destination.
        const december = await service();
        t.after(() => december.close());
        current = december; w.point(current.url); now = DECEMBER;
      }
      const together = 1 + Math.floor(random() * 3);
      const rows = Array.from({ length: together }, () => {
        const fate = pick<Fate | 'stop'>(['ok', 'ok', 'lost', 'cut', 'stop', 401, 402, 429, 500]);
        return { fate, stop: new AbortController() };
      });
      // Fates are handed to requests in the order they arrive; a stopped one hangs until it is stopped.
      current.next.length = 0;
      for (const row of rows) current.next.push(row.fate === 'stop' ? 'hang' : row.fate);
      const readings = rows.map((row, i) => w.say(0, `s${step}-${i}`, row.stop.signal).catch(() => {}));
      const stopper = setTimeout(() => rows.forEach(row => { if (row.fate === 'stop' || random() < 0.2) row.stop.abort(); }), Math.floor(random() * 30));
      const rest = setTimeout(() => { rows.forEach(row => row.stop.abort()); }, 150);
      await Promise.all(readings); clearTimeout(stopper); clearTimeout(rest);
      current.release('lost');
    }
    // A cancellation before dispatch need not reach the server at all. Do not wait for a guessed request count.
    assert.equal(await within(current.drain()), undefined, `seed ${seed}: outstanding connections`);
    const charged = sum(current.billed), view = w.budget.view();
    // Never less than the service charges. More only by requests stopped before anyone could say (not yet received, or refused unheard): kept.
    assert.ok(view.bytes >= charged, `seed ${seed}: counted ${view.bytes}, charged ${charged}`);
    assert.equal((view.bytes - charged) % each, 0, `seed ${seed}`);
    assert.equal((await w.onDisk()).bytes, view.bytes, `seed ${seed}: disk`);
    assert.equal(view.spentMicroUsd, fishCostMicroUsd(view.bytes, now), `seed ${seed}: money`);
    await w.fake.close();
  }
});

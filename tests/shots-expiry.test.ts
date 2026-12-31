// Deletion only. Synthetic frames, an injected clock, no sampler.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ScreenshotCache, SCREENSHOT_FOLDER } from '../electron/senses/watch-notes/screenshots';
import { WatchTogether } from '../electron/senses/watch-notes/wiring';
import { until } from './helpers/until';
import { characterKey } from '../electron/memory';
import { atomicWriteFile, type AtomicFileWriter } from '../electron/foundation/atomic-file';

const T = 2_000_000_000, TTL = 30 * 60_000, PIC = 'data:image/png;base64,AAAA';
async function rig(t: TestContext, write?: AtomicFileWriter, unlink?: (file: string) => void) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sh-shot-life-'));
  const root = path.join(dir, SCREENSHOT_FOLDER), clock = { now: T };
  const cache = new ScreenshotCache(dir, () => clock.now, undefined, write, unlink);
  t.after(async () => { await cache.close(); await rm(dir, { recursive: true, force: true }); });
  const files = () => existsSync(root) ? readdirSync(root, { recursive: true }).map(String)
    .filter(f => f.endsWith('.frame')).map(f => path.basename(f)).sort() : [];
  return { dir, root, clock, cache, files };
}

test('small time corrections keep both frames, including the 60 second boundary', async t => {
  const { clock, cache, files } = await rig(t);
  await cache.put('x', 'a', PIC, clock.now);
  clock.now += 5000; await cache.put('x', 'b', PIC, clock.now);
  clock.now -= 300;
  assert.equal(cache.betweenSweeps(), 0); assert.equal(files().length, 2);
  clock.now = T + 5000 - 60_000;
  assert.equal(cache.betweenSweeps(), 0); assert.equal(files().length, 2);
});

test('a rollback beyond tolerance discards even the older frame, then accepts fresh captures', async t => {
  const { clock, cache, files } = await rig(t);
  await cache.put('x', 'a', PIC, clock.now);
  clock.now += 90_000; cache.betweenSweeps();
  clock.now -= 60_001;
  assert.equal(cache.betweenSweeps(), 1); assert.deepEqual(files(), []);
  assert.ok(await cache.put('x', 'new', PIC, clock.now));
  cache.betweenSweeps(); assert.deepEqual(files(), [clock.now + '_new.frame']);
});

test('a new capture after an unobserved clock reset belongs to the new time', async t => {
  const { clock, cache, files } = await rig(t);
  await cache.put('x', 'a', PIC, T);
  clock.now -= 60_001;
  assert.ok(await cache.put('x', 'fresh', PIC, clock.now));
  assert.deepEqual(files(), [clock.now + '_fresh.frame']);
});

test('the first tick after sleep deletes old frames and keeps the next one', async t => {
  const { clock, cache, files } = await rig(t);
  await cache.put('x', 'a', PIC, clock.now);
  clock.now += 8 * 3600_000;
  cache.betweenSweeps(); assert.deepEqual(files(), []);
  assert.ok(await cache.put('x', 'b', PIC, clock.now));
  assert.deepEqual(files(), [clock.now + '_b.frame']);
});

test('a tick leaves the folder of a frame that is still on its way', async t => {
  const entered = gate(), release = gate();
  const { cache, files } = await rig(t, async (file, data) => { entered.open(); await release.wait; await atomicWriteFile(file, data); });
  const put = cache.put('x', 'a', PIC, T);
  await entered.wait;
  try { cache.betweenSweeps(); } finally { release.open(); }
  assert.equal(await put.catch(() => 'the write lost its folder'), true); assert.deepEqual(files(), [T + '_a.frame']);
});

test('a tick between five-minute scans expires on wall time even when not watching', async t => {
  const { dir, clock, files } = await rig(t);
  const watch = new WatchTogether({ directory: dir, characterId: () => 'x', conditions: () => ({ watch: false, screen: false }),
    readListenNote: () => null, now: () => clock.now, capture: async () => null, prepare: () => null });
  try {
    await watch.screenshots.put('x', 'a', PIC, T);
    clock.now += TTL - 1000; await watch.session.tick(); await watch.session.settled(); assert.equal(files().length, 1);
    clock.now += 1000; await watch.session.tick(); await watch.session.settled(); assert.deepEqual(files(), []);
  } finally { await watch.dispose(); }
});

test('the expiry retry takes only the old file after a transient failure', async t => {
  let busy = true;
  const { cache, files, clock } = await rig(t, undefined, file => {
    if (busy) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    rmSync(file);
  });
  await cache.put('x', 'a', PIC, T); clock.now += TTL;
  assert.equal(cache.betweenSweeps(), 0); assert.equal(files().length, 1);
  await cache.put('x', 'new', PIC, clock.now);
  busy = false;
  await until(() => files().length === 1);
  assert.deepEqual(files(), [clock.now + '_new.frame']);
});

function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { wait, open };
}

for (const why of ['forget', 'wall', 'rollback'] as const) test('a pending write cannot outlive ' + why, async t => {
  const entered = gate(), release = gate();
  const { cache, files, clock } = await rig(t, async (file, data) => {
    entered.open(); await release.wait; await mkdir(path.dirname(file), { recursive: true });
    await atomicWriteFile(file, data);
  });
  const old = cache.put('x', 'a', PIC, T);
  await entered.wait;
  const other = why === 'forget' ? cache.put('y', 'b', PIC, T) : null;
  try {
    if (why === 'forget') await cache.forget('x');
    if (why === 'wall') clock.now += TTL;
    if (why === 'rollback') { clock.now += 90_000; cache.betweenSweeps(); clock.now -= 60_001; }
  } finally { release.open(); }
  const outcomes = await Promise.all([old, other]);
  assert.deepEqual(outcomes, [false, other ? true : null]);
  assert.deepEqual(files(), other ? [T + '_b.frame'] : []);
});

test('a writer losing its folder to forget is cancelled', async t => {
  const entered = gate(), release = gate();
  const { cache, files } = await rig(t, async () => {
    entered.open(); await release.wait; throw Object.assign(new Error('folder gone'), { code: 'ENOENT' });
  });
  const old = cache.put('x', 'a', PIC, T);
  await entered.wait;
  try { await cache.forget('x'); } finally { release.open(); }
  assert.equal(await old, false); assert.deepEqual(files(), []);
});

test('forget only her frames, keep unrelated files and allow later captures', async t => {
  const { root, cache, files } = await rig(t);
  await cache.put('x', 'a', PIC, T); await cache.put('y', 'b', PIC, T);
  const mine = path.join(root, characterKey('x'), 'mine.txt'); await writeFile(mine, '1');
  await cache.forget('x'); assert.deepEqual(files(), [T + '_b.frame']);
  await cache.forget('y'); assert.deepEqual(files(), []); assert.ok(existsSync(mine));
  assert.ok(await cache.put('x', 'new', PIC, T)); assert.deepEqual(files(), [T + '_new.frame']);
  await cache.remove('x', 'new'); assert.deepEqual(files(), []);
});

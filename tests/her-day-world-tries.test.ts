// 她的一天 (I-287 step 1i): the automatic calls for 「她的世界」 are counted on the disk (her settings file), per character and local date. Before this the count
// lived in memory: a card that always fails was asked again twice at every start, on the user's quota. Now: the count is written BEFORE the call goes out, a
// restart goes on counting, a count that cannot be written sends nothing, and the user's own "regenerate" is never counted.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { HER_DAY_FOLDER } from '../electron/memory/her-day/store';
import { readSettings, withWorldTry, defaultSettings, WORLD_TRIES_KEPT } from '../electron/memory/her-day/settings';
import { WorldWriter, type WorldWriterEvent } from '../electron/memory/her-day/world-writer';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { FIRST, MIN, makeWorld, stamp, type World } from './her-day-host-support';
import { WORLD_JSON } from './her-day-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true, worldAttemptsPerRun: 99, worldAttemptsPerDay: 2, worldRetryMs: MIN } };
const T0 = stamp('2026-12-10', '09:00');
const LATE = T0 + 10 * MIN;
const settingsFile = (dir: string) => path.join(dir, HER_DAY_FOLDER, `${characterKey(FIRST)}.settings.json`);
const onDisk = (dir: string, date = '2026-12-10') => { try { return readSettings(readFileSync(settingsFile(dir), 'utf8')).settings.worldTries.find(t => t.date === date)?.count ?? 0; } catch { return 0; } };

function rig(dir: string, start = T0, atomic?: NonNullable<Parameters<typeof makeWorld>[0]>['atomic']) {
  const w: World = makeWorld({ start, directory: dir, knobs: ON, ...(atomic ? { atomic } : {}) });
  const calls: number[] = [], events: WorldWriterEvent[] = [];
  const reply = { text: 'not a page' };
  const writer = new WorldWriter({ host: w.host, model: () => 'sonnet', generate: async () => { calls.push(onDisk(dir)); return reply.text; },
    userBusy: () => false, modelBusy: () => false, lastActivityAt: () => null, report: event => events.push(event) });
  return { w, writer, calls, events, reply, go: async (at: number) => { w.state.now = at; writer.tick(); await writer.whenIdle(); }, done: () => writer.dispose() };
}

test('the day\'s count is on the disk before the call goes out, and a restart goes on counting', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-tries-'));
  const first = rig(dir);
  try {
    await first.go(LATE); await first.go(LATE + 5 * MIN);
    assert.deepEqual(first.calls, [1, 2], 'each call found its own count already on the disk');
    assert.equal(onDisk(dir), 2);
  } finally { first.done(); }
  const second = rig(dir, LATE + 10 * MIN);
  try {
    await second.go(LATE + 30 * MIN); await second.go(LATE + 60 * MIN);
    assert.equal(second.calls.length, 0, 'after a restart the same day is not asked again');
    await second.go(stamp('2026-12-11', '10:00'));
    assert.equal(second.calls.length, 1, 'the next day counts again');
  } finally { second.done(); second.w.cleanup(); }
});

test('a count that cannot be written sends nothing', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-tries-'));
  const r = rig(dir, T0, { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
    if (String(args[1]).endsWith('.settings.json')) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    return rename(...args);
  }) as typeof rename });
  try {
    await r.go(LATE); await r.go(LATE + 5 * MIN);
    assert.equal(r.calls.length, 0);
    assert.deepEqual(r.events.map(e => [e.type, e.why]), [['failed', 'blocked'], ['failed', 'blocked']]);
  } finally { r.done(); r.w.cleanup(); }
});

test('the user\'s own regenerate is never counted, and is not held back by the day\'s count', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-tries-'));
  const r = rig(dir);
  try {
    await r.go(LATE); await r.go(LATE + 5 * MIN);
    assert.equal(onDisk(dir), 2);
    r.reply.text = WORLD_JSON;
    assert.equal((await r.writer.regenerate(FIRST)).ok, true);
    assert.equal(onDisk(dir), 2, 'not counted');
  } finally { r.done(); r.w.cleanup(); }
});

test('the counts keep the newest dates, and always the one being counted', () => {
  let settings = defaultSettings();
  for (let day = 1; day <= 20; day++) settings = withWorldTry(settings, `2026-12-${String(day).padStart(2, '0')}`, day);
  assert.equal(settings.worldTries.length, WORLD_TRIES_KEPT);
  assert.equal(settings.worldTries[0].date, '2026-12-07');
  settings = withWorldTry(settings, '2026-11-01', 99); // a clock set back
  assert.ok(settings.worldTries.some(t => t.date === '2026-11-01' && t.count === 1));
  assert.equal(settings.worldTries.length, WORLD_TRIES_KEPT);
});

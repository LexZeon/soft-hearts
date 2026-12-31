// The clock stops before the next once-a-minute save. Run the actual flushHerDays
// step of electron/wiring/memory-cleanup-wiring.ts over a real host and store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { apart } from '../electron/foundation/quit-wait/apart';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { eveningMinute } from '../shared/behaviors/moments/bedtime';
import { evaluate } from './helpers/chat-world';
import { wiringFunction } from './helpers/wiring-source';

test('quit saves the last active night minute between ticks and waits for it, but never writes a clean minute twice', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sh-night-minute-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = () => path.join(dir, 'moments-state.json');
  let now = new Date(2026, 10, 20, 23, 10, 50).getTime(), writes = 0;
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const state = new MomentStateStore(file, async (name, data) => {
    if (++writes === 2) await barrier;
    await atomicWriteFile(name, data);
  });
  await state.load();
  const moments = new MomentHost({
    state, clock: () => now, characterId: () => 'gene', idleSeconds: () => 1, lastInteractionAt: () => null,
    localMinute: ms => new Date(ms).getHours() * 60 + new Date(ms).getMinutes(),
    nightKey: () => '2026-11-20', restUsed: () => true, presence: () => null,
    enabled: () => false, typing: () => false, call: () => false, visible: () => true, asleep: () => false, askSpeech: () => false,
  });
  const quitStep = evaluate<() => Promise<void>>(`${wiringFunction('flushHerDays')}\nreturn flushHerDays;`, {
    apart, moments, herDay: null, flushSaid: async () => {}, flushReminderFiles: async () => {}, settleWithin: async (work: Promise<unknown>) => { await work; },
  });
  const read = async () => {
    const reopened = new MomentStateStore(file);
    await reopened.load();
    return reopened.bedNights()['2026-11-20'];
  };
  moments.tick();
  await state.flush();
  assert.equal(await read(), eveningMinute(23 * 60 + 10));
  now += 11_000;
  moments.tick();
  assert.equal(state.bedNights()['2026-11-20'], eveningMinute(23 * 60 + 11));
  assert.equal(writes, 1);
  let returned = false;
  const quitting = quitStep().then(() => { returned = true; });
  await new Promise<void>(resolve => setImmediate(resolve));
  try {
    assert.equal(writes, 2, 'the last minute was still dirty at quit');
    assert.equal(returned, false, 'the write has not finished');
  } finally { release(); await quitting; }
  assert.equal(await read(), eveningMinute(23 * 60 + 11));
  await quitStep();
  assert.equal(writes, 2, 'a clean quit has nothing more to save');
});

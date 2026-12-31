// 她的一天 (I-287 step 1j): one stretch is never two holes. Random runs of the shared gate (on, off, not known), her own switch, the character shown,
// the clock put back and the clock standing still; after every step each character's holes are in order, none overlaps another and none is empty or
// negative. The seed of a failing run is in the message (the runs are the same every time).
import assert from 'node:assert/strict';
import test from 'node:test';
import { FIRST, HOUR, MIN, SECOND, flip, makeWorld, settle, stamp, type World } from './her-day-host-support';

/** A small seeded random (mulberry32): the same seed gives the same run. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function check(w: World, seed: number, step: number, log: string[]): void {
  for (const id of [FIRST, SECOND]) {
    const holes = w.host.core.store.ledger(id).unrecorded;
    for (let i = 0; i < holes.length; i++) {
      const hole = holes[i];
      assert.ok(hole.to > hole.from, `seed ${seed} step ${step} ${id}: a hole of length ${hole.to - hole.from}\n${log.join('\n')}`);
      if (i > 0) assert.ok(holes[i - 1].to <= hole.from, `seed ${seed} step ${step} ${id}: holes overlap ${JSON.stringify([holes[i - 1], hole])}\n${log.join('\n')}`);
    }
  }
}

test('random runs: holes never overlap and never have a negative length', async () => {
  for (let seed = 1; seed <= 24; seed++) {
    const next = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
    const w = makeWorld({ start: stamp('2026-12-10', '08:00'), clockStalls: true });
    const log: string[] = [];
    let now = stamp('2026-12-10', '08:00');
    try {
      w.tickAt(now);
      for (let step = 0; step < 40; step++) {
        const action = pick(['tick', 'tick', 'tick', 'gate', 'unknown', 'own', 'shown', 'back', 'stall'] as const);
        if (action === 'tick') now += Math.floor(next() * 60_000) + 1_000;
        if (action === 'stall') now += Math.floor(next() * 6 * HOUR) + 2 * MIN;
        if (action === 'back') now -= Math.floor(next() * 90 * MIN);
        if (action === 'gate') flip(w, w.state.recording !== true, now);
        if (action === 'unknown') w.state.recording = null;
        if (action === 'shown') w.state.current = w.state.current === FIRST ? SECOND : FIRST;
        w.state.now = now;
        if (action === 'own') {
          const id = pick([FIRST, SECOND]);
          const on = next() < 0.5;
          await w.host.setDayEnabled(id, on);
          log.push(`${step} own ${id === FIRST ? 'first' : 'second'} ${on}`);
        } else log.push(`${step} ${action} ${(now - stamp('2026-12-10', '08:00')) / MIN} gate=${w.state.recording} shown=${w.state.current === FIRST ? 'first' : 'second'}`);
        w.tickAt(now);
        if (step % 5 === 4) await settle(w);
        check(w, seed, step, log);
      }
      if (w.state.recording !== true) { flip(w, true, now + MIN); w.tickAt(now + MIN); }
      await w.host.setDayEnabled(FIRST, true); await w.host.setDayEnabled(SECOND, true);
      await settle(w);
      check(w, seed, 40, log);
    } finally { w.cleanup(); }
  }
});

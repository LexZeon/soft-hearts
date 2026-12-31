// 她的一天 (I-287 step 1c): what the inner loop's one call carries about her day and what becomes of her answer, against the real host on a temporary folder.
// The model is a fake: each test hands `settle` the fields an answer would have had. Guarded here (each has a mutation, scripts/dev/mutations/memory.json H-day-*):
// the switch, 「允许记录」, the character, one answer once, the pointer's rules, a stretch nobody saw without a world page.
import assert from 'node:assert/strict';
import { rename } from 'node:fs/promises';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import type { LastStop } from '../shared/foundation/app-session';
import { createInnerLoopSource } from '../electron/memory/her-day/inner-loop-source';
import { FIRST, HOUR, MIN, SECOND, makeWorld, stamp, type World } from './her-day-host-support';
import { world } from './her-day-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T0 = stamp('2026-12-10', '09:00');

/** She was seen 09:00-09:20 humming, and it is 09:30: a stretch of her own screen time has just ended. */
async function screenWorld(knobs: HerDayKnobs = ON, withWorld = true): Promise<World> {
  const w = makeWorld({ start: T0, knobs });
  w.tickAt(T0);
  w.state.life = [{ activity: 'humming', from: T0, to: T0 + 20 * MIN }];
  w.tickAt(T0 + 30 * MIN);
  if (withWorld) await w.host.saveGeneratedWorld(FIRST, world());
  return w;
}

/** The app was closed from 23:10 to 08:20: nobody saw her; now it is 08:30 on the next day. */
async function overnightWorld(knobs: HerDayKnobs = ON, withWorld = true): Promise<{ w: World; gapTo: number }> {
  const stop: LastStop = { at: stamp('2026-12-09', '23:10'), closedMs: 9 * HOUR + 10 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
  const w = makeWorld({ start: stamp('2026-12-10', '08:30'), knobs });
  w.state.lastStop = stop;
  w.tickAt(stamp('2026-12-10', '08:30'));
  if (withWorld) await w.host.saveGeneratedWorld(FIRST, world());
  return { w, gapTo: stop.at + stop.closedMs };
}

const away = (n: number) => Array.from({ length: n }, (_, i) => ({ block: i === 0 ? '2026-12-09/u2310' : '2026-12-10/u0000', text: `第${i + 1}条：在小木屋里待着` }));
const entriesOf = (w: World, character = FIRST) => w.host.core.store.days(character).flatMap(day => day.entries);
const none = { hasAway: false } as const;

/** The host with a count of the two calls that keep something: what must not happen is the call itself, not only its refusal. */
function spy(host: World['host']) {
  const calls = { accept: 0, mark: 0 };
  const proxy = new Proxy(host, { get(target, key) {
    if (key === 'accept') return (...args: Parameters<typeof host.accept>) => { calls.accept++; return target.accept(...args); };
    if (key === 'markReturnWritten') return (...args: Parameters<typeof host.markReturnWritten>) => { calls.mark++; return target.markReturnWritten(...args); };
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  return { host: proxy, calls };
}

test('the switch: with knobs.live.writing off (the default) nothing is added, however much is waiting', async () => {
  const w = await screenWorld(HER_DAY_KNOBS);
  const { w: night } = await overnightWorld(HER_DAY_KNOBS);
  try {
    assert.equal(HER_DAY_KNOBS.live.writing, false, 'off by default until her day is whole');
    assert.equal(await createInnerLoopSource(w.host).begin(FIRST), null);
    assert.equal(await createInnerLoopSource(night.host).begin(FIRST), null);
    assert.ok(await createInnerLoopSource((await screenWorld(ON)).host).begin(FIRST), 'the same situation with the switch on is asked');
  } finally { w.cleanup(); night.cleanup(); }
});

test('「允许记录」 off or not known: nothing is added; turned off during the call: the answer stores nothing', async () => {
  const w = await screenWorld();
  try {
    const watched = spy(w.host);
    const source = createInnerLoopSource(watched.host);
    w.state.recording = false;
    assert.equal(await source.begin(FIRST), null);
    w.state.recording = null;
    assert.equal(await source.begin(FIRST), null);
    w.state.recording = true;
    const call = await source.begin(FIRST);
    assert.ok(call, 'on again: asked');
    const block = w.host.innerLoopView(FIRST)!.block!;
    w.state.recording = false; // the user turns it off while the call is out
    await call!.settle({ day: { block: block.id, text: '哼了首歌' }, hasAway: false });
    w.state.recording = true;
    assert.equal(entriesOf(w).length, 0, 'nothing was stored while it was off');
    assert.equal(watched.calls.accept, 0, 'and the host was not even asked to');
  } finally { w.cleanup(); }
});

test('the screen stretch: the text carries the stretch, the answer is stored for her under the loop\'s source, and each stretch is asked once', async () => {
  const w = await screenWorld();
  try {
    const source = createInnerLoopSource(w.host);
    const call = await source.begin(FIRST);
    assert.ok(call);
    const block = w.host.innerLoopView(FIRST)!.block!;
    assert.match(call!.text, new RegExp(block.id));
    assert.match(call!.text, /"day"/);
    assert.doesNotMatch(call!.text, /"away"/, 'the screen stretch asks for "day" only');
    await call!.settle({ day: { block: block.id, text: '哼着歌，想着面包店的点心', uses: ['w2'] }, hasAway: false });
    const kept = entriesOf(w);
    assert.equal(kept.length, 1);
    assert.equal(kept[0].source, 'inner-loop');
    assert.equal(kept[0].block, block.id);
    assert.equal(await source.begin(FIRST), null, 'a stretch that has an entry is not asked again');
  } finally { w.cleanup(); }
  const quiet = await screenWorld();
  try {
    const source = createInnerLoopSource(quiet.host);
    const call = await source.begin(FIRST);
    await call!.settle({ hasAway: false }); // she wrote nothing: that is her answer
    assert.equal(entriesOf(quiet).length, 0);
    assert.equal(await source.begin(FIRST), null, 'a stretch she let pass is not asked again either');
  } finally { quiet.cleanup(); }
});

test('the screen stretch stops at the day\'s limit for screen entries (the knob)', async () => {
  const w = await screenWorld({ ...ON, day: { ...ON.day, seenPerDay: 0 } });
  try { assert.equal(await createInnerLoopSource(w.host).begin(FIRST), null); } finally { w.cleanup(); }
});

test('a screen stretch that ended long ago is not asked about (the text says "just ended")', async () => {
  const w = await screenWorld();
  try {
    const source = createInnerLoopSource(w.host);
    w.tickAt(T0 + 20 * MIN + 29 * MIN);
    assert.ok(await source.begin(FIRST), '29 minutes after it ended: still asked');
    w.tickAt(T0 + 20 * MIN + 31 * MIN);
    assert.equal(await source.begin(FIRST), null, '31 minutes after: not asked');
  } finally { w.cleanup(); }
});

test('an answer is taken once: the same call settled twice stores one entry', async () => {
  const w = await screenWorld();
  try {
    const watched = spy(w.host);
    const call = await createInnerLoopSource(watched.host).begin(FIRST);
    const block = w.host.innerLoopView(FIRST)!.block!;
    const fields = { day: { block: block.id, text: '在窗边哼了首歌' }, hasAway: false };
    await Promise.all([call!.settle(fields), call!.settle(fields)]);
    await call!.settle(fields);
    assert.equal(entriesOf(w).length, 1);
    assert.equal(watched.calls.accept, 1, 'taken once, not offered three times');
  } finally { w.cleanup(); }
  const { w: night } = await overnightWorld();
  try {
    const watched = spy(night.host);
    const call = await createInnerLoopSource(watched.host).begin(FIRST);
    await Promise.all([call!.settle({ away: away(2), hasAway: true }), call!.settle({ away: away(2), hasAway: true })]);
    assert.deepEqual(watched.calls, { accept: 1, mark: 1 });
  } finally { night.cleanup(); }
});

test('a character switch during the call: nothing is stored, for the one the call was made for or for the one now shown', async () => {
  const w = await screenWorld();
  try {
    const watched = spy(w.host);
    const call = await createInnerLoopSource(watched.host).begin(FIRST);
    const block = w.host.innerLoopView(FIRST)!.block!;
    w.state.current = SECOND;
    await call!.settle({ day: { block: block.id, text: '在窗边哼了首歌' }, hasAway: false });
    assert.equal(watched.calls.accept, 0);
    assert.equal(entriesOf(w, FIRST).length, 0);
    assert.equal(entriesOf(w, SECOND).length, 0);
  } finally { w.cleanup(); }
  const { w: night } = await overnightWorld();
  try {
    const watched = spy(night.host);
    const call = await createInnerLoopSource(watched.host).begin(FIRST);
    assert.ok(call);
    night.state.current = SECOND;
    await call!.settle({ away: away(2), hasAway: true });
    assert.deepEqual(watched.calls, { accept: 0, mark: 0 });
    assert.equal(entriesOf(night, FIRST).length + entriesOf(night, SECOND).length, 0);
    assert.equal(night.host.core.ledger(FIRST).writtenUntil === null || night.host.core.ledger(FIRST).writtenUntil! < stamp('2026-12-10', '00:00'), true, 'the pointer did not move');
  } finally { night.cleanup(); }
});

test('away: the text names the stretch and the count; a good answer is stored as "return" and moves the pointer to the stretch\'s end', async () => {
  const { w, gapTo } = await overnightWorld();
  try {
    const source = createInnerLoopSource(w.host);
    const call = await source.begin(FIRST);
    assert.ok(call);
    assert.match(call!.text, /"away"/);
    assert.match(call!.text, /u2310/);
    assert.doesNotMatch(call!.text, /"day"/);
    await call!.settle({ away: away(2), hasAway: true });
    const kept = entriesOf(w);
    assert.equal(kept.length, 2);
    assert.ok(kept.every(e => e.source === 'return'));
    assert.equal(w.host.core.ledger(FIRST).writtenUntil, gapTo);
    assert.equal(await source.begin(FIRST), null, 'written about: not asked again');
  } finally { w.cleanup(); }
});

test('away: no more than the plan\'s count are kept, whatever she wrote', async () => {
  const { w } = await overnightWorld();
  try {
    const call = await createInnerLoopSource(w.host).begin(FIRST);
    await call!.settle({ away: away(5), hasAway: true });
    assert.equal(entriesOf(w).length, HER_DAY_KNOBS.away.countNight);
  } finally { w.cleanup(); }
});

test('away pointer: an empty list, or entries the filter dropped, count as written (not repaired, not asked again); no field, a void call or a failed store do not', async () => {
  for (const [name, fields, moves] of [
    ['an empty list', { away: [], hasAway: true }, true],
    ['entries the filter drops (the card is Chinese, these are not)', { away: [{ block: '2026-12-09/u2310', text: 'Stayed home all night and baked a loaf of bread.' }], hasAway: true }, true],
    ['no "away" field', none, false],
    ['an "away" that is not a list', { hasAway: false }, false],
  ] as const) {
    const { w, gapTo } = await overnightWorld();
    try {
      const call = await createInnerLoopSource(w.host).begin(FIRST);
      await call!.settle(fields);
      assert.equal(w.host.core.ledger(FIRST).writtenUntil === gapTo, moves, name);
      if (name.startsWith('entries')) assert.equal(entriesOf(w).length, 0, 'nothing kept');
    } finally { w.cleanup(); }
  }
  // The call never came back (failed, timed out, cancelled, void): `settle` is never called and the pointer stays.
  const { w } = await overnightWorld();
  try {
    await createInnerLoopSource(w.host).begin(FIRST);
    assert.ok((w.host.core.ledger(FIRST).writtenUntil ?? 0) < stamp('2026-12-10', '00:00'));
  } finally { w.cleanup(); }
});

test('away pointer: entries that could not be stored (the card is gone) do not move it', async () => {
  const { w } = await overnightWorld();
  try {
    const watched = spy(w.host);
    const call = await createInnerLoopSource(watched.host).begin(FIRST);
    w.state.exists.delete(FIRST);
    await call!.settle({ away: away(2), hasAway: true });
    assert.deepEqual(watched.calls, { accept: 1, mark: 0 }, 'asked to keep, refused, nothing moved');
    assert.ok((w.host.core.ledger(FIRST).writtenUntil ?? 0) < stamp('2026-12-10', '00:00'));
  } finally { w.cleanup(); }
});

test('away pointer: the same stretch is asked at most knobs.live.returnAttempts times, then it is let go and the ask ends', async () => {
  const { w, gapTo } = await overnightWorld();
  try {
    const source = createInnerLoopSource(w.host);
    for (let i = 1; i <= HER_DAY_KNOBS.live.returnAttempts; i++) {
      const call = await source.begin(FIRST);
      assert.ok(call, `ask ${i}`);
      assert.notEqual(w.host.core.ledger(FIRST).writtenUntil, gapTo, `still not moved after ask ${i}`);
    }
    assert.equal(await source.begin(FIRST), null, 'the next one lets the stretch go');
    assert.equal(w.host.core.ledger(FIRST).writtenUntil, gapTo);
  } finally { w.cleanup(); }
});

test('away without her world page: no ask, the pointer stays; the screen stretch is still asked', async () => {
  const { w } = await overnightWorld(ON, false);
  try {
    const source = createInnerLoopSource(w.host);
    assert.equal(await source.begin(FIRST), null);
    assert.ok((w.host.core.ledger(FIRST).writtenUntil ?? 0) < stamp('2026-12-10', '00:00'), 'the pointer did not move');
    // A stretch of her own screen time has just ended on top of it (no world page): the screen ask works without one.
    w.state.life = [{ activity: 'humming', from: stamp('2026-12-10', '08:30'), to: stamp('2026-12-10', '08:50') }];
    w.tickAt(stamp('2026-12-10', '09:00'));
    const call = await source.begin(FIRST);
    assert.ok(call);
    assert.match(call!.text, /"day"/);
    assert.doesNotMatch(call!.text, /她的世界/);
  } finally { w.cleanup(); }
});

test('both waiting: the stretch nobody saw goes first, the screen stretch is asked on a later call', async () => {
  const { w } = await overnightWorld();
  try {
    w.state.life = [{ activity: 'humming', from: stamp('2026-12-10', '08:30'), to: stamp('2026-12-10', '08:50') }];
    w.tickAt(stamp('2026-12-10', '09:00'));
    const source = createInnerLoopSource(w.host);
    const first = await source.begin(FIRST);
    assert.match(first!.text, /"away"/);
    await first!.settle({ away: away(2), hasAway: true });
    const second = await source.begin(FIRST);
    assert.match(second!.text, /"day"/);
  } finally { w.cleanup(); }
});

// ---- a cancelled call (the user spoke over it, she was switched away) is not one of the asks ----

test('away pointer: a cancelled call is not one of the asks, however often it happens; the asks that did not work still add up', async () => {
  const { w, gapTo } = await overnightWorld();
  try {
    const source = createInnerLoopSource(w.host);
    const limit = HER_DAY_KNOBS.live.returnAttempts;
    assert.ok(limit >= 2, 'the test needs room for one ask before and one after');
    for (let i = 1; i < limit; i++) assert.ok(await source.begin(FIRST), `ask ${i} that never came back`);
    for (let i = 1; i <= limit + 3; i++) {
      const call = await source.begin(FIRST);
      assert.ok(call, `cancelled ask ${i} is still made`);
      call!.cancelled!();
      call!.cancelled!(); // told twice: given back once
    }
    assert.notEqual(w.host.core.ledger(FIRST).writtenUntil, gapTo, 'nothing was let go by the cancelled ones');
    assert.ok(await source.begin(FIRST), 'the last ask that counts');
    assert.equal(await source.begin(FIRST), null, 'and now the stretch is let go: the earlier asks were not forgotten');
    assert.equal(w.host.core.ledger(FIRST).writtenUntil, gapTo);
  } finally { w.cleanup(); }
});

test('a cancelled call keeps nothing: an answer handed over after it is not stored and moves nothing', async () => {
  const { w } = await overnightWorld();
  try {
    const watched = spy(w.host);
    const call = await createInnerLoopSource(watched.host).begin(FIRST);
    call!.cancelled!();
    await call!.settle({ away: away(2), hasAway: true });
    assert.deepEqual(watched.calls, { accept: 0, mark: 0 });
    assert.equal(entriesOf(w).length, 0);
    assert.ok((w.host.core.ledger(FIRST).writtenUntil ?? 0) < stamp('2026-12-10', '00:00'));
  } finally { w.cleanup(); }
});

test('an answer that was taken is an ask, whatever is said afterwards: "cancelled" after settle gives nothing back', async () => {
  const { w, gapTo } = await overnightWorld();
  try {
    const source = createInnerLoopSource(w.host);
    for (let i = 1; i <= HER_DAY_KNOBS.live.returnAttempts; i++) {
      const call = await source.begin(FIRST);
      assert.ok(call, `ask ${i}`);
      await call!.settle(none); // she answered without the field: an ask that did not work
      call!.cancelled!();
    }
    assert.equal(await source.begin(FIRST), null);
    assert.equal(w.host.core.ledger(FIRST).writtenUntil, gapTo);
  } finally { w.cleanup(); }
});

// ---- after step 1b3 (the host says what the disk did): which answers leave the pointer where it is ----
test('away pointer: any refusal of the host leaves it, her files not being writable too (refused: blocked)', async () => {
  for (const refused of ['off', 'no-card', 'blocked'] as const) {
    const { w } = await overnightWorld();
    try {
      let marks = 0;
      const host = new Proxy(w.host, { get(target, key) {
        if (key === 'accept') return async () => ({ kept: [], dropped: [], stored: true, refused });
        if (key === 'markReturnWritten') return (...args: Parameters<typeof target.markReturnWritten>) => { marks++; return target.markReturnWritten(...args); };
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } });
      const source = createInnerLoopSource(host);
      const call = await source.begin(FIRST);
      await call!.settle({ away: away(2), hasAway: true });
      assert.equal(marks, 0, `${refused}: nothing was taken in, so the pointer is not moved`);
      assert.ok((w.host.core.ledger(FIRST).writtenUntil ?? 0) < stamp('2026-12-10', '00:00'), refused);
      assert.ok(await source.begin(FIRST), `${refused}: the stretch is asked about again`);
    } finally { w.cleanup(); }
  }
});

test('away pointer: a disk that did not take the write is not a refusal: her entries are held, the pointer moves, she is not asked again', async () => {
  let fail = false;
  const stop: LastStop = { at: stamp('2026-12-09', '23:10'), closedMs: 9 * HOUR + 10 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
  const w = makeWorld({ start: stamp('2026-12-10', '08:30'), knobs: ON, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
    if (fail) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    return rename(...args);
  }) as typeof rename } });
  try {
    w.state.lastStop = stop;
    w.tickAt(stamp('2026-12-10', '08:30'));
    await w.host.saveGeneratedWorld(FIRST, world());
    const source = createInnerLoopSource(w.host);
    const call = await source.begin(FIRST);
    assert.ok(call);
    fail = true;
    await call.settle({ away: away(2), hasAway: true });
    assert.equal(entriesOf(w).length, 2, 'held in memory');
    assert.equal(w.host.core.ledger(FIRST).writtenUntil, stop.at + stop.closedMs, 'the pointer moved (in memory; the disk follows)');
    assert.equal(await source.begin(FIRST), null, 'the same stretch is not asked about again');
  } finally { w.cleanup(); }
});

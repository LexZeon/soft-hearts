// DeepSeek review c599, item 6 (docs/claude/2026-12-15-deepseek-c599-fixes.md); started from its repro. Before the fix: settle() went over
// the waiters once. A no-id call passed over because a later waiter was seeking that announcement's id stayed waiting when that later
// waiter was then refused (`mismatch`, wrong tool) in the same pass: nothing looked at it again, so it could wait for the whole turn.
// The randomized test drives many orders of waits and announcements and checks that no call is left waiting while an announcement of
// its name is free (the "never waits forever" property), and that the turn's end lets every one go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { announceableTool, CallAnnouncements, type AnnouncementWait } from '../electron/safety/assistant/call-order';
import { within } from './helpers/until';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test('a no-id call is released by a matching announcement even when an ahead waiter with the wrong tool id is refused', async () => {
  const calls = new CallAnnouncements(1_000);
  const noId = calls.wait('get_status');
  const wrong = calls.wait('set_read_aloud', 'id1');
  calls.announce({ tool: 'get_status', id: 'id1' });
  assert.equal(await within(noId), 'own');
  assert.equal(await within(wrong), 'mismatch');
  calls.end();
});

/** Small seeded generator (mulberry32) so a failure names its seed and can be replayed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

test('randomized orders: after every step no call that may pair by order waits while an announcement of its name is free; the end lets all go', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tools = ['get_status', 'set_read_aloud', 'list_settings'], fallbackMs = 100;
  for (let seed = 1; seed <= 400; seed++) {
    const random = rng(seed), pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
    const calls = new CallAnnouncements(fallbackMs);
    const ids = Array.from({ length: 6 }, (_, i) => `u${i}`);
    const waits: { tool: string; id?: string; at: number; result: AnnouncementWait | null }[] = [];
    const announced: { tool: string; id?: string }[] = [];
    const seen = new Set<string>();
    let now = 0;
    // The oracle, from outside: announcements of a name read minus calls of that name let go as 'own', minus those whose id a waiting call
    // seeks, is a lower bound of the free ones (a held announcement is held by an 'own' call of its name). A waiting call that may pair by
    // order (no id, or its fallback ran) with such a free announcement waits for nothing: the wait-forever this test is about.
    const check = (where: string) => {
      const pending = waits.filter(entry => entry.result === null);
      const sought = new Set(pending.flatMap(entry => entry.id ? [entry.id] : []));
      for (const entry of pending) {
        assert.ok(!(entry.id && seen.has(entry.id)), `seed ${seed} ${where}: a call waits though its own id was read`);
        if (entry.id && now - entry.at < fallbackMs) continue;
        const read = announced.filter(a => a.tool === entry.tool && !(a.id && sought.has(a.id))).length;
        const own = waits.filter(other => other.tool === entry.tool && other.result === 'own').length;
        assert.ok(read - own <= 0, `seed ${seed} ${where}: a ${entry.tool} call waits while ${read - own} announcement(s) of its name are free`);
      }
    };
    for (let step = 0; step < 14; step++) {
      const roll = random();
      if (roll < 0.45) {
        const entry: { tool: string; id?: string; at: number; result: AnnouncementWait | null } = { tool: pick(tools), at: now, result: null };
        if (random() < 0.6) entry.id = pick(ids);
        waits.push(entry);
        void calls.wait(entry.tool, entry.id).then(result => { entry.result = result; });
      } else if (roll < 0.9) {
        const tool = random() < 0.1 ? 'run_command' : pick(tools), id = random() < 0.7 ? pick(ids) : random() < 0.5 ? `f${step}` : undefined;
        calls.announce({ tool, ...(id ? { id } : {}) });
        if (announceableTool(tool) && !(id && seen.has(id))) { announced.push({ tool, ...(id ? { id } : {}) }); if (id) seen.add(id); }
      } else {
        const ms = random() < 0.5 ? 50 : 150;
        now += ms; t.mock.timers.tick(ms);
      }
      await flush();
      check(`step ${step}`);
    }
    now += 1_000; t.mock.timers.tick(1_000); // every fallback has run
    await flush();
    check('after the fallbacks');
    assert.ok(calls.pairing.held <= announced.length, `seed ${seed}: never more held than read`);
    calls.end();
    await flush();
    assert.ok(waits.every(entry => entry.result !== null), `seed ${seed}: the end lets every call go`);
  }
});

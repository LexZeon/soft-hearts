// Two characters each noted the same thing for the very same time: the user hears it once, said by whoever is on the desk
// (docs/claude/2026-12-29-reminders-twins.md). The real store, repeating rules and moments host; only the clock and the inner loop's turn are the test's.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { RepeatReminders } from '../electron/initiative/moments/reminder-repeats';

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, NOW = new Date(2026, 11, 29, 7, 50).getTime(), EIGHT = new Date(2026, 11, 29, 8, 0).getTime();
const DAILY = { days: [0, 1, 2, 3, 4, 5, 6], hour: 8, minute: 0, guessed: false, startTomorrow: false };

/** `someoneElse`: somebody else is at the computer, so she rings without saying the words and it stays due. */
async function world(someoneElse = false) {
  let now = NOW, asked = 0;
  const said: string[] = [];
  const store = new ReminderStore(() => join(tmpdir(), randomUUID()), async () => {});
  const repeats = new RepeatReminders(() => join(tmpdir(), randomUUID()), () => store, async () => {});
  await store.load(); await repeats.load();
  const host: MomentHost = new MomentHost({
    clock: () => now, characterId: () => 'A', presence: () => ({ presence: 'here', interrupt: 'ok', source: 'activity' }), lastInteractionAt: () => now, localMinute: () => 480, enabled: () => true, remindersEnabled: () => true,
    visible: () => true, typing: () => false, visitor: () => someoneElse, call: () => false, asleep: () => false, idleSeconds: () => null, filmPlaying: () => false, nightKey: () => '', restUsed: () => false,
    state: new MomentStateStore(() => null), reminders: store, repeats,
    askSpeech: () => {
      const id = `cue-${++asked}`;
      const claim = host.claims({ id, kind: 'speech' });
      if (!claim) return false;
      claim.put('inner');
      assert.ok(host.promptLine('A'), 'she is told of it'); // as the inner loop builds her prompt: whether she only rings is settled here
      said.push(id);
      queueMicrotask(() => host.done(id, true));
      return true;
    },
  } as unknown as ConstructorParameters<typeof MomentHost>[0]);
  const until = async (at: number) => { for (; now < at; now += 1000) { host.tick(); await Promise.resolve(); await Promise.resolve(); } };
  return { store, repeats, host, said, until, jump(to: number) { now = to; }, get now() { return now; } };
}

test('the same daily one for two characters: said once on the first day and once on the next, and both rules go on', async () => {
  const w = await world();
  w.repeats.add('A', { ...DAILY, what: '吃药' }, NOW); w.repeats.add('B', { ...DAILY, what: '吃药' }, NOW);
  await w.until(EIGHT + 5 * MINUTE);
  assert.equal(w.said.length, 1, `said ${w.said.length} times`);
  w.jump(EIGHT + DAY - 5 * MINUTE);
  await w.until(EIGHT + DAY + 5 * MINUTE);
  assert.equal(w.said.length, 2);
  assert.equal(w.store.theUsers().length, 2, 'each rule still has its next one');
});

test('other words, or another minute, are each said', async () => {
  const w = await world();
  w.store.add('A', { what: '吃药', dueAt: EIGHT, guessed: false }, NOW);
  w.store.add('B', { what: '喝水', dueAt: EIGHT, guessed: false }, NOW);
  w.store.add('B', { what: '吃药', dueAt: EIGHT + 2 * MINUTE, guessed: false }, NOW);
  await w.until(EIGHT + 10 * MINUTE);
  assert.equal(w.said.length, 3);
});

test('somebody else at the computer: it rings once, and both are still waiting', async () => {
  const w = await world(true);
  w.repeats.add('A', { ...DAILY, what: '吃药' }, NOW); w.repeats.add('B', { ...DAILY, what: '吃药' }, NOW);
  await w.until(EIGHT + 5 * MINUTE);
  assert.equal(w.said.length, 1, `rang ${w.said.length} times`);
  assert.equal(w.store.theUsers().length, 2);
});

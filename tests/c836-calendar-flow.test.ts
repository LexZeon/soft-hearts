import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UserProfileStore } from '../electron/memory/user-profile';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { UserProfileReplyCollector } from '../electron/memory/user-profile-reply';
import { createSpecialDay } from '../electron/memory/special-day/wiring';

test('C836: three accepted birthday turns move the desktop calendar from 5 to 15 and back to 5', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c836-calendar-'));
  const scope = { characterId: 'calendar-test', providerScope: 'test-provider' };
  const first = '我的生日是3月5日', second = '我的生日是3月15日';
  const at = (day: number) => new Date(2026, 1, day, 12).getTime();
  let now = at(1), today = now;
  t.mock.method(Date, 'now', () => today);
  const store = new UserProfileStore(dir, { now: () => now });
  const profiles = new UserProfileManagement(store, () => {}, () => scope);
  const calendar = createSpecialDay({
    folder: { enabled: () => false } as never, directory: () => null, characterId: () => scope.characterId,
    profile: () => profiles.get(), persona: () => '', mood: () => ({ snapshot: { primary: 'calm' } }),
    model: () => '', journal: () => {}, calm: () => false,
  });
  async function say(turn: number, text: string, expected: number) {
    today = now = at(turn);
    const id = 'birthday-' + turn;
    const acceptance = store.acceptUserMessage({ requestId: id, messageId: id, source: 'text', text, acceptedAt: now });
    assert.ok(acceptance);
    const reply = UserProfileReplyCollector.create({ store, acceptance, requestId: id, userText: text });
    assert.ok(reply);
    const outcome = await reply.finish({ id, profileReplyAccepted: () => true }, 'complete');
    await store.settled();
    // Probe both dates through the same live host. Keeping both birthdays would fail too.
    const marked = [5, 15].filter(day => {
      today = new Date(2026, 2, day, 12).getTime();
      return calendar.isSpecialToday();
    });
    today = now;
    assert.deepEqual(marked, [expected], 'March birthdays after turn ' + turn);
    assert.deepEqual(outcome, { status: 'saved', added: turn === 3 ? 0 : 1 });
    return store.view().entries;
  }
  try {
    assert.ok(await profiles.activate(scope));
    store.setEnabled(true);
    await store.settled();
    await say(1, first, 5);
    const previous = structuredClone(await say(2, second, 15));
    const original = previous.find(row => row.text === first);
    assert.ok(original);
    const rows = await say(3, first, 5);
    assert.equal(rows.length, 2);
    assert.ok(at(3) > original.updatedAt);
    for (const row of previous) {
      assert.deepEqual(rows.find(item => item.id === row.id), row.id === original.id ? { ...row, updatedAt: at(3) } : row);
    }
  } finally {
    calendar.dispose();
    await store.settled();
    profiles.dispose();
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

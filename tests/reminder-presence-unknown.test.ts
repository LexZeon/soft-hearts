// A reminder the user set is said on time also when nothing tells her whether the user is there: with 「知道你是不是在忙」 off (as shipped) all she knows is when the user last
// spoke to her or touched her, and after ten minutes of that the reminder was held until the user came back to her (T-2006, found in a real window).
// docs/claude/2026-12-27-reminder-presence-unknown.md
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { OpeningHost } from '../electron/brain/opening-host';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { createUserActivity } from '../electron/senses/user-activity';
import type { PresenceView } from '../shared/senses';

const MINUTE = 60_000, START = Date.UTC(2026, 0, 3, 12);

/** The real switch, judgment, opening choice, moments and reminders; only the clock and the inner loop's own turn are the test's. */
async function world(options: { switchOn: boolean; idleSeconds?: () => number; view?: PresenceView }) {
  let now = START;
  const w = { offered: [] as { at: number; focus: string }[], put: [] as string[] };
  const activity = createUserActivity({ directory: () => null, clock: () => now, lastInteractionAt: () => START, idleSeconds: () => options.idleSeconds?.() ?? 0, windowFocused: () => false });
  await activity.load();
  activity.setEnabled(options.switchOn);
  const reminders = new ReminderStore(() => join(tmpdir(), randomUUID()), async () => {});
  await reminders.load();
  reminders.add('A', { what: '喝水', dueAt: START + 40 * MINUTE, guessed: false }, START);
  const presence = () => options.view ?? activity.presence();
  const opening = new OpeningHost({
    clock: () => now, presence: { view: presence }, developerMode: () => false, innerOn: () => true, visitor: () => false, releaseSpeech: () => {},
    loop: { claims: () => false, asleep: () => false, offerOpportunity: (_cue: unknown, focus: string) => { w.offered.push({ at: now - START, focus }); return true; } },
  } as unknown as ConstructorParameters<typeof OpeningHost>[0]);
  let asked = 0;
  const host: MomentHost = new MomentHost({
    clock: () => now, characterId: () => 'A', presence, lastInteractionAt: () => START, localMinute: () => 840, enabled: () => true, remindersEnabled: () => true,
    visible: () => true, typing: () => false, visitor: () => false, call: () => false, asleep: () => false, idleSeconds: () => null, filmPlaying: () => false, nightKey: () => '', restUsed: () => false,
    state: new MomentStateStore(() => null), reminders,
    askSpeech: () => {
      opening.claim({ id: `cue-${++asked}`, at: now, kind: 'speech' } as Parameters<OpeningHost['claim']>[0], { moment: (cue: Parameters<MomentHost['claims']>[0]) => {
        const claim = host.claims(cue);
        return claim && { ...claim, put: (outcome: Parameters<typeof claim.put>[0]) => { w.put.push(outcome); claim.put(outcome); } };
      } } as unknown as Parameters<OpeningHost['claim']>[1], { characterId: 'A', snapshot: {}, parameters: {} } as unknown as Parameters<OpeningHost['claim']>[2]);
      return true;
    },
  } as unknown as ConstructorParameters<typeof MomentHost>[0]);
  return { ...w, until(at: number, step = 1_000) { for (; now < START + at; now += step) { activity.tick(); host.tick(); } } };
}

test('switch off, forty minutes after the last word to her: the reminder is said when it is due', async () => {
  const w = await world({ switchOn: false });
  w.until(40 * MINUTE + 30_000);
  assert.equal(w.offered.length, 1, `held: ${w.put.join(' ')}`);
  assert.equal(w.offered[0]!.focus, 'moment');
  assert.ok(w.offered[0]!.at - 40 * MINUTE < 2_000, `${(w.offered[0]!.at - 40 * MINUTE) / 1000} s late`);
});

test('switch on and nobody at the keyboard for long: known to be away, so it still waits for the user to come back', async () => {
  let still = 0;
  const w = await world({ switchOn: true, idleSeconds: () => still });
  w.until(5 * MINUTE);
  still = 45 * 60;
  w.until(42 * MINUTE);
  assert.equal(w.offered.length, 0);
  still = 0;
  w.until(43 * MINUTE);
  assert.equal(w.offered.length, 1);
});

test('switch on, and a look at the screen that could not tell: that is a reason to wait, as before', async () => {
  const w = await world({ switchOn: true, view: { presence: 'unknown', interrupt: 'no', source: 'screen', why: 'look-unknown' } });
  w.until(41 * MINUTE);
  assert.equal(w.offered.length, 0);
  assert.ok(w.put.length > 0 && w.put.every(one => one === 'held'), w.put.join(' '));
});

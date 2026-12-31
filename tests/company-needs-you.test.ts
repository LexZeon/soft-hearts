// 「安静地待在一起」needs something that says the user is there: with 「知道你是不是在忙」 off, an absence is not time together
// (docs/claude/2026-12-25-small-leftovers-words.md, item 4).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { COMPANY_KNOBS, MoodCompany, notThere } from '../electron/mood/company';
import { PresenceJudge } from '../shared/behaviors/user-activity/presence';

const T0 = 2_000_000_000_000, MIN = 60_000;

/** Twenty quiet minutes beside her, the switch off: the presence judgment as the app asks it. */
function twentyQuietMinutes(camera: boolean, lastInteractionAt: (now: number) => number): { moments: number; boredom: number } {
  const judge = new PresenceJudge(), noted: string[] = [];
  const company = new MoodCompany(kind => noted.push(kind));
  let now = T0;
  company.besideFrom(() => ({ since: T0 }) as never);
  company.awayFrom(() => notThere(judge.judge(now, { switchOn: false, lastInteractionAt: lastInteractionAt(now), activity: null, person: null, screenOn: false }).presence, camera));
  for (let minute = 0; minute <= 20; minute++) { now = T0 + minute * MIN + (minute ? 1000 : 0); company.tick('her', now, null); }
  return { moments: noted.filter(kind => kind === 'quiet-together').length, boredom: company.eased('her', { perMinute: 1 }).perMinute };
}

test('switch off, nothing from the user: not counted as time together, and her boredom does not ebb', () => {
  assert.deepEqual(twentyQuietMinutes(false, () => T0), { moments: 0, boredom: 1 });
});

test('switch off, but the camera sees somebody, or the user keeps touching her: it counts', () => {
  const seen = twentyQuietMinutes(true, () => T0);
  assert.ok(seen.moments > 0); assert.equal(seen.boredom, -COMPANY_KNOBS.boredomEases);
  assert.ok(twentyQuietMinutes(false, now => now - MIN).moments > 0);
});

test('what says nothing about the user being there', () => {
  assert.equal(notThere('away', true), true);
  assert.equal(notThere('unknown', false), true);
  assert.equal(notThere(undefined, false), true);
  for (const presence of ['idle', 'busy', 'back'] as const) assert.equal(notThere(presence, false), false);
  assert.equal(notThere('unknown', true), false);
});

test('the app asks exactly this', () => {
  assert.ok(readFileSync('electron/wiring/mood-wiring.ts', 'utf8').includes('company.awayFrom(() => notThere(userActivity?.presence()?.presence, poseSensing?.latestSignal()?.present === true));'));
});

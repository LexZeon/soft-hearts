// docs/claude/2026-12-26-read-3-presence.md: a meeting verdict lapsing is not the meeting ending, and keys lying still are not the user leaving.
// Fake clock and readings; no real screen, keyboard or model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PresenceJudge, backSentence } from '../shared/behaviors/user-activity/presence';
import { momentPromptLine } from '../shared/behaviors/moments/prompt';
import type { PresenceContext, UserActivitySample } from '../shared/behaviors/user-activity/interface';
import { createUserActivity } from '../electron/senses/user-activity';
import { ScreenGlance } from '../electron/senses/screen-glance';
import type { ForegroundReading } from '../electron/senses/foreground-app';

const SECOND = 1_000, MINUTE = 60_000;
const T0 = Date.UTC(2026, 10, 10, 2, 0, 0);
const sample = (now: number, idleSeconds: number, extra: Partial<UserActivitySample> = {}): UserActivitySample =>
  ({ now, idleSeconds, locked: false, asleep: false, windowFocused: false, ...extra });
const ctx = (extra: Partial<PresenceContext> = {}): PresenceContext => ({ switchOn: true, lastInteractionAt: null, activity: null, screenOn: true, ...extra });

/** A meeting seen at T0 + 0 by a look; `run` then ticks every second with what is in front. */
function inMeeting() {
  const j = new PresenceJudge();
  j.tick(sample(T0, 130), null, true);
  const token = j.beginLook(T0, ctx())!;
  j.endLook(token, 'meeting', T0);
  let now = T0;
  const run = (seconds: number, idle: number, call: boolean) => { for (let i = 0; i < seconds; i++) { now += SECOND; j.tick(sample(now, idle), null, call); } return now; };
  return { j, run };
}

test('the meeting program still in front: typing after the verdict lapsed is still the meeting', () => {
  const { j, run } = inMeeting();
  const now = run(10 * 60, 3, true);
  const view = j.judge(now, ctx());
  assert.deepEqual([view.presence, view.interrupt, view.lookWanted ?? false], ['meeting', 'no', false], 'no look is asked while typing, as before');
});

test('looks used up and somebody in front of the camera: still the meeting, not "present"', () => {
  const { j, run } = inMeeting();
  let now = T0;
  for (let i = 0; i < 5; i++) { now = run(3 * 60 + 2, 200, true); const token = j.beginLook(now, ctx({ person: true })); assert.ok(token !== null); j.endLook(token, null, now); }
  now = run(3 * 60 + 2, 200, true);
  assert.equal(j.looksInLastHour(now), 6);
  const view = j.judge(now, ctx({ person: true }));
  assert.deepEqual([view.presence, view.interrupt], ['meeting', 'no']);
});

test('looks are asked exactly when they were before; another verdict ends the meeting', () => {
  const { j, run } = inMeeting();
  const now = run(3 * 60 + 2, 200, true);
  const view = j.judge(now, ctx());
  assert.deepEqual([view.presence, view.lookWanted], ['meeting', true]);
  const token = j.beginLook(now, ctx())!;
  j.endLook(token, 'working', now);
  assert.equal(j.judge(run(1, 3, true), ctx()).presence, 'idle');
});

test('the meeting program gone from the front for longer than a verdict holds, or sharing off: let go, and it does not come back by itself', () => {
  const left = inMeeting();
  left.run(5 * 60, 3, true);
  assert.equal(left.j.judge(left.run(2 * 60, 3, false), ctx()).presence, 'meeting', 'notes in another window for a moment');
  assert.equal(left.j.judge(left.run(2 * 60, 3, false), ctx()).presence, 'idle');
  assert.equal(left.j.judge(left.run(60, 3, true), ctx()).presence, 'idle', 'opening the program again hours later is not that meeting');
  const off = inMeeting();
  off.run(5 * 60, 3, true);
  off.j.forgetScreen();
  assert.equal(off.j.judge(off.run(1, 3, true), ctx()).presence, 'idle');
  const none = inMeeting();
  assert.equal(none.j.judge(none.run(4 * 60, 3, false), ctx()).presence, 'idle', 'a meeting seen in no meeting program holds as long as before');
});

test('the host passes the reading on to the judgment', async () => {
  let now = T0, idle = 130, call = true;
  const host = createUserActivity({ directory: () => null, idleSeconds: () => idle, windowFocused: () => false, clock: () => now,
    screen: { on: () => true, capture: async () => 'data:image/jpeg;base64,x', ask: async () => '开会', callInFront: () => call } });
  await host.load();
  host.tick(now);
  assert.equal(host.askLook(now), true);
  for (let i = 0; i < 30; i++) await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(host.presence(now).presence, 'meeting');
  idle = 3;
  for (let i = 0; i < 10 * 60; i++) { now += SECOND; host.tick(now); }
  assert.equal(host.presence(now).presence, 'meeting');
  call = false;
  for (let i = 0; i < 4 * 60; i++) { now += SECOND; host.tick(now); }
  assert.notEqual(host.presence(now).presence, 'meeting');
});

test('the foreground reading: a meeting program in front now, and only while sharing', () => {
  let feed: (value: ForegroundReading) => void = () => {};
  let now = T0;
  const glance = new ScreenGlance({ probe: { start: reading => { feed = reading; }, stop: () => {} }, thumbnail: async () => null, classify: async () => '', mayLook: () => false, clock: () => now });
  assert.equal(glance.callInFront(), false);
  glance.setSharing(true);
  feed({ exe: 'Zoom.exe' });
  assert.equal(glance.callInFront(), true);
  now += 2 * SECOND; feed('self');
  assert.equal(glance.callInFront(), true, 'her own window in front for a moment');
  now += MINUTE; feed('self');
  assert.equal(glance.callInFront(), false);
  for (const exe of ['chrome.exe', 'Code.exe', 'Weixin.exe']) { feed({ exe }); assert.equal(glance.callInFront(), false, exe); }
  feed({ exe: 'wemeetapp.exe' });
  assert.equal(glance.callInFront(), true);
  now += MINUTE;
  assert.equal(glance.callInFront(), false, 'the reader stopped telling');
  glance.setSharing(false);
  assert.equal(glance.callInFront(), false);
});

test('keys lying still are not "the user left": only a locked or sleeping computer is told so', () => {
  const back = (locked: boolean) => {
    const j = new PresenceJudge();
    j.tick(sample(T0, 0));
    j.tick(sample(T0 + 40 * MINUTE, 40 * 60, { locked }));
    j.tick(sample(T0 + 40 * MINUTE + SECOND, 0));
    return j.judge(T0 + 40 * MINUTE + SECOND, ctx());
  };
  assert.equal(backSentence(back(false)), '用户有约 40 分钟没碰键盘和鼠标，刚又碰了。');
  assert.equal(backSentence(back(true)), '用户离开电脑约 40 分钟，刚回来。');
  assert.equal(momentPromptLine({ kind: 'back', facts: { awayMinutes: 12 } }).includes('离开电脑'), false);
  assert.match(momentPromptLine({ kind: 'back', facts: { awayMinutes: 12 } }), /约 12 分钟没碰键盘和鼠标/u);
});

test('walked away and left the program in front: that is away again, not a meeting for ever', () => {
  const { j, run } = inMeeting();
  const now = run(30 * 60, 6 * 60, true);
  const view = j.judge(now, ctx({ screenOn: true }));
  assert.notEqual(view.presence, 'meeting', 'nothing says anybody is there');
  const off = inMeeting();
  const later = off.run(30 * 60, 200, true);
  assert.equal(off.j.judge(later, ctx({ person: false })).presence, 'away', 'the camera sees nobody');
  const quiet = inMeeting();
  quiet.run(30 * 60, 6 * 60, true);
  assert.equal(quiet.j.judge(quiet.run(1, 3, true), ctx()).presence, 'meeting', 'listening without touching a key, then a note: the same meeting');
});

test('a program that stays in front all day does not stay in a meeting all day', () => {
  const { j, run } = inMeeting();
  assert.equal(j.judge(run(55 * 60, 3, true), ctx()).presence, 'meeting');
  assert.equal(j.judge(run(10 * 60, 3, true), ctx()).presence, 'idle', 'an hour after the last look that saw it');
});

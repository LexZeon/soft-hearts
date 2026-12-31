// DeepSeek c640-14/15/17/18/19 and the sweep after them (docs/claude/2026-12-24-audit-c639-640-clock.md): the computer's clock put back
// while the app runs. What is only of this run must not wait for the wall clock to come round again. Here the wall clock and the run's own
// clock are both ours: `clocks.pass` moves both, `clocks.setBack` moves only the wall one (as Windows does).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { PetTopmostGuard, type TopmostWindow } from '../electron/stage/pet-topmost'; // no-pet-ok: the existing module's and class's names
import { SingleEmojiCues } from '../electron/stage/single-emoji-cues';
import { CompanionStepAside, type StepRect } from '../electron/stage/companion-step-aside';
import { SOFT_WATCH_MS, SoftLink } from '../electron/stage/soft-link';
import { ClaudeStartGate, CLAUDE_START_GATE } from '../electron/brain/claude-start-gate';
import { PACE_HOLD_MS, stagePace } from '../src/stage/stage-pace';
import { RecentCare, CARE_CARRY_MS } from '../electron/mood/recent-care';
import { SharedLook } from '../electron/unbound/company/shared-senses';
import { HaikuPlanner } from '../shared/behaviors/watch-timeline/scheduler';
import { WATCH_TIMELINE_KNOBS } from '../shared/behaviors/watch-timeline/knobs';
import { DEFAULT_EMOJI_SETTINGS } from '../shared/stage/single-emoji';

const HOUR = 3_600_000;
function clocks(t: TestContext) {
  let wall = 1_800_000_000_000, run = 50_000;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => run);
  return { pass(ms: number) { wall += ms; run += ms; }, setBack(ms = HOUR) { wall -= ms; } };
}

test('c640-15: a lost topmost style is put back after the usual wait, not after the clock has come round again', t => {
  const time = clocks(t);
  let top = false;
  const win: TopmostWindow = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, isAlwaysOnTop: () => top,
    setAlwaysOnTop: flag => { top = flag; }, moveTop: () => {} };
  const guard = new PetTopmostGuard({ window: () => win, wanted: () => true }); // no-pet-ok: the existing class name
  assert.equal(guard.check(), 'applied');
  top = false; time.setBack(); time.pass(3_000);
  assert.equal(guard.check(), 'applied');
});

test('c640-17: her own emoji come again after the quiet time, whatever the wall clock did', t => {
  const time = clocks(t);
  const shown: string[] = [];
  const settings = { ...structuredClone(DEFAULT_EMOJI_SETTINGS), enabled: true, playfulOnly: false };
  const cues = new SingleEmojiCues({ context: () => 'scope', settings: () => settings, available: () => true, show: cue => { shown.push(cue.id); return true; }, hide: () => {} });
  t.after(() => cues.dispose());
  assert.equal(cues.offer('reply-1', settings.selected[0], 'scope'), true);
  cues.answered(shown[0], true);
  time.setBack(); time.pass(10 * 60_000);
  assert.equal(cues.offer('reply-2', settings.selected[0], 'scope'), true);
});

test('c640-18: a step aside under way finishes when the clock is set back in the middle of it', () => {
  let now = 100_000;
  let bounds: StepRect = { x: 1000, y: 470, width: 400, height: 560 };
  const pending: (() => void)[] = [];
  const aside = new CompanionStepAside({ window: () => ({ isDestroyed: () => false, getBounds: () => ({ ...bounds }), setBounds: next => { bounds = { ...next }; } }),
    region: () => ({ x: 300, y: 742, width: 944, height: 200 }), area: () => ({ x: 0, y: 0, width: 1920, height: 1040 }), dragging: () => false, enabled: () => true,
    clickThrough: () => true, now: () => now, schedule: fn => { pending.push(fn); return () => { const i = pending.indexOf(fn); if (i >= 0) pending.splice(i, 1); }; } });
  aside.check();
  assert.equal(aside.moving, true);
  now -= HOUR;
  for (let i = 0; i < 5 && pending.length; i++) { now += 100; pending.shift()!(); }
  assert.equal(aside.moving, false);
  assert.notDeepEqual({ x: bounds.x, y: bounds.y }, { x: 1000, y: 470 });
});

test('c640-19: the soft page stops counting as watching after its 9 seconds', t => {
  const time = clocks(t);
  const link = new SoftLink({ shownIn: () => 'window', send: () => true, push: () => {}, id: () => 'x' });
  link.watch();
  assert.equal(link.watching, true);
  time.setBack(); time.pass(SOFT_WATCH_MS + 1_000);
  assert.equal(link.watching, false);
});

test('c640-14: a frame time earlier than the last activity is not "just active"', () => {
  const at = { setting: 60, userAway: true, asleep: false, calmSwitch: false, calm: true };
  assert.equal(stagePace({ ...at, now: 100 + PACE_HOLD_MS - 1, lastActiveAt: 100 }).mode, 'full');
  assert.equal(stagePace({ ...at, now: 100, lastActiveAt: 1_000_000 }).mode, 'away');
});

test('the pause after a login failure lasts its minute, not the whole jump', t => {
  const time = clocks(t);
  const gate = new ClaudeStartGate();
  gate.noteFailed('Not logged in · Please run /login');
  assert.equal(gate.paused, true);
  time.setBack(); time.pass((CLAUDE_START_GATE.loginPauseMs ?? 60_000) + 1_000);
  assert.equal(gate.paused, false);
});

test('the caring tone of the last ten minutes does not last for the jump', () => {
  let now = 1_800_000_000_000;
  const care = new RecentCare(() => now);
  care.note('gene', 'support');
  assert.equal(care.carry('gene', { context: 'neutral' }).context, 'support');
  now -= HOUR; now += CARE_CARRY_MS + 1_000;
  assert.equal(care.carry('gene', { context: 'neutral' }).context, 'neutral');
});

test('the others on the stage read their senses anew, not a value from before the jump', async () => {
  let now = 1_800_000_000_000, value = 'old';
  const sense = new SharedLook(() => value, () => now, 1_000);
  assert.equal(await sense.read(), 'old');
  value = 'new'; now -= HOUR;
  assert.equal(await sense.read(), 'new');
});

test('watching together: the frame and summary budgets of the old clock do not stay spent', () => {
  let now = 1_800_000_000_000;
  const planner = new HaikuPlanner(() => now, { ...WATCH_TIMELINE_KNOBS.haiku, framesPerHour: 1, queuedFrames: 9 });
  planner.setConditions({ watch: true, screen: true });
  const take = (kind: 'frame' | 'summary') => { assert.equal(planner.enqueue(kind).accepted, true, kind); planner.finish(planner.next()!); };
  take('frame'); take('summary');
  now -= 2 * HOUR;
  take('frame'); take('summary');
});

// Review: on macOS and Linux the run's own clock may stand still while the computer sleeps.
test('a sleep the run clock did not count still makes the start gate cold again', t => {
  let wall = 1_800_000_000_000, run = 50_000;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => run);
  const gate = new ClaudeStartGate();
  gate.noteAnswered();
  assert.equal(gate.warm, true);
  wall += 8 * HOUR; run += 1_000; // asleep for the night, not counted by the run clock
  assert.equal(gate.warm, false, 'the first process after the night goes alone');
  gate.noteAnswered();
  wall -= HOUR; run += CLAUDE_START_GATE.freshMs + 1_000;
  assert.equal(gate.warm, false);
});

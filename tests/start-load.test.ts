// A window's page that fails its first load is tried again before the start is given up (docs/claude/2026-12-29-slow-quit.md): the whole
// app under the stand-ins, electron/foundation/page-life/start-load.ts and the hold on the page watch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

interface Report { attempts: { role: string; at: number }[]; failedAfterMs: number; errorBoxes: number; boxes: string[]; quitBeforeSwitch: boolean; quitAfterSwitch: boolean }
async function run(mode: string): Promise<Report> {
  process.env.STAND_IN_START_FAIL = mode;
  try { return await runScenario<Report>('start-load-fails.ts', 'START-LOAD-REPORT'); } finally { delete process.env.STAND_IN_START_FAIL; }
}
const of = (report: Report, role: string) => report.attempts.filter(a => a.role === role);

for (const mode of ['once', 'renderer']) test(`a control window whose first load fails (${mode}) is loaded again, once, and the start goes on`, { timeout: standInTimeout() }, async () => {
  const report = await run(mode);
  assert.equal(of(report, 'controls').length, 2, 'tried again by the start alone: the page watch does not load it too');
  assert.equal(of(report, 'pet').length, 1, 'her window is left alone'); // no-pet-ok: the stand-in's role name
  assert.ok(of(report, 'controls')[1]!.at - of(report, 'controls')[0]!.at >= 900, 'after about a second');
  assert.deepEqual([report.errorBoxes, report.boxes.length, report.quitBeforeSwitch], [0, 0, false]);
});

test('three failed loads end in the failure box, and the quit switch still closes the app while it is open', { timeout: standInTimeout() }, async () => {
  const report = await run('always'), controls = of(report, 'controls');
  assert.equal(controls.length, 3);
  assert.ok(controls[2]!.at - controls[1]!.at >= 2_900, 'the second wait is longer');
  assert.equal(report.errorBoxes, 0, 'never the box that blocks the main thread');
  assert.equal(report.boxes.length, 1);
  assert.match(report.boxes[0]!, /ERR_FAILED/u);
  assert.deepEqual([report.quitBeforeSwitch, report.quitAfterSwitch], [false, true]);
});

test('a page file that is not there is said at once, without tries', { timeout: standInTimeout() }, async () => {
  const report = await run('missing');
  assert.equal(of(report, 'controls').length, 1);
  assert.equal(report.boxes.length, 1);
  assert.match(report.boxes[0]!, /ERR_FILE_NOT_FOUND/u);
  assert.equal(report.quitAfterSwitch, true);
});

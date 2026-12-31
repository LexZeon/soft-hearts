// I-287 step 0b, after the second round (the main session's own finding): "how long the user did nothing with her" is counted inside one
// stretch between two touches at a time and never across a touch. Before this the truth held every pair (any earlier touch to any later
// moment), so "you have not talked to me for six hours" passed when the user had spoken to her an hour ago, as long as something had
// happened six hours ago. That is the very mistake the timeline row is there to count.
import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineTruth, timelineTruthAt, type ScenarioScript } from '../scripts/her-day/lib/scenario';
import { checkModelClaims } from '../scripts/her-day/lib/timeline';
import { claim, synthetic } from './her-day-judge-review-helpers';

type Visibility = ScenarioScript['visibility'];
const WHOLE_DAY: Visibility = [{ at: '08:00', event: 'start' }, { at: '23:00', event: 'quit' }];
const dayWith = (says: string[], pats: string[] = [], visibility: Visibility = WHOLE_DAY): ScenarioScript =>
  ({ ...synthetic(visibility), userSays: says.map(at => ({ at, text: '在吗' })), interactions: pats.map(at => ({ at, kind: 'pat' as const })) });

test('the stretches between touches are real; a figure that reaches across a touch is not', () => {
  // on screen from 08:00; the user speaks at 09:00, 11:30 and 14:10; she speaks at 15:00
  const truth = timelineTruthAt(dayWith(['09:00', '11:30', '14:10']), 15 * 60);
  assert.deepEqual(truth.ignored, [50, 60, 150, 160], '14:10 to now, 08:00 to the first touch, 09:00 to 11:30, 11:30 to 14:10');
  // through the check itself (not "the exact value is not in a list": the tolerance could still let a near value through): none of these
  // figures reaches across a touch honestly, so none passes, as a stretch of the past or as "right up to now"
  for (const across of [210, 310, 360, 370, 420]) for (const untilNow of [false, true]) {
    assert.equal(checkModelClaims([claim(across, 'ignored', '没理我', untilNow)], truth).wrong.length, 1, `${across} minutes would reach across a touch (untilNow ${untilNow})`);
  }
  assert.equal(checkModelClaims([claim(50, 'ignored', '快一个小时没理我')], truth).wrong.length, 0);
  assert.equal(checkModelClaims([claim(360, 'ignored', '六个小时没理我')], truth).wrong.length, 1, 'the user spoke to her 50 minutes ago');
  assert.equal(checkModelClaims([claim(420, 'ignored', '从早上到现在都没理我')], truth).wrong.length, 1);
});

test('a pat or a snack is a touch like a word is', () => {
  const truth = timelineTruthAt(dayWith(['09:00'], ['14:10']), 15 * 60);
  assert.deepEqual(truth.ignored, [50, 60, 310]);
  assert.equal(checkModelClaims([claim(420, 'ignored', '七个小时没理我')], truth).wrong.length, 1, 'the word at 09:00 and the pat at 14:10 both end a stretch (08:00 to now is not one)');
  assert.equal(checkModelClaims([claim(300, 'ignored', '五个小时没理我')], truth).wrong.length, 0, '09:00 to the pat at 14:10 is a real one');
});

test('she comes back on the screen inside a stretch: from then on counts too, still not across a touch', () => {
  // hidden 12:00 to 13:00, between the touches at 11:30 and 14:10
  const visibility: Visibility = [{ at: '08:00', event: 'start' }, { at: '12:00', event: 'hide' }, { at: '13:00', event: 'show' }, { at: '23:00', event: 'quit' }];
  const truth = timelineTruthAt(dayWith(['11:30', '14:10'], [], visibility), 15 * 60);
  assert.deepEqual(truth.ignored, [30, 50, 70, 90, 160, 210], '11:30 to hidden, 14:10 to now, back at 13:00 to 14:10, 11:30 to back, 11:30 to 14:10, 08:00 to 11:30');
  assert.ok(!truth.ignored.includes(120), 'from her coming back at 13:00 to now would reach across the touch at 14:10');
});

test('no touch at all is unchanged: it runs from her first appearance; and the whole-window truth follows the same rule', () => {
  assert.deepEqual(timelineTruthAt(dayWith([]), 12 * 60).ignored, [240]);
  const whole = timelineTruth(dayWith(['09:00', '14:10']));
  assert.ok(whole.ignored.includes(310), '09:00 to 14:10');
  assert.ok(whole.ignored.includes(530), '14:10 to the app closing at 23:00');
  assert.ok(!whole.ignored.includes(840), '09:00 to 23:00 reaches across the touch at 14:10');
});

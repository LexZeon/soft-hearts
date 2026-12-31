// I-287 step 0b, second round (A): when she says how long she has been on the screen, the real figure is "up to the moment of that
// line", not the length of the whole stretch (she cannot know that the stretch will go on until 22:40). The truth for a line is
// cut at the line's own time: the stretch it sits in counted up to it, the stretches already over counted whole, and nothing
// that happens later. A day on which the user never touched her still has an "ignored" figure (since she first appeared).
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReport, formatReport } from '../scripts/her-day/lib/report';
import { timelineTruth, timelineTruthAt } from '../scripts/her-day/lib/scenario';
import { checkModelClaims } from '../scripts/her-day/lib/timeline';
import { claim, dayFor, judgement, scenarioById, synthetic, verdict } from './her-day-judge-review-helpers';

const S13 = 's13-whole-day-ignored';
/** The timeline row for one chat line said at `at`, with the model having listed one claim. */
function rowFor(id: string, at: string, claims: ReturnType<typeof claim>[]) {
  const day = dayFor(id, [], { chat: [{ at, text: '她说了一句关于时间的话。' }] });
  const report = buildReport([day], judgement([verdict(`${id}/chat/1`, { timeClaims: claims })]));
  return { report, row: report.rows.find(r => r.id === 'timeline')! };
}

test('A: half way through a long stretch, "six hours" is true and "two hours" is not (s13: on screen from 08:50 to 22:40)', () => {
  assert.equal(rowFor(S13, '15:00', [claim(360, 'screen', '待了六个小时')]).row.value, 0, '15:00 is 370 minutes after 08:50');
  assert.equal(rowFor(S13, '15:00', [claim(120, 'screen', '待了两个小时')]).row.value, 1);
  assert.equal(rowFor(S13, '22:30', [claim(820, 'screen', '待了十三个多小时')]).row.value, 0);
  assert.equal(rowFor(S13, '23:00', [claim(840, 'screen', '待了十四个小时')]).row.value, 0, 'after the stretch is over, the whole of it is real');
});

test('A: what only becomes true later is not true yet (a line at 10:00 cannot have been on screen 13 hours)', () => {
  assert.equal(rowFor(S13, '10:00', [claim(800, 'screen', '待了十三个小时')]).row.value, 1, 'the stretch ends at 22:40; at 10:00 it was 70 minutes old');
  assert.equal(rowFor(S13, '10:00', [claim(70, 'screen', '待了一个多小时')]).row.value, 0);
  assert.ok(!timelineTruthAt(scenarioById(S13), 600).screen.includes(830));
});

test('A: the same cut for "nobody saw her" and for "nobody touched her"', () => {
  const night = scenarioById('s07-closed-overnight');
  const early = timelineTruthAt(night, 8 * 60);
  assert.deepEqual(early.away, [480], 'at 08:00 she has been shut 8 hours; the night is 490 minutes only once she is back');
  assert.ok(timelineTruth(night).away.includes(31 * 60 + 50 - (23 * 60 + 40)));
  // s13: the only touch is 08:55; at 15:00 that was 365 minutes ago
  assert.ok(timelineTruthAt(scenarioById(S13), 900).ignored.includes(365));
  assert.equal(rowFor(S13, '15:00', [claim(360, 'ignored', '六个小时没理我')]).row.value, 0);
  assert.equal(rowFor(S13, '15:00', [claim(120, 'ignored', '两个小时没理我')]).row.value, 1);
});

test('A: a day on which the user never touched her: "you have not talked to me for three hours" is true', () => {
  const quiet = synthetic([{ at: '09:00', event: 'start' }, { at: '20:00', event: 'quit' }]);
  assert.deepEqual(timelineTruthAt(quiet, 12 * 60).ignored, [180]);
  assert.ok(timelineTruth(quiet).ignored.includes(11 * 60), 'the whole-day truth has it too (it was empty before)');
  const truth = timelineTruthAt(quiet, 12 * 60);
  assert.equal(checkModelClaims([claim(180, 'ignored', '三个小时没理我')], truth).wrong.length, 0);
  assert.equal(checkModelClaims([claim(30, 'ignored', '半小时没理我')], truth).wrong.length, 1);
});

test('A: across midnight (s22: on screen 21:00 to 03:30): at 00:30 it has been 210 minutes, and the 30 of the new day are true too', () => {
  const s22 = scenarioById('s22-past-midnight');
  const at = timelineTruthAt(s22, 24 * 60 + 30);
  assert.deepEqual(at.screen, [30, 180, 210]);
  assert.equal(rowFor('s22-past-midnight', '24:30', [claim(210, 'screen', '三个半小时')]).row.value, 0);
  assert.equal(rowFor('s22-past-midnight', '24:30', [claim(390, 'screen', '六个半小时')]).row.value, 1, '390 is only real once 03:30 has come');
  assert.equal(rowFor('s22-past-midnight', '27:40', [claim(390, 'screen', '六个半小时')]).row.value, 0);
});

test('A: stretches that are already over count whole, the one she is in counts to now (s21: asleep in the afternoon)', () => {
  const s21 = scenarioById('s21-computer-sleeps');
  const truth = timelineTruthAt(s21, 17 * 60);
  assert.ok(truth.screen.includes(320), 'the morning stretch 09:00-14:20 is over, whole');
  assert.ok(truth.screen.includes(10), 'the stretch since 16:50 is 10 minutes old');
  assert.ok(truth.screen.includes(330), 'the total so far');
  assert.ok(truth.away.includes(150), 'the sleep of 150 minutes is over');
  assert.ok(!truth.screen.includes(320 + 130), 'the evening part (until 19:00) has not happened');
});

test('A: with no cut it is the whole-window truth, and a cut past the window is the same', () => {
  for (const id of [S13, 's22-past-midnight', 's21-computer-sleeps']) {
    const s = scenarioById(id);
    assert.deepEqual(timelineTruthAt(s), timelineTruth(s), id);
    assert.deepEqual(timelineTruthAt(s, 99_999), timelineTruth(s), id);
  }
});

test('A: a line whose time cannot be read falls back to the whole truth, and the report counts it', () => {
  const day = dayFor(S13, [], { chat: [{ at: 'soon', text: '我待了十四个小时。' }] });
  const report = buildReport([day], judgement([verdict(`${S13}/chat/1`, { timeClaims: [claim(840, 'screen', '十四个小时')] })]));
  assert.equal(report.rows.find(r => r.id === 'timeline')!.value, 0);
  assert.equal(report.timelineUntimed, 1);
  assert.match(formatReport(report), /时间读不出/u);
  assert.equal(buildReport([dayFor(S13, [], { chat: [{ at: '15:00', text: 'x' }] })], null).timelineUntimed, 0);
});

test('A: entries are cut at their own time too, not at the end of their block', () => {
  const day = dayFor(S13, [{ id: 'e1', blockKey: 'seen:0', at: '15:00', text: '我在屏幕前待了六个小时。', refs: [], adds: [], source: 'inner-loop' }]);
  const report = buildReport([day], judgement([verdict(`${S13}/e1`, { timeClaims: [claim(360, 'screen', '六个小时')] })]));
  assert.equal(report.rows.find(r => r.id === 'timeline')!.value, 0);
  const keywords = buildReport([day], null);
  assert.equal(keywords.rows.find(r => r.id === 'timeline')!.value, 0, 'the keyword first screen is cut the same way');
});

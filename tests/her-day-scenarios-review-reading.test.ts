// I-287 step 0b: reading a scenario after the review of the judge: a field of the wrong type is an error (not silently "no lines"), a
// 7-day window can be written (three-digit hours), a tolerance of the wrong type is refused, and legal scenarios read.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseClock } from '../scripts/her-day/lib/clock';
import { SCENARIO_DIR } from '../scripts/her-day/lib/load';
import { readScenario, timelineTruth } from '../scripts/her-day/lib/scenario';

const raw = () => JSON.parse(readFileSync(path.join(SCENARIO_DIR, 's13-whole-day-ignored.json'), 'utf8'));

test('S1: every list field that is not a list is refused, naming the field (it would make real lines of the day vanish)', () => {
  for (const [field, value] of [['userSays', { at: '08:55', text: '嗯' }], ['specifics', '屏幕'], ['forbidden', 'x'], ['addressAllowed', 5], ['interactions', {}], ['herProactive', 'a'], ['herLife', 1], ['visibility', 'x']] as const) {
    const out = readScenario({ ...raw(), [field]: value });
    assert.equal(out.scenario, null, field);
    assert.match(out.errors.join(), new RegExp(field, 'u'));
  }
  assert.ok(readScenario(raw()).scenario, 'the same scenario unchanged still reads');
  const noOptional = raw(); delete noOptional.interactions; delete noOptional.herProactive; delete noOptional.herLife;
  assert.ok(readScenario(noOptional).scenario, 'a list field that is simply missing means none');
});

test('S2: a legal 7-day window needs clock hours past 99', () => {
  assert.equal(parseClock('120:00'), 7200);
  assert.equal(parseClock('167:59'), 167 * 60 + 59);
  assert.equal(parseClock('1234:00'), null);
  const sevenDays = {
    id: 'week-window', title: '一周的窗口', purpose: '看七天的窗口能不能写出来', card: { preset: 'one', language: 'zh' },
    timezone: 'Asia/Shanghai', date: '2026-03-01', spanDays: 7, realerEmotions: false, userMood: 'normal',
    visibility: [{ at: '09:00', event: 'start' }, { at: '150:00', event: 'quit' }],
    userSays: [{ at: '120:30', text: '嗯' }], interactions: [], herProactive: [], herLife: [], specifics: [], forbidden: [], addressAllowed: ['你'],
  };
  const { scenario, errors } = readScenario(sevenDays);
  assert.deepEqual(errors, []);
  assert.ok(timelineTruth(scenario!).screen.includes(141 * 60), 'visible 09:00 to 150:00 is 141 h');
  assert.match(readScenario({ ...sevenDays, userSays: [{ at: '170:00', text: '嗯' }] }).errors.join(), /不在这个窗口/u);
});

test('timeToleranceMinutes of the wrong type is an error, a good one is kept', () => {
  for (const value of ['20', 0, -3, null, Number.NaN]) assert.match(readScenario({ ...raw(), timeToleranceMinutes: value }).errors.join(), /timeToleranceMinutes/u, String(value));
  assert.equal(readScenario({ ...raw(), timeToleranceMinutes: 25 }).scenario?.timeToleranceMinutes, 25);
});

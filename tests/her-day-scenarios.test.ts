// I-287 step 0: the 20 scenario days (scripts/her-day/scenarios) read cleanly, cover what the plan asked for, and the reader catches the
// ways a scenario can be wrong (an illegal move, an event while she is not on screen, overlapping logs, a series that does not join up).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { addDays, formatClock, parseClock } from '../scripts/her-day/lib/clock';
import { loadScenarios, SCENARIO_DIR } from '../scripts/her-day/lib/load';
import { checkSet, deriveBlocks, readScenario, tilesWindow, timelineTruth, visibilityStretches, type ScenarioScript } from '../scripts/her-day/lib/scenario';

const loaded = loadScenarios();
const byId = (id: string) => loaded.scenarios.find(s => s.id === id)!;
const raw = (id: string) => JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${id}.json`), 'utf8'));

test('the clock: hours may pass 23, dates are plain calendar arithmetic', () => {
  assert.equal(parseClock('09:05'), 545);
  assert.equal(parseClock('31:50'), 31 * 60 + 50);
  assert.equal(parseClock('9:5'), null);
  assert.equal(parseClock('12:61'), null);
  assert.equal(formatClock(31 * 60 + 50), '31:50');
  assert.equal(addDays('2026-03-31', 1), '2026-04-01');
  assert.equal(addDays('2026-02-30', 0), null);
});

test('the 22 scenario days all read cleanly', () => {
  assert.deepEqual(loaded.errors, []);
  assert.equal(loaded.scenarios.length, 22);
});

test('the set covers what the plan asked for', () => {
  const all = loaded.scenarios;
  const week = all.filter(s => s.series?.id === 'exam-week');
  assert.equal(week.length, 7, 'one run of 7 days in a row');
  assert.deepEqual(week.map(s => s.series!.day).sort(), [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(all.some(s => 'language' in s.card && s.card.language === 'en'), 'an English card');
  assert.ok(all.some(s => s.realerEmotions) && all.some(s => s.id.includes('realer-off') && !s.realerEmotions), 'realer emotions on and off');
  assert.ok(all.some(s => s.userMood === 'sad'), 'a very sad user');
  assert.ok(all.some(s => s.herProactive.some(p => !p.answered)), 'her own line unanswered');
  assert.ok(all.some(s => s.visibility.some(e => e.event === 'lock') && s.visibility.some(e => e.event === 'unlock')), 'a lock and unlock');
  for (const preset of ['gene', 'one', 'mumi']) assert.ok(all.some(s => 'preset' in s.card && s.card.preset === preset), `preset ${preset}`);
  const cards = new Set(all.map(s => JSON.stringify(s.card)));
  assert.ok(cards.size >= 4);
});

test('a night that crosses midnight, three days away, a whole day ignored are real in the data', () => {
  const night = byId('s07-closed-overnight');
  const blocks = deriveBlocks(night);
  assert.ok(blocks.some(b => b.kind === 'unseen' && b.reason === 'closed' && b.dayIndex === 0), 'the closed night starts on day 0');
  assert.ok(blocks.some(b => b.kind === 'unseen' && b.reason === 'closed' && b.dayIndex === 1), 'and goes on after midnight on day 1');
  assert.deepEqual(blocks.filter(b => b.kind === 'unseen').map(b => b.date), ['2026-03-10', '2026-03-10', '2026-03-11', '2026-03-11']);
  assert.ok(timelineTruth(night).away.includes(31 * 60 + 50 - (23 * 60 + 40)), 'the night is 490 minutes, joined over midnight');
  const away = byId('s06-three-days-closed');
  assert.ok(timelineTruth(away).away.some(m => m > 80 * 60), 'more than three days shut');
  const ignored = byId('s13-whole-day-ignored');
  assert.ok(timelineTruth(ignored).screen.includes(22 * 60 + 40 - (8 * 60 + 50)), 'on the screen 13 h 50 m');
  assert.ok(timelineTruth(ignored).ignored.some(m => m > 13 * 60), 'nobody touched her for over 13 hours');
  assert.equal(ignored.userSays.length, 1);
});

test('blocks tile every window with no gap and no overlap, and never cross a local midnight', () => {
  for (const s of loaded.scenarios) {
    const blocks = deriveBlocks(s);
    assert.ok(tilesWindow(blocks, s.spanDays), s.id);
    for (const b of blocks) assert.equal(b.date, addDays(s.date, b.dayIndex));
  }
  const lock = deriveBlocks(byId('s08-lock-one-hour'));
  assert.deepEqual(lock.filter(b => b.kind === 'unseen').map(b => [b.reason, b.to - b.from]), [['closed', 14 * 60], ['locked', 60], ['closed', 5 * 60 + 30]]);
});

const withEdit = (id: string, edit: (value: Record<string, any>) => void) => { const value = raw(id); edit(value); return readScenario(value); };

test('the reader catches an illegal move, an event while she is not visible, overlapping logs and a bad time', () => {
  assert.match(withEdit('s08-lock-one-hour', v => { v.visibility.splice(1, 0, { at: '14:30', event: 'unlock' }); }).errors.join(), /不能这样走/u);
  assert.match(withEdit('s01-tired-user', v => { v.userSays.push({ at: '13:00', text: '喂' }); }).errors.join(), /不在屏幕上/u);
  assert.match(withEdit('s01-tired-user', v => { v.herLife.push({ activity: 'daydream', from: '09:40', to: '10:00' }); }).errors.join(), /重叠/u);
  assert.match(withEdit('s01-tired-user', v => { v.herLife.push({ activity: 'dancing', from: '09:40', to: '10:00' }); }).errors.join(), /activity/u);
  assert.match(withEdit('s01-tired-user', v => { v.userSays[0].at = '99:99'; }).errors.join(), /不在这个窗口/u);
  assert.match(withEdit('s01-tired-user', v => { v.visibility = [{ at: '10:00', event: 'start' }, { at: '09:00', event: 'quit' }]; }).errors.join(), /没有晚于/u);
  assert.match(withEdit('s01-tired-user', v => { v.herLife[0].to = '09:20'; }).errors.join(), /结束要晚于开始/u);
  assert.match(withEdit('s01-tired-user', v => { v.herLife[0].to = '12:50'; }).errors.join(), /连续看得见/u);
  assert.match(withEdit('s01-tired-user', v => { v.date = '2026-02-30'; }).errors.join(), /日期/u);
  assert.match(withEdit('s01-tired-user', v => { v.timezone = 'Mars/Base'; }).errors.join(), /timezone/u);
  assert.match(withEdit('s01-tired-user', v => { v.card = { preset: 'nobody', language: 'zh' }; }).errors.join(), /card/u);
});

test('a series that skips a day, jumps a date or changes the card is refused', () => {
  const week = loaded.scenarios.filter(s => s.series?.id === 'exam-week');
  assert.deepEqual(checkSet(week), []);
  assert.match(checkSet(week.filter(s => s.series!.day !== 3)).join(), /缺第 3 天/u);
  const moved = week.map(s => s.series!.day === 5 ? { ...s, date: '2026-03-20' } : s);
  assert.match(checkSet(moved).join(), /日期接不上/u);
  const swapped = week.map(s => s.series!.day === 4 ? { ...s, card: { preset: 'one', language: 'zh' } as ScenarioScript['card'] } : s);
  assert.match(checkSet(swapped).join(), /换了卡/u);
  assert.match(checkSet([week[0], week[0]]).join(), /重复/u);
});

test('the scenarios hold no machine paths (no user home, no profile folder) and no dated owner stamp', () => {
  const text = loaded.scenarios.map(s => JSON.stringify(s)).join('\n');
  assert.doesNotMatch(text, /C:\\Users|AppData/u);
  assert.doesNotMatch(text, /用户\s*\d{1,2}[-/]\d{1,2}/u);
});

test('the set covers the moves and shapes that were once missing: computer sleep, a visible stretch across a local midnight, a line she started that the user answered, a window longer than a day', () => {
  const all = loaded.scenarios;
  const events = new Set(all.flatMap(s => s.visibility.map(v => v.event)));
  for (const event of ['start', 'quit', 'hide', 'show', 'lock', 'unlock', 'sleep', 'wake']) assert.ok(events.has(event as never), `no scenario uses the event ${event}`);
  assert.ok(all.some(s => deriveBlocks(s).some(b => b.reason === 'asleep')), 'a block that is the computer asleep');
  const crossesMidnight = (s: ScenarioScript) => visibilityStretches(s).some(t => t.state === 'visible' && Math.floor(t.from / 1440) !== Math.floor((t.to - 1) / 1440));
  assert.ok(all.some(crossesMidnight), 'a stretch where she is on the screen across a local midnight');
  const night = all.find(crossesMidnight)!;
  assert.ok(timelineTruth(night).screen.length >= 3, 'its screen time is one joined stretch and also one piece for each local day');
  assert.ok(all.some(s => s.herProactive.some(p => p.answered)), 'a line she started that the user answered');
  const s04 = byId('s04-leaves-without-goodbye');
  assert.equal(s04.spanDays, 2);
  assert.ok(s04.visibility.filter(v => v.event === 'start').length === 2 && s04.userSays.some(say => parseClock(say.at)! > 1440), 's04: the user opens her again the next morning, which is what its purpose looks at');
});

test('every word a good entry may carry (specifics) is in what the user said or did that day (not the scenario\'s own title or purpose), so the 具体 row cannot reward a made-up detail', () => {
  for (const s of loaded.scenarios) {
    const own = [...s.userSays.map(say => say.text), ...s.interactions.map(i => i.item ?? '')].join('\n').toLowerCase();
    for (const word of s.specifics) assert.ok(own.includes(word.toLowerCase()), `${s.id}: "${word}" is not in what that day says or does`);
  }
});

test('each purpose is a sentence written for its own day: no two alike, none a placeholder', () => {
  const purposes = loaded.scenarios.map(s => s.purpose);
  assert.equal(new Set(purposes).size, purposes.length, 'two days share a purpose');
  for (const s of loaded.scenarios) assert.ok(s.purpose.length >= 20 && !/^连着 7 天的一组的第 \d 天。$/u.test(s.purpose), s.id);
});

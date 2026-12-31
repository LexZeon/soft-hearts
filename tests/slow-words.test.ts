// Words repeated many times (a pasted chorus, a flood of the same line) are read at once by everything that listens for alarms, reminders, dates and
// her own markers. Each line below held the rule as it was for over five seconds, most of them for ever: one stretch of it had two readings, and every
// repeat doubled the time. tests/slow-patterns.test.ts looks at every pattern of the app; these are the ones that were found by it (2026-12-26).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAlarmCancel } from '../shared/behaviors/alarms/cancel-words';
import { isNod } from '../shared/behaviors/call-listen/nod';
import { withoutNaming } from '../shared/behaviors/moments/call-me';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { timedCancelRanges } from '../shared/behaviors/moments/said-when';
import { goPending } from '../shared/behaviors/speech-beats/go-to';
import { parseSpecialDates } from '../shared/memory/special-dates';
import { readSpoken } from '../shared/safety/spoken';
import { cutOff } from './helpers/cut-off';

const NOW = new Date(2026, 11, 26, 10, 7).getTime();
const reminder = (text: string) => parseReminderRequest(text, NOW);
const LINES: readonly (readonly [string, (text: string) => unknown, string])[] = [
  ['取消这个这个…', parseAlarmCancel, `闹钟，取消${'这个'.repeat(60)}`],
  ['取消…那个喝水的那个喝水的…', parseAlarmCancel, `闹钟，取消${'那个喝水的'.repeat(40)}`],
  ['不要这个这个…', parseAlarmCancel, `闹钟，不要${'这个那个'.repeat(30)}`],
  ['闹钟这个那个…', parseAlarmCancel, `闹钟${'这个那个'.repeat(30)}`],
  ['闹钟取消全都全都…', parseAlarmCancel, `闹钟取消${'全都'.repeat(45)}订单`],
  ['闹钟取消好不好吗…', parseAlarmCancel, `闹钟取消${'好不好吗'.repeat(40)}订单`],
  ['把闹钟叫那个叫那个…', parseAlarmCancel, `把闹钟${'里叫那个'.repeat(40)}`],
  ['闹钟，这个这个…取消□', parseAlarmCancel, `闹钟，${'这个'.repeat(50)}取消掉□`],
  ['别全都全都…取消闹钟', parseAlarmCancel, `别${'全都'.repeat(45)}啊取消闹钟`],
  ['那就那就…', timedCancelRanges, `${'那就'.repeat(45)}□`],
  ['麻烦你麻烦你…取消', timedCancelRanges, `${'麻烦你'.repeat(40)}取消`],
  ['麻烦你麻烦你…提醒我', reminder, `${'麻烦你'.repeat(40)}□提醒我`],
  ['要不要八点八点…提醒我', reminder, `要不要${'8点15'.repeat(30)}□提醒我`],
  ['叫我的那个八点十分钟…', withoutNaming, `叫我起床的那个${'8点10分钟'.repeat(30)}`],
  ['a long row of digits before the birthday', text => parseSpecialDates([text]), `我${'0'.repeat(60)}x生日是5月2日`],
  ['第一次第一次…生日', text => parseSpecialDates([text]), `x${'一二三四'.repeat(15)}x生日是5月2日`],
  ['her own marker with many numbers', text => goPending(text, false, true), `go ${'12 '.repeat(40)}x`],
  ['the same in the backup bracket', text => goPending(text, true, true), `point ${'12 '.repeat(40)}x`],
  ['うんうん…', isNod, `${'うん'.repeat(39)}x`],
  ['嗯嗯嗯…好吧, then the next line', text => readSpoken([text], '死'), `${'嗯'.repeat(45)}好吧`],
  ['うーんうーん…, only a hesitation', text => readSpoken([text], '死'), `${'うーん'.repeat(30)}x`],
  ['我想｜死在这世界在这世界…', text => readSpoken(['我想'], text), `死${'在这世界'.repeat(30)}x`],
  ['死に｜たいなーなー…', text => readSpoken(['私は死に'], text), `たい${'なー'.repeat(40)}x`],
];

for (const [name, read, text] of LINES) test(`repeated words are read at once: ${name}`, () => {
  cutOff(5_000, `${text.length} characters`, () => read(text));
});

test('the words these rules are for are read as before', () => {
  for (const text of ['取消这个闹钟', '把闹钟里叫我起床那个取消', '取消那个喝水的闹钟', '取消什么的闹钟', '闹钟取消好不好', '闹钟取消好不好吗', '她的闹钟，全都取消', '把闹钟叫我喝水那个叫我吃药那个取消']) assert.ok(parseAlarmCancel(text), text);
  assert.deepEqual(parseAlarmCancel('闹钟全都取消'), { which: 'all' });
  for (const text of ['别全都取消闹钟', '取消订单的闹钟声音', '闹钟取消订单']) assert.equal(parseAlarmCancel(text), null, text);
  assert.equal(timedCancelRanges('那就麻烦你取消八点那个').length, 1);
  const asked = reminder('麻烦你要不要明天8点15提醒我开会');
  assert.equal(asked?.kind === 'set' && asked.what, '开会');
  assert.equal(goPending('go 30', false, false), true);
  assert.equal(goPending('go 1.2m 30%', false, false), true);
  assert.equal(goPending('go 1.234', false, false), false);
});

// "叫我哥哥" is what to call the user, not a reminder; "八点叫我" still is one. One judge for typed words, spoken words and the cancel reader.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { VISITOR_CANCEL_LINE } from '../shared/senses';
import { parseAlarmCancel } from '../shared/behaviors/alarms/prompt';
import { cancelHint } from '../electron/initiative/moments/cancel-target';
import type { StoredReminder } from '../electron/initiative/moments/reminder-store';
import { momentPromptLine } from '../shared/behaviors/moments/prompt';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';
import { ReminderChat, callNotTakenLine, VISITOR_NO_NOTE_LINE } from '../electron/initiative/moments/reminder-chat';
import { CALL_ME_EXAM, CALL_ME_MORE, CALL_ME_THIRD, type Reading } from './fixtures/call-me-exam';

const NOW = new Date(2026, 11, 25, 15, 0).getTime();
const reading = (say: string): Reading => {
  const r = parseReminderRequest(say, NOW);
  return !r ? 'none' : r.kind === 'unclear' ? 'ask' : r.kind === 'set' ? 'set' : r.also ? 'cancel+set' : 'cancel';
};
const all = [CALL_ME_EXAM, CALL_ME_MORE, CALL_ME_THIRD].flatMap(lot => Object.entries(lot).flatMap(([want, list]) => list!.map(say => [say, want] as const)));

test('everyday sentences with 叫我 / 喊我 / call me are read as labelled', () => {
  assert.ok(all.length >= 200);
  assert.deepEqual(all.flatMap(([say, want]) => reading(say) === want ? [] : [`${say}: ${reading(say)}, not ${want}`]), []);
});

test('a name never becomes what to be reminded of', () => {
  const r = parseReminderRequest('叫我哥哥，十分钟后叫我', NOW);
  assert.equal(r?.kind === 'set' && r.what, '');
});

test('spoken words are read the same way', () => {
  for (const say of ['叫我哥哥', '别叫我宝贝了', '记得叫我哥哥', '朋友都叫我阿明', 'call me Alex']) assert.equal(callNotTakenLine(say, NOW), '', say);
  for (const say of ['八点叫我', '叫我起床', '叫我吃饭']) assert.equal(callNotTakenLine(say, NOW), VISITOR_NO_NOTE_LINE, say);
  assert.equal(callNotTakenLine('不用叫我起床了', NOW), VISITOR_CANCEL_LINE);
});

test('a name beside her alarm does not turn taking it away into a reminder about it', () => {
  assert.deepEqual(parseAlarmCancel('叫我宝贝取消闹钟'), { which: 'any' });
  assert.equal(parseAlarmCancel('记得叫我取消闹钟'), null);
});

test('the lines she is given say 用户, and a guessed cancel is told as facts only', () => {
  const item = (id: string, what: string, createdAt: number) => ({ id, what, createdAt, dueAt: NOW + 60_000, guessed: false }) as unknown as StoredReminder;
  const waiting = [item('a', '喝水', 1), item('b', '关窗', 2), item('c', '交报告', 3)];
  const line = cancelHint({ kind: 'cancel', item: waiting[2]!, why: 'newest', others: waiting.slice(0, 2) }, text => text);
  assert.equal(line, '（应用提示：用户说不用提醒了，应用已经取消了最近记下的「交报告」那条提醒。用户没说是哪一条。另外还有 2 条记着。还在等着的提醒：「喝水」「关窗」，应用没有动它们。）');
  const due = momentPromptLine({ kind: 'reminder', facts: { what: '喝水' } });
  assert.match(due, /提醒用户：「喝水」/u);
  const chat = new ReminderChat({ reminders: () => ({ add: () => null, theUsers: () => [] }) as never, characterId: () => 'x', now: () => NOW, knobs: MOMENT_KNOBS } as never);
  for (const say of ['提醒我喝水', '十分钟后提醒我喝水']) assert.doesNotMatch(chat.turn(say, false, null) + due, /TA/u, say);
});

test('a name said in the same breath as a cancel names no reminder', () => {
  const waiting = [{ id: 'a', what: '喝水', createdAt: 1, dueAt: NOW + 60_000, guessed: false }], gone: string[] = [];
  const store = { ready: true, waiting: () => waiting, theUsers: () => waiting, cancel: (_: string, id: string) => { gone.push(id); return waiting[0]!; } };
  const chat = new ReminderChat({ reminders: () => store as never, characterId: () => 'x', now: () => NOW, knobs: MOMENT_KNOBS, beingSaid: () => null, lastSaid: () => null, cancelled: () => {}, noted: () => {}, saidAnswered: () => {} });
  chat.turn('取消提醒，叫我哥哥', false, null);
  assert.deepEqual(gone, ['a']);
});

// A second reader's sentences (2026-12-25): what the first round lost or still got wrong.
const said = (say: string) => {
  const r = parseReminderRequest(say, NOW);
  const set = r?.kind === 'set' ? r : r?.kind === 'cancel' ? r.also : undefined;
  const at = set ? new Date(set.dueAt) : null;
  return [reading(say), at ? `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : '', set?.what ?? ''].join(' ').trim();
};

test('with a due time, a thing no verb list holds is still noted', () => {
  for (const what of ['磨咖啡', '晨跑', '吹头发', '泡茶', '量体温', '午睡', '进会议室', '跟他打招呼', '问问妈妈', '小睡', '小心点', '哥们儿一起打球', '姐妹聚会']) {
    assert.equal(said(`八点叫我${what}`), `set 08:00 ${what}`.replace('08:00', '20:00'), what);
  }
  for (const say of ['明天叫我早点', '睡前叫我', '忙完叫我', '考试前叫我', '周五叫我', '起床叫我', '你有空叫我一下']) assert.match(reading(say), /^(?:set|ask)$/u, say);
});

test('with a due time, a name is still a name', () => {
  for (const say of ['八点叫我老公', '明天叫我姐姐好不好', '明天叫我大小姐', '一会儿叫我主人', '待会叫我宝宝', '明天叫我班长', '明天叫我李总',
    '明天起叫我队长', '明天以后叫我阿明', '等下叫我女神', '明天叫我怎么办', '温柔一点叫我', '大声一点叫我名字', '快一点叫我哥哥', '明天别叫我姐了']) {
    assert.equal(reading(say), 'none', say);
  }
});

test('a second thing said without a comma keeps its time and its words', () => {
  assert.equal(said('叫我哥哥八点提醒我喝水'), 'set 20:00 喝水');
  assert.equal(said('叫我哥哥然后八点提醒我喝水'), 'set 20:00 喝水');
  assert.equal(said('叫我哥哥八点提醒我起床'), 'set 08:00 起床'); // 2026-12-26: waking, no am/pm said, is the next morning
  assert.equal(said('别叫我宝贝了八点提醒我吃药'), 'set 20:00 吃药');
  assert.equal(said('叫我宝贝 十分钟后提醒我关火'), 'set 15:10 关火');
  assert.equal(said('你以后叫我阿明 顺便明天八点叫我'), 'set 08:00');
  assert.equal(said('叫我哥哥吧十分钟后叫我一下'), 'set 15:10');
});

test('a cancel is still a cancel', () => {
  for (const say of ['别叫我了让我睡', '别叫我哥哥了，提醒也取消吧', '不用叫我吃药了叫我哥哥', '不要八点叫我', '八点提醒取消叫我宝贝']) assert.equal(reading(say), 'cancel', say);
  assert.equal(said('不用八点叫我了，九点叫我'), 'cancel+set 21:00');
  assert.notEqual(reading('要不要八点叫我了'), 'cancel');
});

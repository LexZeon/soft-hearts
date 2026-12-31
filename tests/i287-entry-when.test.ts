// I-287 (tried as the user, 2026-12-21): what she wrote about a night was shown at the hour it was written ("12:04 后半夜盯着快递柜"), on the page, in the
// chat's lines and in the evening wrap-up, even under yesterday's date. An entry that hangs on a stretch is shown with that stretch's hours; one that
// hangs on none (what she said in a chat about just now) keeps the time it was written. The stored time is unchanged (it says when the switch was on).
// docs/claude/2026-12-21-i287-tried-as-user.md.
import assert from 'node:assert/strict';
import test from 'node:test';
import { herDayChatLines } from '../shared/memory/her-day/chat-lines';
import { eveningPrompt, joinPrompt } from '../shared/memory/her-day/prompts';
import type { HerDayBlock, HerDayEntry, HerDayRecord } from '../shared/memory/her-day/types';
import { entryWhen } from '../shared/memory/her-day/words';
import { at, calendar, emptyRecord, world } from './her-day-support';

const NIGHT: HerDayBlock = { kind: 'unseen', id: 'u0000', from: at('2026-12-10', '00:00'), to: at('2026-12-10', '08:30'), reason: 'closed' };
const LATE: HerDayBlock = { kind: 'unseen', id: 'u1245', from: at('2026-12-09', '12:45'), to: at('2026-12-10', '00:00'), reason: 'closed' };
const entry = (id: string, block: string, text: string, extra: Partial<HerDayEntry> = {}): HerDayEntry =>
  ({ id, block, at: at('2026-12-10', '12:04'), text, source: 'return', keep: false, tell: 'for-you', uses: [], ...extra });

test('an entry on a stretch is shown with the hours of the stretch, one on none with the time it was written', () => {
  assert.equal(entryWhen(entry('e1', 'u0000', 'x'), [NIGHT], calendar), '00:00-08:30');
  assert.equal(entryWhen(entry('e2', 'u1245', 'x'), [LATE], calendar), '12:45-24:00', 'a stretch up to midnight ends at 24:00');
  assert.equal(entryWhen(entry('e3', '', 'x', { source: 'chat' }), [NIGHT], calendar), '12:04');
  assert.equal(entryWhen(entry('e4', 'gone', 'x'), [NIGHT], calendar), '12:04', 'the stretch is not on the day any more');
});

test('the chat lines and the evening wrap-up give her the hours of the stretch, not the hour she wrote it', () => {
  const today: HerDayRecord = { ...emptyRecord('2026-12-10', [NIGHT]), entries: [entry('e1', 'u0000', '后半夜盯着快递柜。')] };
  const yesterday: HerDayRecord = { ...emptyRecord('2026-12-09', [LATE]), entries: [entry('e1', 'u1245', '下午在洗衣机门口守着。')] };
  const chat = herDayChatLines({ language: 'zh-CN', calendar, now: at('2026-12-10', '13:00'), today, yesterday, older: [today, yesterday], firstTurnToday: true, userText: '', world: world() });
  assert.ok(chat.includes('00:00-08:30 在自己的世界里：后半夜盯着快递柜。'), chat);
  assert.ok(chat.includes('12:45-24:00 在自己的世界里：下午在洗衣机门口守着。'), chat);
  assert.ok(!chat.includes('12:04'), chat);
  const evening = joinPrompt(eveningPrompt({ language: 'zh-CN', record: today, calendar, world: world() }));
  assert.ok(evening.includes('e1 00:00-08:30 在自己的世界里：后半夜盯着快递柜。'), evening);
});

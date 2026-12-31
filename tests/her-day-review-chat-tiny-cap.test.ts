// Counterexample 5 (I-287 1a review): knobs.chat.totalChars is a hard cap ("超了从后面砍"),
// but with a cap under 2 the final clip still returns "她…" (two characters), and a single
// over-long line is cut in the middle. Rule 7 and the knob's own promise.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { herDayChatLines } from '../shared/memory/her-day/chat-lines';
import type { HerDayRecord } from '../shared/memory/her-day/types';
import { at, calendar, world } from './her-day-review-support';

const today: HerDayRecord = {
  date: '2026-12-10', blocks: [], next: [],
  entries: [{ id: 'e1', block: '', at: at('2026-12-10', '12:00'), text: '哼了首歌。', source: 'chat', keep: false, tell: 'private', uses: [] }],
};
const linesWith = (totalChars: number) => herDayChatLines(
  { language: 'zh-CN', calendar, now: at('2026-12-10', '20:00'), today, yesterday: null, older: [], firstTurnToday: false, userText: '', world: world() },
  { ...HER_DAY_KNOBS, chat: { ...HER_DAY_KNOBS.chat, totalChars } },
);

test('a chat-lines cap of 0 characters gives nothing', () => {
  assert.equal(linesWith(0), '');
});

test('a chat-lines cap of 1 character is never exceeded', () => {
  assert.ok(Array.from(linesWith(1)).length <= 1);
});

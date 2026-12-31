// Counterexample 4 (I-287 1a review): knobs.chat.recentToday = 0 asks for no line from today, but
// entries.slice(-0) is entries.slice(0), so every entry of the day lands in the chat prompt.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { herDayChatLines } from '../shared/memory/her-day/chat-lines';
import type { HerDayEntry, HerDayRecord } from '../shared/memory/her-day/types';
import { at, calendar, world } from './her-day-review-support';

const entry = (i: number): HerDayEntry => ({ id: `e${i}`, block: '', at: at('2026-12-10', `1${i}:00`), text: `第${i}件事。`, source: 'chat', keep: false, tell: 'private', uses: [] });

test('recentToday 0 brings none of today\'s entries, not all of them', () => {
  const today: HerDayRecord = { date: '2026-12-10', blocks: [], entries: [entry(1), entry(2), entry(3), entry(4), entry(5)], next: [] };
  const out = herDayChatLines({ language: 'zh-CN', calendar, now: at('2026-12-10', '20:00'), today, yesterday: null, older: [], firstTurnToday: false, userText: '', world: world() },
    { ...HER_DAY_KNOBS, chat: { ...HER_DAY_KNOBS.chat, recentToday: 0 } });
  assert.equal(out, '');
});

test('what she let go of today is not among today\'s lines either', () => {
  const today: HerDayRecord = { date: '2026-12-10', blocks: [], entries: [entry(1), { ...entry(2), text: '放下了的那件事。', tell: 'let-go' }, entry(3)], next: [] };
  const out = herDayChatLines({ language: 'zh-CN', calendar, now: at('2026-12-10', '20:00'), today, yesterday: null, older: [], firstTurnToday: false, userText: '', world: world() });
  assert.match(out, /第1件事。/);
  assert.match(out, /第3件事。/);
  assert.doesNotMatch(out, /放下了的那件事/);
});

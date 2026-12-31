// Counterexample 6 (I-287 1a review): an absence that ends exactly at local midnight is named with
// the NEXT day's date and "24:00" (returnPrompt's `when`), so the prompt says it ended 24 hours later
// than it did. The span lists (which keep the start and end on one line) are right.
import assert from 'node:assert/strict';
import test from 'node:test';
import { joinPrompt, returnPrompt } from '../shared/memory/her-day/prompts';
import { planReturn } from '../shared/memory/her-day/timeline';
import type { UnseenSpan } from '../shared/memory/her-day/types';
import { at, calendar, world } from './her-day-review-support';

const gap: UnseenSpan = { from: at('2026-12-09', '22:00'), to: at('2026-12-10', '00:00'), reason: 'sleep' };
const prompt = (language: 'zh-CN' | 'en') => joinPrompt(returnPrompt({ language, gap, plan: planReturn(gap, calendar), calendar, next: [], world: world() }));

test('an absence ending at midnight is dated the day it ended (zh)', () => {
  assert.match(prompt('zh-CN'), /12 月 9 日 24:00/);
  assert.doesNotMatch(prompt('zh-CN'), /12 月 10 日 24:00/);
});

test('an absence ending at midnight is dated the day it ended (en)', () => {
  assert.match(prompt('en'), /Dec 9 24:00/);
  assert.doesNotMatch(prompt('en'), /Dec 10 24:00/);
});

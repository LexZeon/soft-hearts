// Counterexample 2 (I-287 1a review): format characters (zero-width space, ZWJ, BOM ...) are neither
// whitespace nor punctuation, so squashText keeps them and a banned phrase / duplicate / address word
// split by one gets through the local filter. Rule 5.
import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptEntries, textProblem, type EntryFilterContext } from '../shared/memory/her-day/filter';
import { squashText } from '../shared/memory/memory-notes/recall';
import type { HerDayBlock } from '../shared/memory/her-day/types';
import { at, emptyRecord, world } from './her-day-review-support';

const ctx = (over: Partial<EntryFilterContext> = {}): EntryFilterContext => ({
  language: 'zh-CN', bannedPhrases: ['喵呜'], addressTerms: ['你'], looksLikeNote: () => false, at: at('2026-12-10', '15:00'), ...over,
});
const SEEN: HerDayBlock = { kind: 'seen', id: 's1405', from: at('2026-12-10', '14:05'), to: at('2026-12-10', '14:50'), activity: 'humming' };

test('the matching form drops format characters (the shared one, so notes and keywords match the same way)', () => {
  assert.equal(squashText('喵​呜'), '喵呜');
  assert.equal(squashText('a‍b﻿c­d'), 'abcd');
});

test('a banned expression split by a zero-width space is still the banned expression', () => {
  assert.equal(textProblem('喵\u200B呜，今天晒了太阳。', ctx(), world()), 'banned-phrase');
});

test('an address word the card does not use, split by a zero-width space, is still caught', () => {
  assert.equal(textProblem('主\u200B人给了我一朵花。', ctx(), world()), 'bad-address');
});

test('the same text with a zero-width space in it is still a duplicate', () => {
  const first = acceptEntries({ records: [emptyRecord('2026-12-10', [SEEN])], world: world(), drafts: [{ text: '哼了首歌。', block: 's1405' }], source: 'inner-loop', context: ctx(), defaultDate: '2026-12-10' });
  const again = acceptEntries({ records: first.records, world: first.world, drafts: [{ text: '哼了\u200B首歌。', block: 's1405' }], source: 'inner-loop', context: ctx(), defaultDate: '2026-12-10' });
  assert.deepEqual(again.dropped.map(d => d.reason), ['duplicate']);
});

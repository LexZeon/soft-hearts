// Counterexample 8 (I-287 1a review): the address-word exception is "an item on the page has this
// word in its name", but it also accepts the reverse (the address word contains a shorter page name),
// so a one-character pet name like 宝 lets 宝贝 / 宝宝 through. Rule 5's bad-address.
import assert from 'node:assert/strict';
import test from 'node:test';
import { textProblem, type EntryFilterContext } from '../shared/memory/her-day/filter';
import type { HerWorldPage } from '../shared/memory/her-day/types';
import { at, world } from './her-day-review-support';

const ctx = (): EntryFilterContext => ({ language: 'zh-CN', bannedPhrases: [], addressTerms: ['你'], looksLikeNote: () => false, at: at('2026-12-10', '15:00') });
const withItem = (name: string): HerWorldPage => {
  const page = world();
  page.items.push({ id: 'w20', kind: 'being', name, note: '', added: '2026-12-01', by: 'card' });
  return page;
};

test('a one-character page name that is only part of an address word does not allow it', () => {
  assert.equal(textProblem('宝贝今天真乖。', ctx(), withItem('宝')), 'bad-address');
});

test('the intended exception still holds: an animal actually called 宝宝 may be mentioned', () => {
  assert.equal(textProblem('宝宝今天追着蝴蝶跑。', ctx(), withItem('宝宝')), null);
});

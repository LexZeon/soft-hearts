// Every kind of entry the recycle bin can list reads in English on the English interface (docs/claude/2026-12-25-night-bin.md). Made-up data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { RECYCLE_ENTRY_KINDS } from '../shared/foundation/recycle-bin';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { recycleEntryLine } from '../src/foundation/recently-deleted';

test('no kind of entry is named in Chinese on the English page', () => {
  setUiLanguage('en');
  try {
    const now = Date.UTC(2026, 11, 25, 12);
    const left = RECYCLE_ENTRY_KINDS.flatMap(part => [undefined, now].flatMap(itemAt => [0, 2].flatMap(count => [true, false].map(memories =>
      recycleEntryLine({ id: 'x', characterId: 'c', characterName: 'Gene', part, count, memories, label: '', deletedAt: now, expiresAt: now + 1e8, itemAt }, true, now)))))
      .filter(line => /[㐀-鿿（）「」，。]/u.test(line));
    assert.deepEqual([...new Set(left)], []);
  } finally { setUiLanguage('zh-CN'); }
});

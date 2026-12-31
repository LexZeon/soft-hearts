// A stored file is never judged by a rule made stricter after it was written (docs/claude/2026-12-25-readings-leftovers.md): two
// backslashes and a word were kept by every version before 2026-12-25, so a diary, profile or look-back holding them still opens.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { diaryText, validateDiaryFields } from '../electron/memory/diary/diary-data';
import { validateReviewData } from '../electron/memory/period-review/data';
import { UserProfileStore, profileTextFingerprint, userProfileScopeId } from '../electron/memory/user-profile';

const KEPT = '正则里的 \\\\begin 和公司的 \\\\nas 盘';

test('what an earlier version saved still reads; a new one is refused', () => {
  assert.equal(diaryText(KEPT, 500), null, 'the premise: refused when new');
  assert.doesNotThrow(() => validateDiaryFields({ diary: [{ date: '2026-12-01', text: KEPT, meme: KEPT, writtenAt: 1 }] }));
  assert.doesNotThrow(() => validateReviewData({ items: [{ kind: 'week', key: '2026-12-21', text: KEPT, carry: KEPT, words: ['\\\\nas'], writtenAt: 1 }], blocked: [], tries: [], opening: null }));
});

test('a profile file holding one still opens, entry and diary', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'stored-literal-'));
  const scope = { characterId: 'gene', providerScope: 'claude:haiku' }, id = userProfileScopeId(scope);
  try {
    const mark = profileTextFingerprint(KEPT);
    const entry = { id: 'e1', kind: 'fact', text: KEPT, manual: false, source: { requestId: 'r1', messageId: 'm1', quote: KEPT }, createdAt: 1, updatedAt: 1, key: mark, fingerprint: mark };
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, `profile-${id}.json`), JSON.stringify({ version: 1, scopeId: id, revision: 1, entries: [entry], blocked: [], diary: [{ date: '2026-12-01', text: KEPT, writtenAt: 1 }] }));
    const store = new UserProfileStore(directory);
    const view = await store.activate(scope).catch((error: Error) => assert.fail(error.message));
    assert.equal(view?.entries[0]?.text, KEPT);
    store.dispose?.();
  } finally { await rm(directory, { recursive: true, force: true }); }
});

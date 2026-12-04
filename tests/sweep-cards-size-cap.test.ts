// 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, item 9): the character card library (characters.json) is read only up to a
// size cap, and a larger file stops the start ("角色卡文件无法读取"): every card unreadable. A save must keep the same rule: a change that
// would write past the cap is refused with a reason; the last file stays and every card still reads. Real CharacterCardStore in a temporary
// folder; the cap is the store's own option, made small so nothing near 8 MB is written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CharacterCardStore, CHARACTER_CARDS_FILE_MAX_BYTES } from '../electron/cards/character-cards';
import { atomicWriteFile } from '../electron/foundation/atomic-file';

const CAP = 40_000;
const draft = (i: number) => ({ name: `角色 ${i}`, description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: `她是第 ${i} 个角色，说话温柔。`.repeat(200) });

test('a card that would make the library larger than its read accepts is refused; every card still reads after a restart', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-cards-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'characters.json');
  const store = new CharacterCardStore(dir, 'synthetic', atomicWriteFile, undefined, Date.now, CAP);
  await store.load();
  let saved = 1, refused: unknown = null, before = '';
  for (let i = 0; i < 40 && !refused; i++) {
    before = await readFile(file, 'utf8');
    try { await store.save(draft(i)); saved++; } catch (error) { refused = error; }
  }
  assert.ok(refused, 'one card more is refused');
  assert.match(String((refused as Error).message), /存不下/, 'with a reason the user can read');
  assert.equal(await readFile(file, 'utf8'), before, 'the library on disk is the last one that fits');
  assert.equal(store.publicState().cards.length, saved, 'and the store did not take the refused card either');
  const again = new CharacterCardStore(dir, 'synthetic', atomicWriteFile, undefined, Date.now, CAP);
  assert.equal((await again.load()).cards.length, saved, 'after a restart every card reads');
});

test('the default cap is still 8 MB (success path unchanged)', () => {
  assert.equal(CHARACTER_CARDS_FILE_MAX_BYTES, 8_000_000);
});

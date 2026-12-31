// Audit c637, 4: an English character's diary and note are written by an English speaker (docs/claude/2026-12-24-audit-c637-638-recall.md).
// The wiring told only two of the four writers which language she speaks, and an English entry of the length asked for did not fit the cap.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DIARY_LIMITS, diaryCaps } from '../electron/memory/diary/diary-data';
import { buildDiaryPrompt, parseDiaryResult } from '../electron/memory/diary/diary-prompt';
import { UserProfileStore } from '../electron/memory/user-profile';
import { writerCharacter } from '../electron/memory/writer-character';
import { validateCharacterDraft } from '../shared/cards/character-cards';
import { wiringOption } from './helpers/wiring-source';

const scope = { characterId: 'made-up-en', providerScope: 'claude:default' };
const card = (language: string) => ({ ...validateCharacterDraft({ name: 'Xiaoman', description: 'A companion on the desktop.', personality: 'Gentle.', scenario: 'Just met.', greeting: 'Hi there.', examples: 'User: tired\nXiaoman: Rest a bit.', language }), id: scope.characterId }) as never;

test('all four writers of her pages are told who she is by the one function, so none can forget her language', () => {
  for (const writer of ['diaryWriter', 'reviewWriter', 'herNote', 'movingMemory'])
    assert.equal(wiringOption(writer, 'character').replace(/\s+/g, ' '), 'scope => writerCharacter(needs, scope)', writer);
  const needs = (language: string) => ({ characterCards: { getActive: () => card(language) }, personalizeLanguage: null });
  assert.equal(writerCharacter(needs('en'), scope)?.english, true);
  assert.equal(writerCharacter(needs('zh-CN'), scope)?.english, false);
  assert.ok(writerCharacter(needs('en'), scope)!.persona.length > 0);
  assert.equal(writerCharacter(needs('en'), { characterId: 'another' }), null, 'the active card is another one');
});

// 80 words of made-up diary: what the prompt asks for at most.
const ENTRY = 'You came back late tonight and told me the bakery on the corner finally had the lemon buns again. I said I was not jealous, and I was, a little. '
  + 'You are worried about the exam on Friday, you kept tapping the desk while we talked, so I made you list the chapters out loud. You laughed at the third one. '
  + 'I keep thinking about how you said good night twice..';

test('an English entry of the length asked for is kept, reads back, and stays within what an older version accepts', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'c637-diary-en-'));
  const store = new UserProfileStore(directory, { now: () => new Date(2026, 10, 10, 9).getTime() });
  t.after(async () => { store.dispose(); await rm(directory, { recursive: true, force: true }); });
  assert.ok(ENTRY.split(/\s+/).length <= 82 && ENTRY.length > DIARY_LIMITS.writtenChars, 'fixture: about 80 words are longer than a Chinese entry may be');
  const meme = 'The twice-said good night, and the crumb you still owe me.';
  const answer = JSON.stringify({ entry: ENTRY, meme });
  assert.equal(parseDiaryResult(answer), null, 'a Chinese entry keeps its cap');
  const read = parseDiaryResult(answer, true)!;
  assert.ok(read, 'an English entry of that length is read');
  assert.deepEqual([read.entry, read.meme], [ENTRY, meme]);

  await store.activate(scope); store.setEnabled(true);
  assert.equal(await store.saveDiary(store.diaryTicket()!, '2026-11-09', read.entry, read.meme!, true), true);
  assert.equal(store.view().diary[0]?.text, ENTRY);
  const files = (await readdir(directory)).filter(name => name.endsWith('.json'));
  const stored = JSON.stringify(await Promise.all(files.map(name => readFile(path.join(directory, name), 'utf8'))));
  assert.ok(stored.includes('lemon buns'), 'written to disk');
  const again = new UserProfileStore(directory, { now: () => new Date(2026, 10, 10, 9).getTime() });
  try { await again.activate(scope); assert.equal(again.view().diary[0]?.text, ENTRY, 'and read back at the next start'); } finally { again.dispose(); }

  // The version before refuses a whole profile file with an entry over 500 or a small thing over 100 characters: the English caps never pass them.
  assert.ok(diaryCaps(true).entry <= 500 && diaryCaps(true).meme <= 100);
  assert.deepEqual(diaryCaps(false), { entry: 300, meme: 40 });
  assert.equal(parseDiaryResult(JSON.stringify({ entry: 'word '.repeat(120).trim() }), true), null, 'far too long is still refused');
});

test('the prompt asks an English character for words, a Chinese one for characters', () => {
  const input = { persona: 'P', language: '', date: '2026-11-09', relative: '昨天', material: '20:00 user: hi' };
  const english = buildDiaryPrompt({ ...input, english: true }), chinese = buildDiaryPrompt({ ...input, english: false });
  assert.match(english, /最多80个英文单词/u); assert.match(english, /不超过15个英文单词/u); assert.doesNotMatch(english, /最多150字|不超过40个字/u);
  assert.match(chinese, /最多150字/u); assert.match(chinese, /不超过40个字/u);
  assert.equal(buildDiaryPrompt(input), chinese, 'and nothing said is Chinese, as it was');
});

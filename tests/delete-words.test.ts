// What the questions before a deletion say is what happens (docs/claude/2026-12-26-read2-deleted.md), in Chinese and in English.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA_MAP } from '../electron/foundation/data-map';
import { characterDeleteDetail } from '../electron/safety/agent-channel/tools/characters';
import { memoryTools } from '../electron/safety/agent-channel/tools/memory';
import { profilePartWords } from '../electron/safety/agent-channel/tools/profile-part-words';
import { MEMORIES_AFTER_EXPIRY } from '../shared/cards/card-delete-words';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { registerUiMessages, setUiLanguage, uiCopy } from '../shared/foundation/ui-language';
import { deleteCardQuestion } from '../src/cards/character-page-text';
import { uiText } from '../src/foundation/ui-language';
import '../src/memory/PeopleThingsPanel';

registerUiMessages({ en: ENGLISH_UI_COPY });
const inEnglish = <T>(read: () => T): T => { setUiLanguage('en'); try { return read(); } finally { setUiLanguage('zh-CN'); } };
const HAN = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/u;

test('the dialog of the user\'s own Claude names everything that goes with the profile and the diary: every such row of the data map', () => {
  const riding = DATA_MAP.filter(row => row.agentDelete === 'rides-profile');
  assert.deepEqual(riding.map(row => row.label).sort(), ['她记得的计划', '她的回顾', '她的笔记', '最打动她的一件事', '她的一天'].sort());
  for (const row of riding) assert.ok(profilePartWords().includes(row.label), row.id);
  assert.match(profilePartWords(), /^画像和日记（连同[^{}]+）$/u);
  const tool = memoryTools({ bridge: { memories: { days: () => 7 } }, characters: () => [] } as never).find(item => item.name === 'delete_memories')!;
  const target = { characterId: 'a', name: '小雨', parts: ['chat', 'profile'], active: true };
  const asked = (tool.confirmation as (value: unknown) => { detail: string })(target).detail, noticed = (tool.noticeDetail as (value: unknown) => string)(target);
  for (const text of [asked, noticed]) { assert.ok(text.includes(profilePartWords()), text); assert.ok(text.includes('聊天记忆'), text); }
  const chatOnly = (tool.confirmation as (value: unknown) => { detail: string })({ ...target, parts: ['chat'] }).detail;
  assert.equal(chatOnly.includes('她的回顾'), false);
  const english = inEnglish(() => profilePartWords(uiCopy));
  assert.equal(english, 'the profile and diary (together with plans she remembers, her look-backs, her note, the thing that moved her most, her day)');
  const box = inEnglish(() => (tool.confirmation as (value: unknown) => { detail: string })({ ...target, name: 'Rain' }).detail);
  assert.ok(box.includes(english), box);
  assert.doesNotMatch(box, HAN);
});

test('deleting only the card: her memories stay, and what becomes of them once the card is really gone is said', () => {
  const page = deleteCardQuestion('小雨', 7);
  assert.ok(page.startsWith('删除「小雨」？会先放进回收站，留 7 天') && page.includes('她的聊天记忆、日记和画像都会留着。') && page.endsWith(MEMORIES_AFTER_EXPIRY));
  const only = characterDeleteDetail({ characterId: 'a', name: '小雨', forgetMemories: false } as never, 7);
  assert.ok(only.includes(MEMORIES_AFTER_EXPIRY));
  assert.equal(characterDeleteDetail({ characterId: 'a', name: '小雨', forgetMemories: true } as never, 7).includes(MEMORIES_AFTER_EXPIRY), false, 'nothing stays then');
  const box = inEnglish(() => characterDeleteDetail({ characterId: 'a', name: 'Rain', forgetMemories: false } as never, 7));
  assert.doesNotMatch(box, HAN);
  assert.match(box, /all stay\. Once the card is really deleted/u);
  const english = inEnglish(() => deleteCardQuestion('Rain', 7));
  assert.doesNotMatch(english, HAN);
  assert.ok(english.endsWith('importing her card again does not bring it back to her.') && / Once the card is really deleted/u.test(english), english);
});

test('人和事: what 「删掉」 reaches, in English too (the Chinese on the page: tests/people-things.test.ts)', () => {
  const english = inEnglish(() => uiText('只从这一页和按叫法想起里去掉；聊天和笔记都不动，她还可能提到。去掉以后撤不回来。'));
  assert.doesNotMatch(english, HAN);
  assert.match(english, /chats and notes stay as they are.*cannot be undone/u);
});

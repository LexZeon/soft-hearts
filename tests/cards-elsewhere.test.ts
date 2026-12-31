// Cards from elsewhere (2026-12-27, docs/claude/2026-12-27-cards-elsewhere.md): an English card that names no language, {{user}} / {{char}}
// in its words, what the import says when it refuses or leaves something out, and a greeting longer than one archive line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardLanguageOf, listedLanguage } from '../shared/foundation/character-card';
import { compileCharacterPersona } from '../shared/cards/character-cards';
import { fillCardMacros, setCalledUserSource, spokenGreeting } from '../shared/cards/card-macros';
import { GreetingArchive, greetingPieces } from '../electron/brain/long-chat/greeting';
import { presentGreetingLine, type GreetingPorts } from '../src/brain/greeting-presenter';
import { parseCharacterCardText } from '../electron/cards/character-card-text';
import { withCardLint } from '../electron/cards/character-card-lint';

const english = { name: 'Mira', description: 'She keeps the lighthouse and you are the one who visits her at night.', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' };

test('a card that names no language is read by its own words; a chosen language stands', () => {
  assert.equal(cardLanguageOf(english), 'en');
  assert.equal(cardLanguageOf({ ...english, language: 'zh-CN' }), 'zh-CN');
  assert.equal(cardLanguageOf({ description: '她守着灯塔，夜里等你来。', personality: '嘴硬心软' }), 'zh-CN');
  assert.equal(cardLanguageOf({ description: '她守着灯塔。', greeting: 'Hi', examples: 'She says "you and the sea, with all of that", but the rest is Chinese，其余都是中文的台词和说明，很长的一段中文。' }), 'zh-CN');
  assert.equal(cardLanguageOf({ description: '彼女は灯台を守っていて、夜はあなたを待っている。' }), 'zh-CN');
  assert.equal(cardLanguageOf({ description: 'Ella cuida el faro y te espera por la noche, con una sonrisa que no se ve pero está ahí para ti.' }), 'zh-CN');
  assert.equal(cardLanguageOf({ description: "Elle garde le phare et vous attend la nuit avec un sourire qui est pour vous, sur la côte." }), 'zh-CN');
  assert.equal(cardLanguageOf({ description: 'Sie bewacht den Leuchtturm und wartet auf dich, mit einem Lächeln, das nicht zu sehen ist.' }), 'zh-CN');
  assert.equal(cardLanguageOf({}), 'zh-CN');
  assert.deepEqual(listedLanguage(english), { language: 'en' });
  // A few short lines or a list of words, with a Chinese name or without (T-2049): nothing in it is Chinese.
  for (const short of [{ description: 'A night baker.', greeting: 'Still up?' }, { personality: 'Wry.', greeting: 'Pick a card.' }, { greeting: 'Tea or coffee?', name: '小禾' },
    { personality: 'patient, observant, stubborn, playful, tidy' }, { description: 'STORM CHASER, RADIO HOST', personality: 'LOUD, QUICK' }, { greeting: 'Late again at the café?' }])
    assert.equal(cardLanguageOf(short), 'en', JSON.stringify(short));
  // Not English: too little to tell, an address, a Chinese card with an English name or a stock phrase, and short cards in other languages.
  for (const other of [{ description: 'INFP' }, { description: 'INFP, OC' }, { description: 'https://example.com/a/lonely/house' }, { description: '叫 Mira，口头禅是 oh my god。' }, { greeting: 'Hola, ¿vienes hoy?' },
    { greeting: 'Bonjour, tu viens ce soir ?' }, { greeting: 'Kommst du heute mit?' }, { greeting: 'Schön, dass du da bist.' }, { greeting: 'Olá, tudo bem?' }, { greeting: 'Ciao, come stai oggi?' }, { greeting: 'Ga je mee vandaag? Het regent niet.' }])
    assert.equal(cardLanguageOf(other), 'zh-CN', JSON.stringify(other));
  // A card of three short lines has one common word; the same few words with another language's beside them are not English.
  assert.equal(cardLanguageOf({ description: 'By the sea', personality: 'Hello', greeting: 'A quiet bird is sitting beside the lake.' }), 'en');
  assert.equal(cardLanguageOf({ description: 'Vive en el mar con the cat', greeting: 'Hola, que tal.' }), 'zh-CN');
  assert.deepEqual(listedLanguage({}), {});
});

test('{{user}} and {{char}} become facts, in any spelling', () => {
  setCalledUserSource(() => null);
  const card = { ...english, id: 'a', name: 'Mira (English)' };
  assert.equal(fillCardMacros('{{ Char }} looks up. "{{user}}, you made it, <USER>." <bot> smiles at {{USER}}.', card),
    'Mira looks up. "You, you made it, you." Mira smiles at you.');
  assert.equal(fillCardMacros("{{user}}'s coat. She takes {{user}}'s hand.", card), 'Your coat. She takes your hand.');
  assert.equal(fillCardMacros('{{user}}: hi\n{{char}}: hey', card), 'You: hi\nMira: hey');
  assert.equal(fillCardMacros('{{char}}看着{{user}}。', { name: '阿灯', description: '她守着灯塔。' }), '阿灯看着你。');
  assert.equal(fillCardMacros('{{user}}、おかえり', { name: 'ミラ', description: '彼女は灯台を守っていて、夜はあなたを待っている。' }), 'あなた、おかえり');
  assert.equal(fillCardMacros('Hi {{user}}.', card, 'Captain'), 'Hi Captain.');
  setCalledUserSource(id => id === 'a' ? 'Captain' : null);
  assert.equal(fillCardMacros('Hi {{user}}.', card), 'Hi Captain.');
  setCalledUserSource(() => null);
  assert.equal(fillCardMacros('{{time}} {user} a < b', card), '{{time}} {user} a < b');
});

test('the persona handed to the model is filled; the card is not changed', () => {
  const card = { ...english, scenario: '{{user}} knocks on the door of {{char}}.', examples: '{{user}}: hi\n{{char}}: you again' };
  const persona = compileCharacterPersona(card);
  assert.doesNotMatch(persona, /\{\{/);
  assert.match(persona, /Name: Mira/);
  assert.match(persona, /You knocks on the door of Mira\./);
  assert.equal(card.scenario, '{{user}} knocks on the door of {{char}}.');
});

test('the greeting she shows and reads has the names in it', async () => {
  const shown: string[] = [], spoken: string[] = [];
  const ports: GreetingPorts = {
    card: () => ({ id: 'a', name: 'Mira', greeting: '{{char}} looks up. "Oh, {{user}}, you made it."', ...{ description: english.description } }),
    called: () => 'Captain', companionBubble: text => shown.push(text), row: () => {}, mayVoice: () => true, stopSpeech: () => {},
    hostVoice: async () => true, speechTurn: () => 0, speak: async text => { spoken.push(text); }, ended: () => {}, remember: () => {}, newId: () => 'greeting-1',
  };
  const text = presentGreetingLine(ports, new Set());
  await new Promise(resolve => setImmediate(resolve));
  const expected = 'Mira looks up. "Oh, Captain, you made it."';
  assert.equal(text, expected);
  assert.deepEqual([shown, spoken], [[expected], [expected]]);
  assert.equal(spokenGreeting({ ...english, greeting: ' Hello {{user}}. ' }, null), 'Hello you.');
});

test('a greeting longer than one archive line is kept whole, and not archived twice', async () => {
  const text = 'A sentence of hers that goes on for a while. '.repeat(85).trim();
  assert.ok(text.length > 3800);
  const pieces = greetingPieces(text);
  assert.ok(pieces.length === 2 && pieces.every(piece => Array.from(piece).length <= 2000));
  assert.equal(pieces.join(''), text);
  assert.match(pieces[0]!, /\.$/);
  assert.equal(greetingPieces('长'.repeat(4500)).join(''), '长'.repeat(4500));
  assert.deepEqual(greetingPieces('short'), ['short']);

  const { MemoryStore } = await import('../electron/memory/memory');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const os = await import('node:os'), path = await import('node:path');
  const root = await mkdtemp(path.join(os.tmpdir(), 'soft-greeting-'));
  try {
    const memory = new MemoryStore(path.join(root, 'memory'));
    await memory.load();
    const scope = { characterId: 'one', providerScope: 'claude:fixture' };
    let ids = 0;
    const archive = new GreetingArchive({ enabled: true, memory: () => memory, scope: () => scope, greeting: () => text, identity: () => 'same', id: () => `greeting-${++ids}` });
    assert.equal(await archive.remember(), true);
    assert.equal(await archive.remember(), false);
    const again = new MemoryStore(path.join(root, 'memory'));
    await again.load(); // what a restart reads
    assert.equal(again.chatWindowSource(scope).map(message => message.content).join(''), text);
  } finally { await rm(root, { recursive: true, force: true }); }
});

const tavern = (data: Record<string, unknown>, spec = 'chara_card_v2') => JSON.stringify({ spec, spec_version: '2.0', data: { name: 'A', description: 'd', first_mes: 'hi', ...data } });

test('a refused card says which field, and the safety refusals keep their wording', () => {
  assert.throws(() => parseCharacterCardText(tavern({ character_book: { entries: [] } })), /现在只支持基础文字，还不支持世界书/);
  assert.throws(() => parseCharacterCardText(tavern({ extensions: { depth_prompt: {} } })), /扩展（extensions）/);
  assert.throws(() => parseCharacterCardText(tavern({}, 'chara_card_v3')), /V3 角色卡/);
  for (const data of [{ modelPath: 'x' }, { character_book: {}, permissions: ['all'] }])
    assert.throws(() => parseCharacterCardText(tavern(data)), { message: '旧文字卡包含未支持字段；路径、连接、权限和运行数据不能导入。' });
});

test('fields that were read and not used are named after the import', () => {
  const text = tavern({ creator_notes: 'n', alternate_greetings: ['x'], post_history_instructions: '  ', tags: ['t'] });
  const notice = withCardLint({} as { notice?: string }, text).notice!;
  assert.match(notice, /这些内容没有用上：作者备注（creator_notes）、备用开场白（alternate_greetings）。/);
  assert.doesNotMatch(notice, /post_history/);
  assert.equal(withCardLint({} as { notice?: string }, tavern({})).notice, undefined);
});

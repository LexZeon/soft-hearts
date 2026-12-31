// 她的一天 (I-287 step 1h): a length limit is measured by the text itself (shared/memory/her-day/text.ts lineMax), not by whether the card is English.
// The limits are written for Chinese; an English line needs about three times the characters. The real calls of step 1f lost an English page to a 13-character home name.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { textProblem, type EntryFilterContext } from '../shared/memory/her-day/filter';
import { worldPrompt } from '../shared/memory/her-day/prompts';
import { readDayAnswer } from '../shared/memory/her-day/answers';
import { readDayRecord } from '../shared/memory/her-day/storage';
import { clipToLine, fitsLine, latinLineMax, lineMax } from '../shared/memory/her-day/text';
import { addWorldItem, cleanBanned, emptyWorld, readWorldAnswer, readWorldPage, userSetBanned, userSetWorldItem } from '../shared/memory/her-day/world';
import { WORLD_JSON } from './her-day-support';

const K = HER_DAY_KNOBS;
const world = (patch: Record<string, unknown>) => JSON.stringify({ ...JSON.parse(WORLD_JSON), ...patch });
const EN_WORLD = JSON.stringify({
  home: { name: "Mumi's burrow", note: 'A warm hole under the old plum tree, with a round green door.' },
  places: [{ name: 'The Moss Market', note: 'Where the snails sell tea.' }, { name: 'Lantern Hill', note: 'Good for watching the evening.' }, { name: 'Old Stone Bridge', note: '' }],
  beings: [{ name: 'Pip the sparrow', note: 'Lives in the plum tree.' }, { name: 'Grandmother Tuck', note: 'Knits scarves for everyone.' }],
  habits: [{ name: 'Brewing leaf tea in the morning', note: '' }], likes: [{ name: 'Rain on the roof', note: '' }],
});
const en: EntryFilterContext = { language: 'en', bannedPhrases: [], addressTerms: [], looksLikeNote: () => false, at: 0 };
const zh: EntryFilterContext = { ...en, language: 'zh-CN' };

test('lineMax: Latin text with no CJK character gets three times the Chinese number; any CJK character in it means the Chinese number', () => {
  assert.equal(lineMax('Mumi', 12), 36);
  assert.equal(lineMax('小木屋', 12), 12);
  assert.equal(lineMax('小林的 Cafe 店', 12), 12, 'a Chinese line with an English name in it is counted as Chinese');
  assert.equal(lineMax('Cafe 小', 12), 12, 'one CJK character is enough');
  assert.equal(lineMax('12345', 12), 12, 'no letters: not Latin text');
  assert.equal(lineMax('Mumi', 40, 100), 100, 'the number the knob gives for Latin text is used when there is one');
  assert.equal(latinLineMax(12), 36);
  assert.equal(latinLineMax(40, 100), 100);
  assert.ok(fitsLine('a'.repeat(36), 12) && !fitsLine('a'.repeat(37), 12));
  assert.ok(fitsLine('一'.repeat(12), 12) && !fitsLine('一'.repeat(13), 12));
  assert.equal(clipToLine('b'.repeat(100), 30), 'b'.repeat(89) + '…');
  assert.equal(clipToLine('很'.repeat(100), 30), '很'.repeat(29) + '…');
});

test('the English page that real calls lost to a 13-character home name reads whole', () => {
  const read = readWorldAnswer(EN_WORLD, '2026-12-10');
  assert.ok(read.page, `the page reads (${read.why})`);
  assert.equal(read.dropped, 0, 'nothing is lost');
  assert.equal(read.page?.items[0].name, "Mumi's burrow");
  assert.equal(read.page?.items[0].note, 'A warm hole under the old plum tree, with a round green door.', 'a 61-character English note is whole');
  // The numbers in the English prompt are the numbers the reader takes.
  const prompt = worldPrompt({ language: 'en', cardText: 'card' });
  assert.match(prompt, /"name":"up to 36 characters"/);
  assert.match(prompt, /"note":"one sentence, up to 90 characters"/);
  assert.match(prompt, /each 2-60 characters/);
  const exact = readWorldAnswer(world({ home: { name: 'h'.repeat(36), note: 'n'.repeat(90) } }), 'd');
  assert.equal(exact.page?.items[0].name.length, 36); assert.equal(exact.page?.items[0].note.length, 90);
  assert.equal(readWorldAnswer(world({ home: { name: 'h'.repeat(37), note: '' } }), 'd').why, 'no-home');
  assert.equal(readWorldAnswer(world({ home: { name: 'ok', note: 'n'.repeat(95) } }), 'd').page?.items[0].note, 'n'.repeat(89) + '…');
});

test('Chinese is read exactly as before: 12 characters for a name, 30 for a note, 2-20 for what she does not say', () => {
  assert.equal(readWorldAnswer(world({ home: { name: '字'.repeat(12), note: '' } }), 'd').page?.items[0].name, '字'.repeat(12));
  assert.equal(readWorldAnswer(world({ home: { name: '字'.repeat(13), note: '' } }), 'd').why, 'no-home');
  assert.equal(readWorldAnswer(world({ home: { name: '家', note: '很'.repeat(31) } }), 'd').page?.items[0].note, '很'.repeat(29) + '…');
  assert.equal(readWorldAnswer(world({ home: { name: '家', note: '很'.repeat(30) } }), 'd').page?.items[0].note, '很'.repeat(30));
  assert.deepEqual(cleanBanned(['字'.repeat(20), '字'.repeat(21), '字', '好好'], { max: 8, chars: K.world.bannedChars }), { list: ['字'.repeat(20), '好好'], dropped: 2 });
  // Latin letters in a Chinese line do not buy room: it is still Chinese text.
  assert.equal(readWorldAnswer(world({ home: { name: '小林的Cafe咖啡馆很好玩', note: '' } }), 'd').why, 'no-home', '13 characters');
  assert.equal(readWorldAnswer(world({ home: { name: '小林的Cafe咖啡馆很好', note: '' } }), 'd').page?.items[0].name, '小林的Cafe咖啡馆很好', '12 characters');
});

test('mixed text: it is counted as Chinese (in characters) as soon as it has one CJK character, wherever the card says it lives', () => {
  assert.equal(readWorldAnswer(world({ home: { name: 'Mumi 的家 and the other burrow', note: '' } }), 'd').why, 'no-home', '29 characters with CJK: over 12');
  assert.equal(readWorldAnswer(world({ home: { name: 'Mumi 的家', note: '' } }), 'd').page?.items[0].name, 'Mumi 的家');
  assert.equal(readWorldAnswer(world({ home: { name: '小木屋', note: 'Hotaru 说这里的 plum tree 最好' + 'x'.repeat(40) } }), 'd').page?.items[0].note?.length, 30, 'cut to the Chinese 30');
});

test('every place a name or a note is taken uses the same measure: her own new place, the user\'s edit, a stored page', () => {
  const page = readWorldAnswer(EN_WORLD, 'd').page!;
  const added = addWorldItem(page, { kind: 'place', name: "The Old Miller's Footbridge", note: 'x'.repeat(80) }, '2026-12-10');
  assert.equal(added.item?.name, "The Old Miller's Footbridge");
  assert.equal(added.item?.note.length, 80);
  assert.equal(addWorldItem(page, { kind: 'place', name: 'z'.repeat(37), note: '' }, 'd').item, null);
  assert.equal(addWorldItem(emptyWorld(), { kind: 'place', name: '字'.repeat(13), note: '' }, 'd').item, null);
  const edited = userSetWorldItem(page, { id: 'w2', kind: 'place', name: 'q'.repeat(50), note: 'r'.repeat(120) }, 'd');
  assert.equal(edited.items.find(i => i.id === 'w2')?.name, 'q'.repeat(35) + '…');
  assert.equal(edited.items.find(i => i.id === 'w2')?.note, 'r'.repeat(89) + '…');
  const stored = readWorldPage({ items: [{ id: 'w1', kind: 'home', name: "Mumi's burrow", note: 'A warm hole under the old plum tree, with a round green door.', added: 'd', by: 'card' }] });
  assert.equal(stored.items[0].name, "Mumi's burrow"); assert.equal(stored.items[0].note.length, 61);
  assert.deepEqual(userSetBanned(page, ['an English phrase that she never says ' + 'a'.repeat(200), 'short one']).banned, ['short one'], 'a very long one is cut off the list, as before');
  assert.equal(userSetBanned(page, ['b'.repeat(180), 'c'.repeat(181)]).banned?.length, 1, 'the user\'s list: 60 Chinese characters or 180 Latin ones');
  assert.equal(userSetBanned(page, ['词'.repeat(60), '词'.repeat(61)]).banned?.length, 1);
});

test('what she does not say: an English phrase of up to 60 characters is kept, one of 61 is not; Chinese stays at 20', () => {
  const limits = { max: 8, chars: K.world.bannedChars };
  assert.deepEqual(cleanBanned(['x'.repeat(60), 'y'.repeat(61), 'no'], limits).list, ['x'.repeat(60), 'no']);
  assert.deepEqual(cleanBanned(['词'.repeat(21), '词'.repeat(20)], limits).list, ['词'.repeat(20)]);
});

test('an entry: 100 characters in English and 40 in Chinese, by its text (the card\'s language only decides what language it must be in)', () => {
  assert.equal(textProblem('a'.repeat(100), en, emptyWorld()), null);
  assert.equal(textProblem('a'.repeat(101), en, emptyWorld()), 'too-long');
  assert.equal(textProblem('字'.repeat(40), zh, emptyWorld()), null);
  assert.equal(textProblem('字'.repeat(41), zh, emptyWorld()), 'too-long');
  assert.equal(textProblem('a'.repeat(60), zh, emptyWorld()), 'wrong-language', 'a long English line on a Chinese card is the language\'s business, not the length\'s');
  assert.equal(textProblem('The bakery 好 ' + 'a'.repeat(40), en, emptyWorld()), 'too-long', 'a line with a CJK character is measured as Chinese: 40');
  assert.equal(textProblem('The bakery 好 ' + 'a'.repeat(20), en, emptyWorld()), null);
});

test('"next" and the stored copy: the same numbers as before (30 Chinese characters asked, 90 taken, for either script)', () => {
  const next = (line: string) => readDayAnswer({ evening: { next: [line] } }, K).evening?.next ?? [];
  assert.deepEqual(next('a'.repeat(90)), ['a'.repeat(90)]); assert.deepEqual(next('a'.repeat(91)), []);
  assert.deepEqual(next('字'.repeat(90)), ['字'.repeat(90)]); assert.deepEqual(next('字'.repeat(91)), []);
  const record = readDayRecord({ date: '2026-12-10', blocks: [], entries: [], next: ['a'.repeat(95), '字'.repeat(95)] });
  assert.deepEqual(record?.next.map(line => Array.from(line).length), [90, 90]);
});

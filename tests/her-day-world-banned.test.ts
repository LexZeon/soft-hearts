// 她的一天 (I-287 step 1f): the list of what the card says she does not say. It is copied by the same call that writes her world page, cleaned by length, count and
// duplicates only (no word is recognised by the program), kept on the page (so a page from before it was added still reads, and an unreadable world file is still never
// written over), the user's own list is never replaced by a regenerated page, and the host hands it to the filter together with the card's own.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { readStore, serializeWorld } from '../shared/memory/her-day/storage';
import { cleanBanned, mergeRegenerated, readWorldAnswer, readWorldPage, userRemoveWorldItem, userSetBanned, userSetWorldItem } from '../shared/memory/her-day/world';
import { FIRST, makeWorld, stamp } from './her-day-host-support';
import { WORLD_JSON, world } from './her-day-support';

const answer = (extra: Record<string, unknown>) => JSON.stringify({ ...JSON.parse(WORLD_JSON), ...extra });
const LIMITS = { max: HER_DAY_KNOBS.world.bannedMax, chars: HER_DAY_KNOBS.world.bannedChars };

test('the list is cleaned by length, duplicates and count only: not a string, blank, too short, too long, a repeat, past the maximum are dropped', () => {
  const rows = ['作为AI', ' 作为 AI ', '', '   ', 5, null, '好', '长'.repeat(LIMITS.chars[1] + 1), '我是语言模型', { a: 1 }];
  const read = cleanBanned(rows, LIMITS);
  assert.deepEqual(read.list, ['作为AI', '我是语言模型']);
  assert.equal(read.dropped, rows.length - 2);
  const many = cleanBanned(Array.from({ length: LIMITS.max + 5 }, (_, i) => `不说的话${i}`), LIMITS);
  assert.equal(many.list.length, LIMITS.max);
  assert.equal(many.dropped, 5);
  assert.deepEqual(cleanBanned('not a list', LIMITS), { list: [], dropped: 0 });
  assert.deepEqual(cleanBanned(undefined, LIMITS), { list: [], dropped: 0 });
});

test('the model\'s answer: banned is read next to the page, counted, and a missing one is no list', () => {
  const read = readWorldAnswer(answer({ banned: ['作为AI', '作为AI', '好', '我只是程序'] }), '2026-12-10');
  assert.deepEqual(read.page?.banned, ['作为AI', '我只是程序']);
  assert.equal(read.page?.bannedBy, 'card');
  assert.deepEqual([read.banned, read.bannedDropped], [2, 2]);
  const none = readWorldAnswer(WORLD_JSON, '2026-12-10');
  assert.equal(none.page?.banned, undefined, 'no list, no field');
  assert.equal(readWorldAnswer(answer({ banned: [] }), 'd').page?.banned, undefined, 'an empty list is no list');
});

test('a world item whose name or note holds a forbidden expression is dropped like a bad item; a home that holds one makes the page null', () => {
  const read = readWorldAnswer(answer({ banned: ['集市'], places: [{ name: '面包店', note: '' }, { name: '河边', note: '' }, { name: '大集市', note: '' }, { name: '山路', note: '去集市的路' }, { name: '桥头', note: '' }] }), 'd');
  assert.deepEqual(read.page?.items.filter(i => i.kind === 'place').map(i => i.name), ['面包店', '河边', '桥头']);
  assert.ok(read.dropped >= 2);
  const home = readWorldAnswer(answer({ banned: ['小木屋'] }), 'd');
  assert.equal(home.page, null);
  assert.equal(home.why, 'no-home');
});

test('a page written before the list existed reads as before; the list survives the file and the user\'s other changes', () => {
  assert.equal(readWorldPage({ items: world().items }).banned, undefined);
  const page = readWorldAnswer(answer({ banned: ['作为AI'] }), 'd').page!;
  const stored = readStore(`${serializeWorld(page)}\n`);
  assert.deepEqual(stored.world?.banned, ['作为AI']);
  assert.equal(stored.world?.bannedBy, 'card');
  const removed = userRemoveWorldItem(page, page.items[1].id);
  assert.deepEqual(removed.banned, ['作为AI'], 'removing an item keeps the list');
  const edited = userSetWorldItem(page, { kind: 'place', name: '新地方', note: '' }, '2026-12-10');
  assert.deepEqual(edited.banned, ['作为AI']);
  assert.equal(serializeWorld({ items: page.items }).includes('banned'), false, 'a page without a list writes none');
});

test('a regenerated page replaces the card\'s list but never the user\'s own', () => {
  const first = readWorldAnswer(answer({ banned: ['作为AI'] }), 'd').page!;
  const again = readWorldAnswer(answer({ banned: ['我是程序'] }), 'd').page!;
  assert.deepEqual(mergeRegenerated(first, again).banned, ['我是程序'], 'the card\'s list is read again');
  assert.equal(mergeRegenerated(first, readWorldAnswer(WORLD_JSON, 'd').page!).banned, undefined, 'the card says none now');
  const mine = userSetBanned(first, ['亲爱的主人']);
  assert.deepEqual([mine.banned, mine.bannedBy], [['亲爱的主人'], 'you']);
  assert.deepEqual(mergeRegenerated(mine, again).banned, ['亲爱的主人'], 'the user\'s list stays');
  const cleared = userSetBanned(first, []);
  assert.deepEqual(mergeRegenerated(cleared, again).banned, [], 'an empty list the user chose stays too');
  assert.equal(mergeRegenerated(cleared, again).bannedBy, 'you');
});

test('the host gives the filter the card\'s own forbidden expressions and the page\'s list: an entry that holds one is dropped, so is a new name', async () => {
  const w = makeWorld({ start: stamp('2026-12-10', '09:00') });
  try {
    w.state.card = { language: 'zh-CN', bannedPhrases: ['卡里写的词'], text: '一个普通的角色。' };
    w.tickAt(stamp('2026-12-10', '09:00'));
    assert.equal((await w.host.saveGeneratedWorld(FIRST, readWorldAnswer(answer({ banned: ['作为AI'] }), '2026-12-10').page!)).ok, true);
    assert.deepEqual(w.host.core.options.card(FIRST)?.bannedPhrases, ['卡里写的词', '作为AI']);
    const out = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [
      { text: '作为AI我今天没有心情' }, { text: '今天说了卡里写的词' }, { text: '今天去河边散步' },
      { text: '遇见了一只猫', adds: { kind: 'being', name: '作为AI小猫', note: '' } }, { text: '遇见了另一只猫', adds: { kind: 'being', name: '阿黄', note: '' } },
    ] });
    assert.deepEqual(out.kept.map(k => k.entry.text), ['今天去河边散步', '遇见了另一只猫']);
    assert.deepEqual(out.dropped.map(d => d.reason), ['banned-phrase', 'banned-phrase', 'banned-phrase'], 'a new name that holds one is dropped with its entry');
    assert.equal(w.host.world(FIRST)?.items.some(i => i.name === '作为AI小猫'), false, 'the new name is not on her page');
    assert.equal(w.host.world(FIRST)?.items.some(i => i.name === '阿黄'), true);
    // The user's own list replaces what the card's list said; an empty page of lists gives only the card's own words.
    assert.equal((await w.host.userSetBanned(FIRST, ['今天去河边'])).ok, true);
    assert.deepEqual(w.host.core.options.card(FIRST)?.bannedPhrases, ['卡里写的词', '今天去河边']);
    assert.equal(w.host.core.options.card('not-a-card'), null);
  } finally { w.cleanup(); }
});

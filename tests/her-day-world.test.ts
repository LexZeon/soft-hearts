import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { acceptEntries } from '../shared/memory/her-day/filter';
import { addWorldItem, mergeRegenerated, readWorldAnswer, readWorldPage, userRemoveWorldItem, userSetWorldItem } from '../shared/memory/her-day/world';
import { at, emptyRecord, WORLD_JSON, world } from './her-day-support';

const answer = (patch: Record<string, unknown>) => JSON.stringify({ ...JSON.parse(WORLD_JSON), ...patch });
const named = (count: number, prefix = '地') => Array.from({ length: count }, (_, i) => ({ name: `${prefix}${i + 1}`, note: '' }));

test('a good answer becomes a page with ids in order, all by the card', () => {
  const read = readWorldAnswer(WORLD_JSON, '2026-12-01');
  assert.ok(read.page);
  assert.deepEqual(read.page.items.map(i => i.id), ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8']);
  assert.ok(read.page.items.every(i => i.by === 'card' && i.added === '2026-12-01'));
  assert.equal(read.page.items[0].kind, 'home');
});

test('bad JSON, no home, too few places: the whole page is null (the host asks again)', () => {
  assert.equal(readWorldAnswer('not json at all', 'd').why, 'not-json');
  assert.equal(readWorldAnswer('{"places":[]}', 'd').why, 'no-home');
  assert.deepEqual([readWorldAnswer(answer({ places: named(2) }), 'd').page, readWorldAnswer(answer({ places: named(2) }), 'd').why], [null, 'too-few']);
  assert.equal(readWorldAnswer(answer({ beings: [] }), 'd').page, null);
});

test('too many items are cut to the maximum; a bad or over-long item is dropped; a fenced answer reads', () => {
  const read = readWorldAnswer('```json\n' + answer({ places: [...named(9), { name: '' }, 'x', { name: '长'.repeat(HER_DAY_KNOBS.entry.nameChars + 1) }] }) + '\n```', 'd');
  assert.ok(read.page);
  assert.equal(read.page.items.filter(i => i.kind === 'place').length, HER_DAY_KNOBS.world.places[1]);
  assert.ok(read.dropped >= 6);
  const dup = readWorldAnswer(answer({ places: [{ name: '甲' }, { name: '甲' }, { name: '乙' }, { name: '丙' }] }), 'd');
  assert.equal(dup.page?.items.filter(i => i.kind === 'place').length, 3);
});

test('a note that is too long is cut, not a reason to lose the item', () => {
  const read = readWorldAnswer(answer({ habits: [{ name: '烤饼干', note: '很'.repeat(100) }] }), 'd');
  const habit = read.page?.items.find(i => i.kind === 'habit');
  assert.ok(habit && Array.from(habit.note).length <= HER_DAY_KNOBS.entry.noteChars);
});

test('what the user edited or added is never overwritten by a regenerated page', () => {
  let page = world();
  page = userSetWorldItem(page, { id: 'w2', kind: 'place', name: '我家楼下的面包店', note: '用户改的' }, '2026-12-05');
  page = userSetWorldItem(page, { kind: 'being', name: '小满', note: '用户加的' }, '2026-12-05');
  const youItems = page.items.filter(i => i.by === 'you');
  assert.equal(youItems.length, 2);
  const generated = readWorldAnswer(answer({ places: [{ name: '面包店', note: '模型又写了一遍' }, { name: '我家楼下的面包店', note: '模型想覆盖' }, { name: '山路' }, { name: '桥头' }, { name: '码头' }] }), '2026-12-09').page!;
  const merged = mergeRegenerated(page, generated);
  for (const mine of youItems) assert.deepEqual(merged.items.find(i => i.id === mine.id), mine);
  assert.equal(merged.items.filter(i => i.name === '我家楼下的面包店').length, 1, 'the model could not put the same name next to it');
  assert.equal(merged.items.find(i => i.name === '我家楼下的面包店')?.note, '用户改的');
  assert.equal(new Set(merged.items.map(i => i.id)).size, merged.items.length, 'ids stay unique');
  assert.ok(merged.items.filter(i => i.kind === 'place').length <= HER_DAY_KNOBS.world.places[1]);
  // The card's old items are replaced, hers (added by her) stay.
  const withHers = addWorldItem(page, { kind: 'place', name: '雨亭', note: '' }, '2026-12-06').page;
  assert.ok(mergeRegenerated(withHers, generated).items.some(i => i.name === '雨亭' && i.by === 'her'));
});

test('a model answer cannot overwrite a user-edited item either: an entry that adds a name already on the page is dropped and the item stays', () => {
  const page = userSetWorldItem(world(), { id: 'w3', kind: 'place', name: '河边', note: '用户写的说明' }, '2026-12-05');
  const result = acceptEntries({
    records: [emptyRecord('2026-12-10', [{ kind: 'unseen', id: 'u0000', from: at('2026-12-10'), to: at('2026-12-10', '07:00'), reason: 'sleep' }])], world: page,
    drafts: [{ text: '去了河边。', block: 'u0000', adds: { kind: 'place', name: '河边', note: '模型的说明' } }], source: 'return',
    context: { language: 'zh-CN', bannedPhrases: [], addressTerms: [], looksLikeNote: () => false, at: at('2026-12-10', '08:00') }, defaultDate: '2026-12-10',
  });
  assert.deepEqual(result.dropped.map(d => d.reason), ['bad-add']);
  assert.equal(result.world.items.find(i => i.id === 'w3')?.note, '用户写的说明');
  assert.equal(result.world.items.find(i => i.id === 'w3')?.by, 'you');
});

test('she cannot add past the size of the page, nor a name that is on it as another kind', () => {
  let page = world();
  const names = ['甲', '乙', '丙', '丁', '戊', '己'];
  for (const name of names) { const r = addWorldItem(page, { kind: 'place', name, note: '' }, 'd'); page = r.page; }
  assert.equal(page.items.filter(i => i.kind === 'place').length, HER_DAY_KNOBS.world.places[1]);
  const full = addWorldItem(page, { kind: 'place', name: '庚', note: '' }, 'd');
  assert.deepEqual([full.item, 'why' in full && full.why], [null, 'full']);
  const clash = addWorldItem(world(), { kind: 'being', name: '面包店', note: '' }, 'd');
  assert.equal('why' in clash && clash.why, 'duplicate');
});

test('reading a stored page keeps the good items and drops the bad ones', () => {
  const page = readWorldPage({ items: [
    { id: 'w1', kind: 'home', name: '屋', note: '', added: 'd', by: 'card' }, { id: 'w1', kind: 'place', name: '重复编号', by: 'card' },
    { id: 'x', kind: 'place', name: '坏编号', by: 'card' }, { id: 'w2', kind: 'moon', name: '坏种类', by: 'card' }, 'junk', null,
    { id: 'w3', kind: 'place', name: '好', note: 7, by: 'you' },
  ] });
  assert.deepEqual(page.items.map(i => i.id), ['w1', 'w3']);
  assert.deepEqual(readWorldPage('nope'), { items: [] });
});

test('the user removes an item: gone from the page, and its id is never given to a new one (an old entry may still name it)', () => {
  const page = world();
  const last = page.items[page.items.length - 1];
  const removed = userRemoveWorldItem(page, last.id);
  assert.equal(removed.items.some(i => i.id === last.id), false);
  assert.equal(removed.items.length, page.items.length - 1);
  // Every way a new item gets an id: the user adds, she adds, the page is regenerated.
  const byUser = userSetWorldItem(removed, { kind: 'being', name: '小满', note: '' }, 'd');
  const byHer = addWorldItem(removed, { kind: 'place', name: '雨亭', note: '' }, 'd');
  const merged = mergeRegenerated(removed, readWorldAnswer(WORLD_JSON, 'd').page!);
  const ids = [byUser.items[byUser.items.length - 1].id, byHer.item?.id, merged.items.filter(i => i.by === 'card').map(i => i.id)].flat();
  assert.ok(!ids.includes(last.id), `${last.id} was reused: ${ids.join(',')}`);
  assert.ok(ids.every(id => Number(String(id).slice(1)) > Number(last.id.slice(1))));
  // The memory of the highest id survives a second removal, a save and a read; the page it came from is left alone.
  const twice = userRemoveWorldItem(removed, removed.items[0].id);
  assert.equal(twice.top, Number(last.id.slice(1)));
  assert.deepEqual(readWorldPage(JSON.parse(JSON.stringify(twice))), twice);
  assert.equal(page.items.length, 8);
});

test('removing an id that is not on the page changes nothing', () => {
  const page = world();
  assert.equal(userRemoveWorldItem(page, 'w99'), page);
  assert.equal(userRemoveWorldItem(page, 'nonsense'), page);
});

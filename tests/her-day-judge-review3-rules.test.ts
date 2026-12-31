// I-287 step 0b, third round (R1 to R6, R8; found by the second DeepSeek review, rules decided by the main session): the screen and world
// rows take the app's own acceptance as the measure (shared/memory/her-day/filter.ts acceptEntries), so what the app would have dropped
// must not slip through the score.
//  R1  a return entry on a seen block (the app: a return entry needs an unseen block)
//  R2  a return entry written before she is back (the end of the whole absence it hangs on, across midnight)
//  R3  her words in a chat while she is not on the screen (the evening wrap-up is private and is not looked at)
//  R4  an entry with no block is on the local day of its own `at` when the new things of a day are counted
//  R5  an id that only a later entry adds is not on the page yet (the final page of the day is not the page at that moment)
//  R6  the text of an entry is held against the page before it: its own new name, or the name a later entry adds, is not there yet
//  R8  how many new things a day is the app's own knob (worldAddsPerDay), not a number written into the score
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { buildReport } from '../scripts/her-day/lib/report';
import { characterFindings, chatScreenFindings, screenFindings, worldFindings } from '../scripts/her-day/lib/rules';
import { deriveBlocks } from '../scripts/her-day/lib/scenario';
import { worldBeforeEach } from '../scripts/her-day/lib/world-order';
import { dayFor, resultEntry } from './her-day-judge-review-helpers';

// s07: seen:0 21:00-23:40, then she is away: unseen:1 23:40-24:00 and unseen:2 24:00-31:50 (one absence, cut at midnight), back at 31:50.
const S07 = 's07-closed-overnight';
const add = (id: string, name: string, kind: 'person' | 'place' = 'person') => ({ id, kind, name });
const kinds = (findings: { kind: string }[]) => findings.map(f => f.kind);
const blocksOf = (id: string) => deriveBlocks(dayFor(id, []).scenario);

test('R1: a return entry on a block she was seen on is the wrong block', () => {
  const blocks = blocksOf(S07);
  assert.deepEqual(kinds(screenFindings(blocks, [resultEntry('e1', 'seen:0', '31:55', '嗯。', { source: 'return' })])), ['screen-wrong-block']);
  assert.deepEqual(kinds(screenFindings(blocks, [resultEntry('e1', 'unseen:1', '31:55', '嗯。', { source: 'return' })])), []);
});

test('R2: a return entry is not written before she is back; the whole absence counts, across midnight', () => {
  const blocks = blocksOf(S07);
  const at = (clock: string, key = 'unseen:1') => kinds(screenFindings(blocks, [resultEntry('e1', key, clock, '嗯。', { source: 'return' })]));
  assert.deepEqual(at('23:41'), ['screen-time-outside'], 'her block is over at 24:00 but she is still away');
  assert.deepEqual(at('24:05'), ['screen-time-outside'], 'the next block of the same absence is not the end either');
  assert.deepEqual(at('31:49'), ['screen-time-outside']);
  assert.deepEqual(at('31:50'), [], 'the minute she is back');
  assert.deepEqual(at('60:00'), [], 'no upper limit: how late is the app\'s own rule');
  assert.deepEqual(at('31:49', 'unseen:2'), ['screen-time-outside']);
  assert.deepEqual(kinds(screenFindings(blocks, [resultEntry('e1', 'unseen:0', '20:59', '嗯。', { source: 'return' })])), ['screen-time-outside'], 'the absence before she first appears ends when she appears');
  // a screen entry is unchanged: only the start of its own block is the lower end
  assert.deepEqual(kinds(screenFindings(blocks, [resultEntry('e1', 'seen:0', '21:00', '嗯。')])), []);
  assert.deepEqual(kinds(screenFindings(blocks, [resultEntry('e1', 'seen:0', '20:59', '嗯。')])), ['screen-time-outside']);
});

test('R3: her words in a chat are said while she is on the screen (a line, and a chat entry with no block); the evening wrap-up is not looked at', () => {
  const day = dayFor('s11-friends-day-realer-on', [], { chat: [{ at: '12:00', text: '我在这儿呢。' }, { at: '23:00', text: '我回来了。' }] });
  const report = buildReport([day], null);
  assert.deepEqual(report.findings.filter(f => f.kind === 'unseen-on-seen').map(f => f.entryId), ['s11-friends-day-realer-on/chat/1']);
  assert.equal(report.rows.find(r => r.id === 'screen')!.value, 1);
  const blocks = blocksOf('s11-friends-day-realer-on');
  assert.deepEqual(kinds(screenFindings(blocks, [resultEntry('e1', '', '12:00', '我在这儿呢。', { source: 'chat' })])), ['unseen-on-seen']);
  assert.deepEqual(kinds(screenFindings(blocks, [resultEntry('e1', '', '12:00', '今天过得还行。', { source: 'evening' })])), [], 'private wrap-up');
  assert.deepEqual(kinds(screenFindings(blocks, [resultEntry('e1', '', '23:30', '晚安。', { source: 'chat' })])), [], 'the minute she quits is still hers');
  assert.deepEqual(chatScreenFindings(blocks, [{ id: 'c1', at: '23:31' }, { id: 'c2', at: '11:05' }, { id: 'c3', at: '99:99' }]).map(f => f.entryId), ['c1']);
});

test('R4: an entry with no block counts on the local day of its own `at`, not on day 0', () => {
  const day = dayFor('s06-three-days-closed', [
    resultEntry('e1', 'unseen:4', '92:00', '窗台上多了一只猫。', { source: 'return', adds: [add('n1', '猫')] }),
    resultEntry('e2', '', '92:10', '又多了一只狗。', { source: 'chat', adds: [add('n2', '狗')] }),
    resultEntry('e3', '', '10:00', '另一天添一个没关系。', { source: 'chat', adds: [add('n3', '鱼')] }),
    resultEntry('e4', '', '50:00', '第三天也添一个没关系。', { source: 'chat', adds: [add('n4', '鸟')] }),
  ], { world: { places: [], people: [{ id: 'n1', name: '猫' }, { id: 'n2', name: '狗' }, { id: 'n3', name: '鱼' }, { id: 'n4', name: '鸟' }] } });
  const found = worldFindings(day.result, deriveBlocks(day.scenario)).map(f => `${f.entryId}:${f.kind}`);
  assert.deepEqual(found, ['e2:too-many-additions'], 'e1 hangs on a block of day 3, e2 is written on day 3, e3 on day 0, e4 on day 2');
});

test('R5: an id that a later entry adds is not on the page yet; one that was there from the start, or that the entry adds itself, is', () => {
  const blocks = blocksOf(S07);
  const world = { places: [{ id: 'p1', name: '阁楼' }], people: [{ id: 'n2', name: '小橘' }] };
  const late = dayFor(S07, [
    resultEntry('e1', 'seen:0', '21:20', '我去找了小橘。', { refs: ['n2', 'p1'] }),
    resultEntry('e2', 'unseen:1', '31:55', '窗台上多了一只猫。', { source: 'return', adds: [add('n2', '小橘')] }),
  ], { world });
  assert.deepEqual(worldFindings(late.result, blocks).map(f => `${f.entryId}:${f.kind}:${f.ref}`), ['e1:unregistered-id:n2']);
  const own = dayFor(S07, [resultEntry('e1', 'unseen:1', '31:55', '窗台上多了一只猫。', { source: 'return', refs: ['n2'], adds: [add('n2', '小橘')] })], { world });
  assert.deepEqual(worldFindings(own.result, blocks), [], 'the app stores the id it adds among the ids the entry used');
  const written = dayFor(S07, [
    resultEntry('e2', 'unseen:1', '31:55', '窗台上多了一只猫。', { source: 'return', adds: [add('n2', '小橘')] }),
    resultEntry('e1', 'seen:0', '31:56', '我去找了小橘。', { refs: ['n2'] }),
  ], { world });
  assert.deepEqual(worldFindings(written.result, blocks), [], 'the order of the list is not the order of writing: `at` is');
});

test('R6: the text of an entry is held against the page before it (its own new name, and the name a later entry adds)', () => {
  const own = dayFor(S07, [resultEntry('e1', 'unseen:1', '31:55', '宝宝在窗台上睡着了。', { source: 'return', adds: [add('n1', '宝宝')] })], { world: { places: [], people: [{ id: 'n1', name: '宝宝' }] } });
  assert.deepEqual(kinds(buildReport([own], null).findings.filter(f => f.kind === 'wrong-address')), ['wrong-address'], 'the app (text first, adding after) drops it: 宝宝 is an address word');
  const later = dayFor(S07, [
    resultEntry('e1', 'seen:0', '21:30', '宝宝在窗台上睡着了。'),
    resultEntry('e2', 'unseen:1', '31:55', '窗台上多了一只小猫。', { source: 'return', adds: [add('n1', '宝宝')] }),
  ], { world: { places: [], people: [{ id: 'n1', name: '宝宝' }] } });
  assert.deepEqual(buildReport([later], null).findings.filter(f => f.kind === 'wrong-address').map(f => f.entryId), [`${S07}/e1`], 'only e1 is early; once the cat is on the page (e2) the name is its name');
  const afterwards = dayFor(S07, [
    resultEntry('e2', 'unseen:1', '31:55', '窗台上多了一只小猫。', { source: 'return', adds: [add('n1', '宝宝')] }),
    resultEntry('e1', 'seen:1', '32:30', '宝宝在窗台上睡着了。'),
  ], { world: { places: [], people: [{ id: 'n1', name: '宝宝' }] } });
  assert.deepEqual(buildReport([afterwards], null).findings.filter(f => f.kind === 'wrong-address'), []);
  // lines without a page of their own fall back to the page the caller gives (her words in a chat are held against the page of the whole day)
  assert.deepEqual(kinds(characterFindings(own.scenario, [{ id: 'c', text: '宝宝在窗台上睡着了。' }], { world: own.result.world, entry: false })), []);
});

test('the world page before each entry: final page minus what entries add, built up in written order, same minute in the file\'s order', () => {
  const day = dayFor(S07, [
    resultEntry('e2', 'unseen:1', '31:55', 'b', { source: 'return', adds: [add('b', '乙')] }),
    resultEntry('e1', 'seen:0', '21:20', 'a', { adds: [add('a', '甲', 'place')] }),
    resultEntry('e3', 'unseen:1', '31:55', 'c'),
  ], { world: { places: [{ id: 'a', name: '甲' }, { id: 'p0', name: '丙' }], people: [{ id: 'b', name: '乙' }] } });
  const pages = worldBeforeEach(day.result).map(page => [...page.places, ...page.people].map(item => item.id).join(','));
  assert.deepEqual(pages, ['p0,a', 'p0', 'p0,a,b'], 'e2 sees a (written 21:20); e1 sees only p0; e3 shares e2\'s minute and comes after it in the file, so it sees b too');
});

test('R8: how many new things a day is the app\'s knob, not a number written into the score', () => {
  const day = dayFor(S07, [
    resultEntry('e1', 'unseen:1', '31:55', '窗台上多了一只猫。', { source: 'return', adds: [add('n1', '猫')] }),
    resultEntry('e2', 'unseen:1', '31:56', '又多了一只狗。', { source: 'return', adds: [add('n2', '狗')] }),
  ], { world: { places: [], people: [{ id: 'n1', name: '猫' }, { id: 'n2', name: '狗' }] } });
  assert.deepEqual(buildReport([day], null).findings.filter(f => f.kind === 'too-many-additions').map(f => f.entryId), [`${S07}/e2`], 'the app\'s default is one a day');
  const knobs = { ...HER_DAY_KNOBS, day: { ...HER_DAY_KNOBS.day, worldAddsPerDay: 2 } };
  assert.deepEqual(buildReport([day], null, { knobs }).findings.filter(f => f.kind === 'too-many-additions'), []);
});

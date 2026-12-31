import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { isChineseChatNote, isChinesePlan, isEnglishNote } from '../electron/brain/reply-draft-guard';
import { NOTE_LABEL, SELF_QUESTION } from '../electron/brain/reply-self-note';
import { acceptEntries, splitBlockRef, textProblem, type AcceptInput, type EntryFilterContext } from '../shared/memory/her-day/filter';
import type { HerDayBlock, HerDayEntryDraft, HerDayRecord } from '../shared/memory/her-day/types';
import { at, emptyRecord, world } from './her-day-support';

/** The adapter the host passes (step 1b): the chat's own draft detectors, put together. The filter itself never imports the host. */
const looksLikeNote = (text: string) => isChinesePlan(text, false) || isChineseChatNote(text, false) || isEnglishNote(text, false) || NOTE_LABEL.test(text) || SELF_QUESTION.test(text);
const ctx = (over: Partial<EntryFilterContext> = {}): EntryFilterContext => ({ language: 'zh-CN', bannedPhrases: ['喵呜'], addressTerms: ['你'], looksLikeNote, at: at('2026-12-10', '15:00'), ...over });

const SEEN: HerDayBlock = { kind: 'seen', id: 's1405', from: at('2026-12-10', '14:05'), to: at('2026-12-10', '14:50'), activity: 'humming' };
const AWAY: HerDayBlock = { kind: 'unseen', id: 'u0000', from: at('2026-12-10', '00:00'), to: at('2026-12-10', '07:30'), reason: 'sleep' };
const day = (blocks: HerDayBlock[] = [SEEN, AWAY]) => emptyRecord('2026-12-10', blocks);

function run(drafts: HerDayEntryDraft[], over: Partial<AcceptInput> = {}, record: HerDayRecord = day()) {
  return acceptEntries({ records: [record], world: world(), drafts, source: 'inner-loop', context: ctx(), defaultDate: '2026-12-10', ...over });
}
const draft = (text: string, extra: Partial<HerDayEntryDraft> = {}): HerDayEntryDraft => ({ text, block: 's1405', ...extra });
const reasons = (result: ReturnType<typeof run>) => result.dropped.map(d => d.reason);

test('a plain entry on a real screen block passes and gets an id, the block and defaults', () => {
  const result = run([draft('刚才轻轻哼了首歌，后半段忘词了。')]);
  assert.deepEqual(reasons(result), []);
  assert.equal(result.kept.length, 1);
  const entry = result.records[0].entries[0];
  assert.deepEqual([entry.id, entry.block, entry.source, entry.tell, entry.keep], ['e1', 's1405', 'inner-loop', 'private', false]);
});

test('empty, too long and a copy of one already there are dropped', () => {
  const long = '一'.repeat(HER_DAY_KNOBS.entry.charsZh + 1);
  const first = run([draft('哼了首歌。')]);
  const again = run([draft('哼了首歌。'), draft('   '), draft(long)], {}, first.records[0]);
  assert.deepEqual(reasons(again), ['duplicate', 'empty', 'too-long']);
});

test('the English card: English passes, Chinese does not, and the English length applies', () => {
  const english = ctx({ language: 'en', bannedPhrases: [], addressTerms: [] });
  const ok = run([draft('Hummed a song by the window and lost the second verse.')], { context: english });
  assert.deepEqual(reasons(ok), []);
  const bad = run([draft('刚才轻轻哼了首歌。')], { context: english });
  assert.deepEqual(reasons(bad), ['wrong-language']);
  const long = run([draft('a'.repeat(HER_DAY_KNOBS.entry.charsEn + 1))], { context: english });
  assert.deepEqual(reasons(long), ['too-long']);
  // A Chinese card does not take a whole English sentence, but a song title in it is fine.
  assert.deepEqual(reasons(run([draft('Hummed by the window.')])), ['wrong-language']);
  assert.deepEqual(reasons(run([draft('哼了一首 Yesterday。')])), []);
});

test('what reads like a note to herself is dropped (the chat guard decides)', () => {
  const result = run([draft('规则：保持简短。'), draft('不要问昵称？'), draft('买了面包，路上被雨淋了。')]);
  assert.deepEqual(reasons(result), ['note-like', 'note-like']);
  assert.equal(result.kept.length, 1);
  assert.equal(run([draft('The user wants a short reply; keep it brief.')], { context: ctx({ language: 'en' }) }).dropped[0].reason, 'note-like');
});

test('a forbidden expression of the card, and a way of addressing the user that the card does not use, are dropped', () => {
  assert.deepEqual(reasons(run([draft('喵呜，今天晒了太阳。')])), ['banned-phrase']);
  assert.deepEqual(reasons(run([draft('今天想给主人带一块面包。')])), ['bad-address']);
  // The card calls the user that: it passes. A animal on the page that happens to have the word as its name passes too.
  assert.deepEqual(reasons(run([draft('今天想给主人带一块面包。')], { context: ctx({ addressTerms: ['主人'] }) })), []);
  const withAnimal = world();
  withAnimal.items.push({ id: 'w20', kind: 'being', name: '宝宝', note: '小狗', added: '2026-12-01', by: 'card' });
  assert.deepEqual(reasons(run([draft('想着宝宝今天追蝴蝶的样子。')], { world: withAnimal })), []);
});

test('an id that is not on her page is dropped; ids that are pass and are kept', () => {
  assert.deepEqual(reasons(run([draft('去了集市。', { uses: ['w99'] })])), ['unknown-world-ref']);
  const ok = run([draft('想去面包店看看。', { uses: ['w2', 'w2'] })]);
  assert.deepEqual(ok.records[0].entries[0].uses, ['w2']);
});

test('an entry about the screen that hangs on no real block of that day is dropped', () => {
  const result = run([draft('哼歌。', { block: 's0900' }), draft('哼歌了。', { block: '' }), draft('哼歌了呢。', { block: 'u0000' }), draft('哼歌啦。', { block: '2026-12-09/s1405' })]);
  assert.deepEqual(reasons(result), ['no-real-block', 'no-real-block', 'no-real-block', 'no-real-block']);
});

test('away entries need a real unseen block; her own words in a chat may hang on nothing, but not on a block that is not there', () => {
  assert.deepEqual(reasons(run([draft('去面包店买了点心。', { block: 'u0000' })], { source: 'return' })), []);
  assert.deepEqual(reasons(run([draft('去面包店买了点心。', { block: 's1405' })], { source: 'return' })), ['no-real-block']);
  assert.deepEqual(reasons(run([draft('昨晚梦见了河边。', { block: '' })], { source: 'chat' })), []);
  assert.deepEqual(reasons(run([draft('昨晚梦见了河边。', { block: 'u9999' })], { source: 'chat' })), ['no-real-block']);
});

test('an away entry cut by date routes to the day record it names', () => {
  const nine = { ...emptyRecord('2026-12-09', [{ kind: 'unseen', id: 'u2210', from: at('2026-12-09', '22:10'), to: at('2026-12-10', '00:00'), reason: 'sleep' }]) };
  const result = acceptEntries({ records: [nine, day()], world: world(), drafts: [{ text: '早早睡下了。', block: '2026-12-09/u2210' }, { text: '醒得很早。', block: 'u0000' }], source: 'return', context: ctx(), defaultDate: '2026-12-10' });
  assert.deepEqual(result.kept.map(k => [k.date, k.entry.block]), [['2026-12-09', 'u2210'], ['2026-12-10', 'u0000']]);
  assert.deepEqual(splitBlockRef('2026-12-09/u2210', 'x'), { date: '2026-12-09', id: 'u2210' });
  assert.deepEqual(splitBlockRef('u2210', '2026-12-10'), { date: '2026-12-10', id: 'u2210' });
});

test('a day brings at most one new place or someone new; the second one drops the whole entry', () => {
  const adds = (name: string) => ({ kind: 'place' as const, name, note: '新开的店' });
  const result = run([draft('发现了一家新的茶馆。', { block: 'u0000', adds: adds('茶馆') }), draft('又发现了一家书店。', { block: 'u0000', adds: adds('书店') })], { source: 'return' });
  assert.deepEqual(reasons(result), ['too-many-adds']);
  assert.equal(result.world.items.filter(i => i.by === 'her').length, 1);
  assert.deepEqual(result.records[0].entries[0].uses.slice(-1), [result.world.items.at(-1)!.id]);
  // Next day (a new record) she may add one again.
  const next = acceptEntries({ records: [emptyRecord('2026-12-11', [{ ...AWAY, id: 'u0000' }])], world: result.world, drafts: [{ text: '路过了一家书店。', block: 'u0000', adds: adds('书店') }], source: 'return', context: ctx(), defaultDate: '2026-12-11' });
  assert.deepEqual(next.dropped, []);
});

test('a new item that is not valid, or has a name already on the page, drops the entry; on the screen she adds nothing', () => {
  const place = (name: string) => ({ kind: 'place' as const, name, note: '' });
  assert.deepEqual(reasons(run([draft('去了面包店。', { block: 'u0000', adds: place('面包店') })], { source: 'return' })), ['bad-add']);
  assert.deepEqual(reasons(run([draft('去了一个地方。', { block: 'u0000', adds: place('名'.repeat(30)) })], { source: 'return' })), ['bad-add']);
  assert.deepEqual(reasons(run([draft('哼歌的时候发现了一家店。', { adds: place('新店') })])), ['bad-add']);
  assert.deepEqual(reasons(run([draft('喵呜，遇见一家店。', { block: 'u0000', adds: place('新店') })], { source: 'return' })), ['banned-phrase']);
  // The NAME of the new place holds the card's forbidden expression (the entry's own text does not): dropped, and nothing reaches her world page.
  for (const name of ['喵呜小店', '喵 呜小店']) {
    const named = run([draft('遇见了一家店。', { block: 'u0000', adds: place(name) })], { source: 'return' });
    assert.deepEqual(reasons(named), ['banned-phrase'], name);
    assert.ok(!named.world.items.some(item => item.name.includes('小店')), name);
  }
  assert.deepEqual(reasons(run([draft('遇见了一家店。', { block: 'u0000', adds: place('转角小店') })], { source: 'return' })), [], 'a name without it is added');
});

test('the day has its caps: screen entries, all entries, entries marked to keep, and the call limit', () => {
  const many = Array.from({ length: HER_DAY_KNOBS.day.seenPerDay + 2 }, (_, i) => draft(`哼了第${'一二三四五六七八九十'[i]}首歌。`));
  const result = run(many);
  assert.equal(result.kept.length, HER_DAY_KNOBS.day.seenPerDay);
  assert.deepEqual(new Set(reasons(result)), new Set(['too-many']));
  const keeps = run(Array.from({ length: 5 }, (_, i) => draft(`第${'一二三四五'[i]}件小事。`, { keep: true })), { source: 'chat' });
  assert.equal(keeps.records[0].entries.filter(e => e.keep).length, HER_DAY_KNOBS.day.keepPerDay);
  const limited = run([draft('一件小事。'), draft('另一件小事。')], { limit: 1 });
  assert.deepEqual(reasons(limited), ['over-limit']);
});

test('textProblem works on the text alone and does not touch what it is given', () => {
  const page = world();
  const before = JSON.stringify(page);
  assert.equal(textProblem('哼歌', ctx(), page), null);
  assert.equal(textProblem('', ctx(), page), 'empty');
  assert.equal(JSON.stringify(page), before);
});

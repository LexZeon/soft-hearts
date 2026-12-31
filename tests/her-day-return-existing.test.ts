// 她的一天 (I-287 step 1h): coming back to a stretch that already has entries on it (a line she said in a chat about the time she was off screen, or any other way).
// The call lists them under their piece as material and asks only for what the plan wants beyond them; when nothing is left the stretch counts as written about.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import type { LastStop } from '../shared/foundation/app-session';
import { createInnerLoopSource } from '../electron/memory/her-day/inner-loop-source';
import { returnPrompt, joinPrompt } from '../shared/memory/her-day/prompts';
import { entriesWanted, existingForPlan, type ReturnExisting } from '../shared/memory/her-day/return-existing';
import { planReturn } from '../shared/memory/her-day/timeline';
import type { HerDayEntry, HerDayLanguage, HerDayRecord, UnseenSpan } from '../shared/memory/her-day/types';
import { FIRST, HOUR, makeWorld, stamp, type World } from './her-day-host-support';
import { at, calendar, emptyRecord, FEELING_WORDS, ORDER_WORDS_EN, ORDER_WORDS_ZH, world as page } from './her-day-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const GAP: UnseenSpan = { from: at('2026-12-09', '22:10'), to: at('2026-12-10', '07:30'), reason: 'sleep' };
const plan = planReturn(GAP, calendar);
const [first, second] = plan.pieces;

const entry = (id: string, block: string, text: string): HerDayEntry => ({ id, block, at: 0, text, source: 'chat', keep: false, tell: 'private', uses: [] });
const record = (date: string, entries: HerDayEntry[]): HerDayRecord => ({ ...emptyRecord(date, []), entries });

test('existingForPlan lists what hangs on each piece, in order, and leaves the other pieces and other blocks out', () => {
  const records = [record(first.date, [entry('e1', first.block.id, '先在窗边睡着了。'), entry('e2', 'u0900', '别的块'), entry('e3', first.block.id, '梦见了河。')]), record(second.date, [])];
  assert.deepEqual(existingForPlan(plan, records), [{ date: first.date, block: first.block.id, entries: [{ id: 'e1', text: '先在窗边睡着了。' }, { id: 'e3', text: '梦见了河。' }] }]);
  assert.deepEqual(existingForPlan(plan, []), []);
});

test('the number still wanted is the plan\'s count less what is there, never below 0', () => {
  const some: ReturnExisting[] = [{ date: first.date, block: first.block.id, entries: [{ id: 'e1', text: 'a' }] }];
  assert.equal(plan.count, HER_DAY_KNOBS.away.countNight);
  assert.equal(entriesWanted(plan, []), plan.count);
  assert.equal(entriesWanted(plan, some), plan.count - 1);
  const many: ReturnExisting[] = [{ date: first.date, block: first.block.id, entries: [{ id: 'e1', text: 'a' }, { id: 'e2', text: 'b' }] }, { date: second.date, block: second.block.id, entries: [{ id: 'e3', text: 'c' }] }];
  assert.equal(entriesWanted(plan, many), 0);
});

const CASES: Record<HerDayLanguage, { have: string[]; list: RegExp }> = {
  'zh-CN': { have: ['先在窗边睡着了。', '梦见了河。'], list: /已经写下的：「先在窗边睡着了。」；「梦见了河。」/ },
  en: { have: ['Fell asleep by the window.', 'Dreamed about the river.'], list: /already written: "Fell asleep by the window\."; "Dreamed about the river\."/ },
};
for (const language of ['zh-CN', 'en'] as const) {
  test(`the return prompt (${language}) shows the entries already written under their piece, as material, and asks for the rest`, () => {
    const { have, list } = CASES[language];
    const existing: ReturnExisting[] = [{ date: first.date, block: first.block.id, entries: have.map((text, i) => ({ id: `e${i + 1}`, text })) }];
    const base = { language, gap: GAP, calendar, next: [], world: page() };
    const without = joinPrompt(returnPrompt({ ...base, plan }));
    assert.equal(joinPrompt(returnPrompt({ ...base, plan, existing: [] })), without, 'no entries: the text is what it was');
    const text = joinPrompt(returnPrompt({ ...base, plan: { ...plan, count: 1 }, existing }));
    assert.match(text, list);
    const lines = text.split('\n'), at1 = lines.findIndex(line => line.startsWith(`- ${first.date}/${first.block.id}`));
    assert.match(lines[at1 + 1], list, 'right under its piece');
    assert.ok(lines[at1 + 2].startsWith(`- ${second.date}/`), 'and nothing under the other piece');
    assert.match(text, language === 'en' ? /at least 1 and at most 1/ : /最多 1 条/);
    assert.doesNotMatch(text, ORDER_WORDS_ZH); assert.doesNotMatch(text, ORDER_WORDS_EN); assert.doesNotMatch(text, FEELING_WORDS);
  });
}

test('what is shown is bounded: the latest few, each as long as an entry may be', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `e${i + 1}`, text: `第${i + 1}条` }));
  const existing: ReturnExisting[] = [{ date: first.date, block: first.block.id, entries: [...many, { id: 'e13', text: '很'.repeat(300) }] }];
  const text = joinPrompt(returnPrompt({ language: 'zh-CN', gap: GAP, plan, calendar, next: [], world: page(), existing }));
  const shown = (/已经写下的：(.*)/u.exec(text)?.[1] ?? '').split('；');
  assert.equal(shown.length, HER_DAY_KNOBS.away.maxReturnEntries);
  assert.ok(!text.includes('第1条」'), 'the oldest are left out');
  assert.ok(shown.at(-1)!.includes('很'.repeat(HER_DAY_KNOBS.entry.charsZh - 1) + '…'));
  assert.ok(!text.includes('很'.repeat(HER_DAY_KNOBS.entry.charsZh + 1)));
});

/** The app was closed from 23:10 to 08:20; now it is 08:30 the next day. Her world page is there. */
async function overnight(): Promise<{ w: World; gapTo: number }> {
  const stop: LastStop = { at: stamp('2026-12-09', '23:10'), closedMs: 9 * HOUR + 10 * 60_000, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
  const w = makeWorld({ start: stamp('2026-12-10', '08:30'), knobs: ON });
  w.state.lastStop = stop;
  w.tickAt(stamp('2026-12-10', '08:30'));
  await w.host.saveGeneratedWorld(FIRST, page());
  return { w, gapTo: stop.at + stop.closedMs };
}
const BLOCK_A = '2026-12-09/u2310', BLOCK_B = '2026-12-10/u0000';
const said = (w: World, block: string, text: string) => w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ block, text }] });

test('the host\'s view carries the entries already on each stretch; with none it carries none', async () => {
  const { w } = await overnight();
  try {
    const empty = await w.host.returnView(FIRST);
    assert.deepEqual(empty?.items.map(item => item.existing), [[]]);
    assert.equal((await said(w, BLOCK_A, '半夜醒了一下，听见雨声。')).kept.length, 1);
    const view = await w.host.returnView(FIRST);
    assert.deepEqual(view?.items[0].existing.map(e => [e.date, e.block, e.entries.map(x => x.text)]), [['2026-12-09', 'u2310', ['半夜醒了一下，听见雨声。']]]);
  } finally { w.cleanup(); }
});

test('the inner loop\'s call: shows the entry under its piece, asks only for the rest, and takes no more than that', async () => {
  const { w } = await overnight();
  try {
    await w.host.returnView(FIRST);
    assert.equal((await said(w, BLOCK_A, '半夜醒了一下，听见雨声。')).kept.length, 1);
    const call = await createInnerLoopSource(w.host).begin(FIRST);
    assert.ok(call, 'one more is wanted (2 planned, 1 there)');
    assert.match(call!.text, /已经写下的：「半夜醒了一下，听见雨声。」/);
    assert.match(call!.text, /最多 1 条/);
    await call!.settle({ hasAway: true, away: [{ block: BLOCK_B, text: '清早把窗打开，透了透气。' }, { block: BLOCK_B, text: '又煮了一壶茶。' }] });
    const kept = w.host.core.store.days(FIRST).flatMap(day => day.entries);
    assert.equal(kept.filter(e => e.source === 'return').length, 1, 'the plan\'s total is two, one was there already');
    assert.equal(kept.length, 2);
    assert.equal(await w.host.returnView(FIRST), null, 'and the stretch is written about');
  } finally { w.cleanup(); }
});

test('when the plan\'s entries are already there the stretch is not asked about, and the pointer goes on', async () => {
  const { w, gapTo } = await overnight();
  try {
    await w.host.returnView(FIRST);
    assert.equal((await said(w, BLOCK_A, '半夜醒了一下，听见雨声。')).kept.length, 1);
    assert.equal((await said(w, BLOCK_B, '天亮前又睡着了。')).kept.length, 1);
    assert.equal((w.host.core.ledger(FIRST).writtenUntil ?? 0) < gapTo, true, 'not moved yet');
    const source = createInnerLoopSource(w.host);
    assert.equal(await source.begin(FIRST), null, 'nothing left to ask');
    assert.equal((w.host.core.ledger(FIRST).writtenUntil ?? 0) >= gapTo, true, 'it counts as written about');
    assert.equal(await w.host.returnView(FIRST), null);
    assert.equal(w.host.core.store.days(FIRST).flatMap(day => day.entries).length, 2, 'nothing was added');
  } finally { w.cleanup(); }
});

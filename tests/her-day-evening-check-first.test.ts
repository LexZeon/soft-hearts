// 她的一天 (I-287 step 1j, R5): the evening wrap-up is checked first and cut after. An invented entry id, or a plan for tomorrow that the text checks drop,
// never takes the place of one that passes. Through the real path: the diary's answer is taken apart and settled by the evening source
// (electron/memory/her-day/evening-source.ts), read by readEvening and saved by the host (entries.ts saveEvening).
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { createDiaryEvening } from '../electron/memory/her-day/evening-source';
import { FIRST, makeWorld, settle, stamp, type World } from './her-day-host-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const DAY = '2026-12-10';

/** A day with five entries (e1..e5) and nothing kept or planned yet; the card forbids one phrase. */
async function day(): Promise<World> {
  const w = makeWorld({ start: stamp(DAY, '09:00'), knobs: ON });
  w.state.card = { ...w.state.card, bannedPhrases: ['禁用的话'] };
  w.tickAt(stamp(DAY, '09:00'));
  await w.host.core.ensureDays(FIRST, [stamp(DAY, '09:00')], stamp(DAY, '09:00'));
  w.state.now = stamp(DAY, '20:00');
  const texts = ['早上把窗台的花浇了。', '下午在窗边哼了会儿歌。', '傍晚去河边走了一圈。', '晚饭煮了一锅汤。', '睡前把书看完了。'];
  const saved = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: texts.map(text => ({ text })) });
  assert.equal(saved.kept.length, 5, 'fixture: five entries');
  await settle(w);
  return w;
}

/** The diary's answer with this "evening", taken apart and settled the way the diary writer does it. */
async function answer(w: World, evening: unknown): Promise<{ next: string[]; kept: string[] }> {
  const extra = createDiaryEvening(w.host).extra(FIRST, DAY);
  assert.ok(extra, 'fixture: the day is asked about');
  extra.split(JSON.stringify({ entry: '今天过得很平常。', evening }));
  await extra.settle();
  await settle(w);
  const record = w.host.core.store.day(FIRST, DAY)!;
  return { next: record.next, kept: record.entries.filter(entry => entry.keep).map(entry => entry.id) };
}

test('ids the day does not have do not take the places of the ones it has', async () => {
  assert.equal(HER_DAY_KNOBS.day.keepPerDay, 3, 'the test is written for three a day');
  const w = await day();
  try {
    const ids = w.host.core.store.day(FIRST, DAY)!.entries.map(entry => entry.id);
    assert.deepEqual(ids, ['e1', 'e2', 'e3', 'e4', 'e5']);
    assert.deepEqual((await answer(w, { keep: ['e97', 'e98', 'e99', 'e2', 'e4'] })).kept, ['e2', 'e4'], 'three invented first: the two real ones are kept');
  } finally { w.cleanup(); }
});

test('what is not shaped like an id at all does not crowd out a real one either, however many there are', async () => {
  const w = await day();
  try {
    const noise = Array.from({ length: 40 }, (_, i) => `第${i}条`);
    assert.deepEqual((await answer(w, { keep: [...noise, 'e3'] })).kept, ['e3']);
  } finally { w.cleanup(); }
});

test('plans the text checks drop do not take the places of the ones that pass; the day\'s count is applied after', async () => {
  assert.equal(HER_DAY_KNOBS.day.nextItems, 3, 'the test is written for three plans');
  const w = await day();
  try {
    const next = ['把禁用的话写进计划', '再说一遍禁用的话', '禁用的话第三次', '明天烤一炉面包', '去河边看水鸟', '把信寄出去', '第四件不会留下'];
    assert.deepEqual((await answer(w, { next })).next, ['明天烤一炉面包', '去河边看水鸟', '把信寄出去']);
  } finally { w.cleanup(); }
});

test('an answer cannot be made huge: only a loose number of each is read (a really huge one is not even taken apart: evening-split.ts)', async () => {
  const w = await day();
  try {
    const next = Array.from({ length: 100 }, (_, i) => `计划${i}`);
    const keep = Array.from({ length: 100 }, (_, i) => `e${i + 100}`);
    const saved = await answer(w, { next, keep: [...keep, 'e1'] });
    assert.deepEqual(saved.next, ['计划0', '计划1', '计划2']);
    assert.deepEqual(saved.kept, [], 'the real id came after the loose bound: not read');
  } finally { w.cleanup(); }
});

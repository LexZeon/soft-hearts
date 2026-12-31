// 她的一天 (I-287 step 1b, second batch): what the host's answers say when the disk does not take a write. One rule: memory keeps, the disk follows, the answer speaks of
// the disk. A caller must not be told "saved" for what is not on the disk, and must not be told "not saved" for what is held and will be written (it would ask the model
// again). The table of every method is in electron/memory/her-day/README.md.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { rename } from 'node:fs/promises';
import { HerDayStore } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { serializeWorld } from '../shared/memory/her-day/storage';
import type { HerWorldPage } from '../shared/memory/her-day/types';
import { FIRST, MIN, makeWorld, settle, stamp, type World } from './her-day-host-support';

const T0 = stamp('2026-12-10', '09:00');
/** A world whose disk can be made to refuse (its renames throw while `fail.on`). */
function failing(start = T0) {
  const fail = { on: false };
  const w = makeWorld({ start, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
    if (fail.on) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    return rename(...args);
  }) as typeof rename } });
  return { w, fail };
}
const fresh = (w: World) => new HerDayStore(w.dir, { recording: () => true });
const worldFile = (w: World) => path.join(w.dir, 'her-day', `${characterKey(FIRST)}.world.json`);
const page = (items: HerWorldPage['items']): HerWorldPage => ({ items });
const place = (id: string, name: string, by: 'card' | 'you' | 'her' = 'card') => ({ id, kind: 'place' as const, name, note: '', added: '2026-12-10', by });

test('markReturnWritten says true only when the pointer is on the disk; a failed write keeps it in memory and the next write carries it', async () => {
  const { w, fail } = failing();
  try {
    w.tickAt(T0);
    await settle(w);
    assert.ok(w.files().some(file => file.endsWith('.ledger.json')), 'fixture: a ledger was written');
    assert.equal(fresh(w).ledger(FIRST).writtenUntil, null);

    fail.on = true;
    w.state.now = T0 + 59 * MIN;
    assert.equal(await w.host.markReturnWritten(FIRST, T0 + 60 * MIN), false, 'the disk did not take it: not true');
    assert.equal(w.host.core.ledger(FIRST).writtenUntil, T0 + 59 * MIN, 'in memory the pointer has moved (to now: never past now)');
    assert.equal(fresh(w).ledger(FIRST).writtenUntil, null, 'fixture: the disk still has the old one');
    fail.on = false;

    w.state.now = T0 + 62 * MIN;
    assert.equal(await w.host.markReturnWritten(FIRST, T0 + 61 * MIN), true, 'a later ask whose write succeeds is true');
    await settle(w);
    assert.equal(fresh(w).ledger(FIRST).writtenUntil, T0 + 61 * MIN);
    assert.equal(await w.host.markReturnWritten(FIRST, T0 + 30 * MIN), false, 'never back: the pointer did not move');
  } finally { w.cleanup(); }
});

test('markReturnWritten with her ledger unwritable (a newer app\'s file) is false and the file stays as it is', async () => {
  const w = makeWorld({ start: T0 });
  try {
    mkdirSync(path.join(w.dir, 'her-day'), { recursive: true });
    const file = path.join(w.dir, 'her-day', `${characterKey(FIRST)}.ledger.json`);
    writeFileSync(file, JSON.stringify({ v: 99, writtenUntil: 5 }));
    w.tickAt(T0);
    w.state.now = T0 + 10 * MIN;
    assert.equal(await w.host.markReturnWritten(FIRST, T0 + 5 * MIN), false);
    assert.equal(w.read(`${characterKey(FIRST)}.ledger.json`), JSON.stringify({ v: 99, writtenUntil: 5 }));
  } finally { w.cleanup(); }
});

test('accept: on a disk that takes the write, stored is true and the entries are on it', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0);
    const out = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '窗外有一只鸟，歇了一会儿。' }] });
    assert.equal(out.kept.length, 1);
    assert.equal(out.stored, true);
    assert.equal(out.refused, undefined);
    assert.equal(fresh(w).day(FIRST, '2026-12-10')?.entries.length, 1);
    assert.equal(w.state.journal.at(-1)?.unsaved, undefined, 'the journal line has no "unsaved" when nothing was');
  } finally { w.cleanup(); }
});

test('accept: a disk that does not take the write is not a refusal: the entries are kept, stored is false, a second try finds them as duplicates, and the next write carries them', async () => {
  const { w, fail } = failing();
  try {
    w.tickAt(T0);
    await settle(w);
    fail.on = true;
    const draft = { text: '窗外有一只鸟，歇了一会儿。' };
    const out = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [draft] });
    assert.equal(out.refused, undefined, 'a failed disk is not a refusal');
    assert.equal(out.kept.length, 1, 'she wrote it and it was taken in');
    assert.equal(out.stored, false, 'but it is not on the disk');
    assert.equal(w.state.journal.at(-1)?.kept, 1);
    assert.equal(w.state.journal.at(-1)?.unsaved, 1, 'the journal counts it as kept and as not on the disk (numbers only)');
    assert.equal(fresh(w).day(FIRST, '2026-12-10')?.entries.length ?? 0, 0, 'fixture: the disk has none');
    assert.equal(w.host.core.store.day(FIRST, '2026-12-10')?.entries.length, 1, 'memory has it');
    const again = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [draft] });
    assert.deepEqual(again.kept, []);
    assert.deepEqual(again.dropped.map(item => item.reason), ['duplicate'], 'asking again would only find it already there');
    fail.on = false;
    const next = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '后来又看见了一只猫。' }] });
    assert.equal(next.stored, true);
    assert.deepEqual(fresh(w).day(FIRST, '2026-12-10')?.entries.map(entry => entry.text), ['窗外有一只鸟，歇了一会儿。', '后来又看见了一只猫。'], 'the next write that succeeded carried the held entry');
  } finally { w.cleanup(); }
});

test('accept: a days file that cannot be written (a newer app\'s lines) is refused as "blocked" and nothing is held or written', async () => {
  const w = makeWorld({ start: T0 });
  try {
    mkdirSync(path.join(w.dir, 'her-day'), { recursive: true });
    const file = path.join(w.dir, 'her-day', `${characterKey(FIRST)}.jsonl`);
    const text = `${JSON.stringify({ v: 99, date: '2026-12-09', anything: 'later' })}\n`;
    writeFileSync(file, text);
    w.tickAt(T0);
    const out = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '窗外有一只鸟，歇了一会儿。' }] });
    assert.equal(out.refused, 'blocked');
    assert.deepEqual(out.kept, []);
    assert.equal(w.read(`${characterKey(FIRST)}.jsonl`), text);
    assert.deepEqual(w.host.core.store.days(FIRST), []);
  } finally { w.cleanup(); }
});

test('accept: switched off, or a character with no card here, is refused as before', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0);
    w.state.exists.delete(FIRST);
    assert.equal((await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '窗外有一只鸟。' }] })).refused, 'no-card');
    w.state.exists.add(FIRST);
    w.state.recording = false;
    assert.equal((await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '窗外有一只鸟。' }] })).refused, 'off');
  } finally { w.cleanup(); }
});

test('accept keeps the language of the card, whichever it is: a Chinese card drops English lines, an English card drops Chinese ones', async () => {
  for (const [language, right, wrong] of [['zh-CN', '窗外有一只鸟，歇了一会儿。', 'A bird sat by the window.'], ['en', 'A bird sat by the window.', '窗外有一只鸟，歇了一会儿。']] as const) {
    const w = makeWorld({ start: T0 });
    try {
      w.state.card = { language, bannedPhrases: [], text: language === 'en' ? 'An ordinary character.' : '一个普通的角色。' };
      w.tickAt(T0);
      const out = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: wrong }, { text: right }] });
      assert.deepEqual(out.kept.map(item => item.entry.text), [right], language);
      assert.deepEqual(out.dropped.map(item => item.reason), ['wrong-language'], language);
    } finally { w.cleanup(); }
  }
});

test('returnView goes on with days the disk did not take (they are held), and asks nothing twice', async () => {
  const stop = { at: stamp('2026-12-09', '23:10'), closedMs: 9 * 60 * MIN + 20 * MIN, exact: true, cause: 'tray' as const, characterId: FIRST, clockBack: false };
  const { w, fail } = failing(stamp('2026-12-10', '08:30'));
  try {
    w.state.lastStop = stop;
    fail.on = true; // from the start: the days the plan needs are made while the disk takes nothing
    w.tickAt(stamp('2026-12-10', '08:30')); w.tickAt(stamp('2026-12-10', '08:30') + 1000);
    await settle(w);
    const view = await w.host.returnView(FIRST);
    assert.ok(view, 'the days are held in memory: the view is made from them');
    assert.equal(fresh(w).days(FIRST).length, 0, 'fixture: the disk has none of them');
    const out = await w.host.accept({ characterId: FIRST, source: 'return', drafts: [{ text: '那一晚她睡得很安稳。', block: `${view!.items[0].plan.pieces[0].date}/${view!.items[0].plan.pieces[0].block.id}` }] });
    assert.equal(out.kept.length, 1, 'her entry hangs on the held block');
    assert.equal(out.stored, false);
    fail.on = false;
    const next = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '早上醒来，窗外有一只鸟。' }] });
    assert.equal(next.stored, true);
    assert.equal(await w.host.markReturnWritten(FIRST, view!.items[0].gap.to), true);
    await settle(w);
    assert.equal(fresh(w).days(FIRST).some(day => day.entries.some(entry => entry.source === 'return')), true, 'the next write that succeeded carried the held days and her earlier entry');
  } finally { w.cleanup(); }
});

test('saveEvening: stored, kept (held, not on the disk), and the refusals', async () => {
  const { w, fail } = failing();
  try {
    w.tickAt(T0);
    await w.host.core.ensureDays(FIRST, [T0], T0);
    await settle(w);
    const answer = { next: ['明天去河边'], keep: [] };
    assert.deepEqual(await w.host.saveEvening(FIRST, '2026-12-03', answer), { ok: false, why: 'no-day' });
    assert.deepEqual(await w.host.saveEvening(FIRST, '2026-12-10', answer), { ok: true, value: undefined, stored: true });
    assert.deepEqual(fresh(w).day(FIRST, '2026-12-10')?.next, ['明天去河边']);
    fail.on = true;
    assert.deepEqual(await w.host.saveEvening(FIRST, '2026-12-10', { next: ['明天去集市'], keep: [] }), { ok: true, value: undefined, stored: false });
    assert.deepEqual(fresh(w).day(FIRST, '2026-12-10')?.next, ['明天去河边'], 'the disk has the old one');
    assert.deepEqual(w.host.core.store.day(FIRST, '2026-12-10')?.next, ['明天去集市'], 'memory has the new one');
    fail.on = false;
    w.state.exists.delete(FIRST);
    assert.deepEqual(await w.host.saveEvening(FIRST, '2026-12-10', answer), { ok: false, why: 'no-card' });
    w.state.exists.add(FIRST);
    w.state.recording = false;
    assert.deepEqual(await w.host.saveEvening(FIRST, '2026-12-10', answer), { ok: false, why: 'off' });
  } finally { w.cleanup(); }
});

test('her world through the host: generated, edited by the user, removed; the user\'s edits and deleted numbers survive a regeneration, on the disk and read back', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0);
    const first = await w.host.saveGeneratedWorld(FIRST, page([place('w1', '面包店'), place('w2', '河边')]));
    assert.deepEqual(first, { ok: true, value: page([place('w1', '面包店'), place('w2', '河边')]), stored: true });
    const edited = await w.host.userSetWorldItem(FIRST, { id: 'w1', kind: 'place', name: '我家楼下的面包店', note: '用户改的' });
    assert.ok(edited.ok && edited.stored);
    const added = await w.host.userSetWorldItem(FIRST, { kind: 'being', name: '小满', note: '用户加的' });
    assert.ok(added.ok && added.stored);
    const newId = added.ok ? added.value.items.find(item => item.name === '小满')!.id : '';
    const removed = await w.host.userRemoveWorldItem(FIRST, 'w2');
    assert.ok(removed.ok && removed.stored);
    // The model is asked to write the page again: what the user wrote or changed stays, what the user removed stays removed.
    const again = await w.host.saveGeneratedWorld(FIRST, page([place('w1', '被模型改回去的面包店'), place('w2', '河边'), place('w9', '集市')]));
    assert.ok(again.ok && again.stored);
    await settle(w);
    const back = fresh(w).world(FIRST)!;
    const byId = new Map(back.items.map(item => [item.id, item]));
    assert.equal(byId.get('w1')?.name, '我家楼下的面包店', 'the user\'s edit is not overwritten');
    assert.equal(byId.get('w1')?.note, '用户改的');
    assert.equal(byId.get(newId)?.name, '小满', 'what the user added is still there');
    assert.equal(back.items.some(item => item.id === 'w2'), false, 'what the user removed is gone: its number is not used again');
    assert.equal(new Set(back.items.map(item => item.id)).size, back.items.length, 'every number is given once');
    assert.ok(back.items.filter(item => item.by === 'card').every(item => Number(item.id.slice(1)) > 3), 'the regenerated items are numbered after everything that was ever given');
    // The next id is never one that was given before (w1, w2, the new one).
    const next = await w.host.userSetWorldItem(FIRST, { kind: 'place', name: '新来的地方', note: '' });
    assert.ok(next.ok);
    const given = next.ok ? next.value.items.map(item => item.id) : [];
    assert.equal(new Set(given).size, given.length);
    assert.equal(given.includes('w2'), false, 'the removed number is not given again');
    assert.deepEqual(fresh(w).world(FIRST)?.items, next.ok ? next.value.items : null, 'what is on the disk is what the call returned');
  } finally { w.cleanup(); }
});

test('her world through the host: a disk that does not take it keeps the page and says stored false; refusals say why', async () => {
  const { w, fail } = failing();
  try {
    w.tickAt(T0);
    assert.deepEqual(await w.host.userRemoveWorldItem(FIRST, 'w1'), { ok: false, why: 'unchanged' }, 'no page yet');
    assert.deepEqual(await w.host.userSetWorldItem(FIRST, { kind: 'place', name: '', note: '' }), { ok: false, why: 'unchanged' }, 'an empty name');
    fail.on = true;
    const saved = await w.host.saveGeneratedWorld(FIRST, page([place('w1', '面包店')]));
    assert.deepEqual(saved, { ok: true, value: page([place('w1', '面包店')]), stored: false });
    assert.deepEqual(w.host.world(FIRST), page([place('w1', '面包店')]), 'held');
    assert.equal(fresh(w).world(FIRST), null, 'the disk has none');
    fail.on = false;
    const edit = await w.host.userSetWorldItem(FIRST, { kind: 'being', name: '小满', note: '' });
    assert.ok(edit.ok && edit.stored);
    assert.deepEqual(fresh(w).world(FIRST)?.items.map(item => item.name), ['面包店', '小满'], 'the next write that succeeded carried the page');
    w.state.recording = false;
    assert.deepEqual(await w.host.userSetWorldItem(FIRST, { kind: 'being', name: '小满二号', note: '' }), { ok: false, why: 'off' });
  } finally { w.cleanup(); }
});

test('her world: a world file that cannot be read is not written over by the host either (generated page, the user\'s edit, an entry that adds something)', async () => {
  const w = makeWorld({ start: T0 });
  try {
    mkdirSync(path.join(w.dir, 'her-day'), { recursive: true });
    const damaged = `${JSON.stringify({ v: 1, type: 'world', items: [{ id: 'nope', kind: 'moon' }] })}\n`;
    writeFileSync(worldFile(w), damaged);
    w.tickAt(T0);
    assert.equal(w.host.world(FIRST), null);
    assert.deepEqual(await w.host.saveGeneratedWorld(FIRST, page([place('w1', '面包店')])), { ok: false, why: 'blocked' });
    assert.deepEqual(await w.host.userSetWorldItem(FIRST, { kind: 'being', name: '小满', note: '用户写的' }), { ok: false, why: 'blocked' });
    assert.equal(w.read(`${characterKey(FIRST)}.world.json`), damaged, 'byte for byte');
    assert.equal(w.host.core.store.writable(FIRST), false);
    // Her own days still go to their own file.
    assert.equal((await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '窗外有一只鸟，歇了一会儿。' }] })).kept.length, 1);
    assert.equal(w.read(`${characterKey(FIRST)}.world.json`), damaged);
  } finally { w.cleanup(); }
});

test('a world page with the switch off: nothing is written to her world file (the gate covers it)', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.tickAt(T0);
    w.state.recording = false;
    assert.deepEqual(await w.host.saveGeneratedWorld(FIRST, page([place('w1', '面包店')])), { ok: false, why: 'off' });
    assert.equal(w.files().some(file => file.endsWith('.world.json')), false);
    assert.equal(serializeWorld(page([])).length > 0, true);
  } finally { w.cleanup(); }
});

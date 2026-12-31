// 她的一天 (I-287 step 1i): the user's own changes to her entries (electron/memory/her-day/user-entries.ts, store.ts putEntryBack). An edit is the user's
// words (cleaned, bounded, never her filter) and is marked as the user's; she never writes over it. A deletion leaves only a mark of where the entry was
// (its id and block, never its words): the id is not given again and she is not asked about that stretch again; the bin puts the entry back in its place.
// Every change is refused while her day is not recorded for her or her days file cannot be written. Real files in a temporary folder.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { readStore } from '../shared/memory/her-day/storage';
import type { HerDayEntry } from '../shared/memory/her-day/types';
import { HER_DAY_FOLDER } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { FIRST, HOUR, MIN, makeWorld, settle, stamp, type World } from './her-day-host-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T0 = stamp('2026-12-10', '09:00');
const DATE = '2026-12-10';
const daysFile = (w: World) => path.join(w.dir, HER_DAY_FOLDER, `${characterKey(FIRST)}.jsonl`);
const entries = (w: World) => w.host.core.store.day(FIRST, DATE)?.entries ?? [];

/** Two entries of hers in a chat today: e1 and e2. */
async function twoEntries(w: World): Promise<HerDayEntry[]> {
  w.state.life = [{ activity: 'humming', from: T0, to: T0 + 8 * HOUR }];
  w.tickAt(T0); await settle(w);
  w.state.now = T0 + 20 * MIN;
  const taken = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '在窗边哼了一会儿歌', tell: 'private' }, { text: '把杯子洗了' }] });
  assert.deepEqual(taken.kept.map(k => k.entry.id), ['e1', 'e2']);
  return entries(w);
}

test('edited text is stored once in its own profile and does not enter the journal or file-health summary', async () => {
  const first = makeWorld({ start: T0, knobs: ON });
  const second = makeWorld({ start: T0, knobs: ON });
  const marker = '紫色茶杯边有一把木匙';
  try {
    const [entry] = await twoEntries(first);
    await twoEntries(second);
    const otherBefore = second.files().map(file => [file, second.read(file)]);
    assert.ok((await first.host.editEntryText(FIRST, DATE, entry!.id, marker, entry!)).ok);
    await settle(first);
    const bytes = first.files().map(file => first.read(file)).join('\n');
    assert.equal(bytes.split(marker).length - 1, 1);
    assert.deepEqual(second.files().map(file => [file, second.read(file)]), otherBefore);
    assert.ok(first.state.journal.length > 0);
    const metadata = JSON.stringify([first.state.journal, first.host.core.store.fileStates(FIRST)]);
    assert.ok(!metadata.includes(marker));
    assert.ok(!metadata.includes(entry!.text));
  } finally { first.cleanup(); second.cleanup(); }
});

test('an edit is the user\'s words: cleaned, bounded (refused when too long, never cut), marked as the user\'s, and kept across a restart', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    const [e1] = await twoEntries(w);
    w.state.now = T0 + HOUR;
    const edited = await w.host.editEntryText(FIRST, DATE, 'e1', '  她在窗边\n哼歌，  我听见了 ', e1!);
    assert.equal(edited.ok, true);
    assert.deepEqual(entries(w)[0], { ...e1, text: '她在窗边 哼歌， 我听见了', edited: T0 + HOUR });
    assert.deepEqual(await w.host.editEntryText(FIRST, DATE, 'e1', '她在窗边 哼歌， 我听见了', entries(w)[0]!), { ok: false, why: 'unchanged' }, 'the same words');
    assert.deepEqual(await w.host.editEntryText(FIRST, DATE, 'e1', '   ', entries(w)[0]!), { ok: false, why: 'unchanged' }, 'nothing left');
    assert.deepEqual(await w.host.editEntryText(FIRST, DATE, 'e1', '字'.repeat(201), entries(w)[0]!), { ok: false, why: 'too-long' });
    assert.deepEqual(await w.host.editEntryText(FIRST, DATE, 'e1', '换一句', e1!), { ok: false, why: 'unchanged' }, 'not what the page showed any more');
    assert.deepEqual(await w.host.editEntryText(FIRST, DATE, 'e1', '她说她今天叫了我三声宝贝', entries(w)[0]!).then(r => r.ok), true, 'the user\'s words do not go through her filter');
    const again = makeWorld({ start: T0 + 2 * HOUR, directory: w.dir, knobs: ON });
    assert.equal(again.host.core.store.day(FIRST, DATE)?.entries[0]?.edited, T0 + HOUR, 'the mark is on the disk');
  } finally { w.cleanup(); }
});

test('she never writes over an edited entry: what she adds later, the time bar rebuilt, the evening wrap-up leave the user\'s words as they are', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    const [e1] = await twoEntries(w);
    await w.host.editEntryText(FIRST, DATE, 'e1', '这是我写的', e1!);
    w.state.now = T0 + 2 * HOUR;
    await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '在窗边哼了一会儿歌' }, { text: '下午睡了一觉' }] });
    w.tickAt(T0 + 3 * HOUR); await settle(w);
    await w.host.saveEvening(FIRST, DATE, { next: ['明天去河边'], keep: ['e1'] });
    const now = entries(w).find(e => e.id === 'e1')!;
    assert.equal(now.text, '这是我写的');
    assert.equal(now.edited, T0 + 20 * MIN);
    assert.ok(entries(w).some(e => e.text === '在窗边哼了一会儿歌'), 'her old words are not "a duplicate" of the user\'s');
  } finally { w.cleanup(); }
});

test('a deletion leaves a mark of where it was and nothing of its words; the id is not given again', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    const [, e2] = await twoEntries(w);
    const removed = await w.host.removeEntry(FIRST, DATE, 'e2', e2!);
    assert.deepEqual(removed, { ok: true, value: null, stored: true });
    assert.deepEqual(entries(w).map(e => e.id), ['e1']);
    const text = readFileSync(daysFile(w), 'utf8');
    assert.equal(text.includes('把杯子洗了'), false, 'not a word of it is left in her file');
    assert.deepEqual(readStore(text).days.find(d => d.date === DATE)?.removed, [{ id: 'e2', block: '' }]);
    await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '晚上看了会儿书' }] });
    assert.deepEqual(entries(w).map(e => e.id), ['e1', 'e3'], 'e2 stays the deleted one\'s');
    assert.deepEqual(await w.host.removeEntry(FIRST, DATE, 'e2', e2!), { ok: false, why: 'unchanged' }, 'already gone');
    assert.deepEqual(await w.host.removeEntry(FIRST, '2026-12-01', 'e1', null), { ok: false, why: 'no-day' });
  } finally { w.cleanup(); }
});

test('a stretch whose entry was deleted is not offered to her again, and what she writes about it is not taken', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    w.state.life = [{ activity: 'humming', from: T0, to: T0 + 30 * MIN }, { activity: 'thinking', from: T0 + 30 * MIN, to: T0 + 8 * HOUR }];
    w.tickAt(T0); w.tickAt(T0 + HOUR); await settle(w);
    const view = w.host.innerLoopView(FIRST);
    assert.ok(view?.block, 'a finished stretch is offered');
    const block = view.block.id;
    const taken = await w.host.accept({ characterId: FIRST, source: 'inner-loop', drafts: [{ text: '哼着歌发了会儿呆', block }] });
    assert.equal(taken.kept.length, 1);
    await w.host.removeEntry(FIRST, DATE, taken.kept[0]!.entry.id, taken.kept[0]!.entry);
    assert.notEqual(w.host.innerLoopView(FIRST)?.block?.id, block, 'not offered again');
    const again = await w.host.accept({ characterId: FIRST, source: 'inner-loop', drafts: [{ text: '又哼了一会儿歌', block }] });
    assert.deepEqual([again.kept.length, again.dropped.map(d => d.reason)], [0, ['duplicate']], 'not taken from her either');
  } finally { w.cleanup(); }
});

test('refused, and nothing changed, while her day is not recorded for her or her days file cannot be written', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    const [e1] = await twoEntries(w);
    const before = readFileSync(daysFile(w), 'utf8');
    await w.host.setDayEnabled(FIRST, false);
    assert.deepEqual(await w.host.removeEntry(FIRST, DATE, 'e1', e1!), { ok: false, why: 'off' });
    assert.deepEqual(await w.host.editEntryText(FIRST, DATE, 'e1', '改一改', e1!), { ok: false, why: 'off' });
    assert.deepEqual(await w.host.removeEntry(FIRST, '2026-12-01', 'e1', null), { ok: false, why: 'off' }, 'off is the answer before anything else (the page says why)');
    await w.host.setDayEnabled(FIRST, true);
    w.state.recording = false;
    assert.deepEqual(await w.host.removeEntry(FIRST, DATE, 'e1', e1!), { ok: false, why: 'off' });
    w.state.recording = true;
    assert.equal(readFileSync(daysFile(w), 'utf8'), before);
  } finally { w.cleanup(); }
  const newer = makeWorld({ start: T0, knobs: ON });
  try {
    mkdirSync(path.join(newer.dir, HER_DAY_FOLDER), { recursive: true });
    writeFileSync(daysFile(newer), `${JSON.stringify({ v: 99, type: 'day', date: DATE })}\n`);
    assert.deepEqual(await newer.host.removeEntry(FIRST, DATE, 'e1', null), { ok: false, why: 'blocked' });
  } finally { newer.cleanup(); }
});

test('the bin puts an entry back in its place and the mark goes; again is "there"; not gated by 「允许记录」; a day no longer kept keeps it in the bin', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    const [e1, e2] = await twoEntries(w);
    const before = readFileSync(daysFile(w), 'utf8');
    await w.host.removeEntry(FIRST, DATE, 'e1', e1!);
    w.state.recording = false; // the user's own undo still works
    assert.equal(await w.host.core.store.putEntryBack(FIRST, DATE, e1!), 'restored');
    assert.equal(readFileSync(daysFile(w), 'utf8'), before, 'byte for byte as before the deletion');
    assert.equal(await w.host.core.store.putEntryBack(FIRST, DATE, e1!), 'there');
    await assert.rejects(w.host.core.store.putEntryBack(FIRST, '2026-11-01', e2!), /不在了/);
  } finally { w.cleanup(); }
});

test('undoing one deletion keeps the other entry deleted, including its restart marker', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    const [first, second] = await twoEntries(w);
    assert.ok((await w.host.removeEntry(FIRST, DATE, first!.id, first!)).ok);
    assert.ok((await w.host.removeEntry(FIRST, DATE, second!.id, second!)).ok);
    assert.equal(await w.host.core.store.putEntryBack(FIRST, DATE, first!), 'restored');
    const reopened = makeWorld({ start: T0, directory: w.dir, knobs: ON });
    const day = reopened.host.core.store.day(FIRST, DATE)!;
    assert.deepEqual(day.entries, [first]);
    assert.deepEqual(day.removed, [{ id: second!.id, block: second!.block }]);
  } finally { w.cleanup(); }
});

test('a same-id item edited on the page is not reported as an identical restored copy', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    const [original] = await twoEntries(w);
    assert.ok((await w.host.editEntryText(FIRST, DATE, original!.id, '我改过的笔记', original!)).ok);
    const before = readFileSync(daysFile(w));
    await assert.rejects(w.host.core.store.putEntryBack(FIRST, DATE, original!), /还留着/);
    assert.deepEqual(readFileSync(daysFile(w)), before);
  } finally { w.cleanup(); }
});

test('putting back waits for her other changes and they for it: an entry she adds at the same moment and the one found back are both kept', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    const [e1] = await twoEntries(w);
    await w.host.removeEntry(FIRST, DATE, 'e1', e1!);
    const [taken, back] = await Promise.all([
      w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '傍晚出去走了走' }] }),
      w.host.core.store.putEntryBack(FIRST, DATE, e1!),
    ]);
    assert.equal(taken.kept.length, 1); assert.equal(back, 'restored');
    assert.deepEqual(entries(w).map(e => e.id), ['e1', 'e2', 'e3']);
    const again = makeWorld({ start: T0 + HOUR, directory: w.dir, knobs: ON });
    assert.deepEqual(again.host.core.store.day(FIRST, DATE)?.entries.map(e => e.id), ['e1', 'e2', 'e3'], 'and on the disk');
  } finally { w.cleanup(); }
});

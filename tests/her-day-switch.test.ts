// 她的一天 (I-287 step 1i): each character's own switch of 「她的一天」 (electron/memory/her-day/switch.ts). On by default and kept across restarts; off, for
// that character the host does what it does with 「允许记录」 off (nothing recorded, held, written, said), the others go on; the stretch she is off is a hole
// in her time bar (from the moment she went off, or earlier when what was waiting could not be written), across restarts, and nothing is written into it
// afterwards. The shared gate stays the outermost layer. Real files in a temporary folder; every outside thing is a fake (tests/her-day-host-support.ts).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import type { Span } from '../shared/memory/her-day/types';
import { HER_DAY_FOLDER } from '../electron/memory/her-day/store';
import { herDaySources } from '../electron/memory/her-day/wiring';
import { WorldWriter } from '../electron/memory/her-day/world-writer';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { FIRST, HOUR, MIN, SECOND, flip, makeWorld, settle, stamp, type World } from './her-day-host-support';
import { WORLD_JSON, world as worldPage } from './her-day-support';

const T0 = stamp('2026-12-10', '09:00');
const DATE = '2026-12-10';
const m = (ms: number) => (ms - T0) / MIN;
const spans = (list: readonly Span[]) => list.map(s => [m(s.from), m(s.to)]);
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-switch-'));
const settingsFile = (dir: string, id = FIRST) => path.join(dir, HER_DAY_FOLDER, `${characterKey(id)}.settings.json`);
const ledgerFile = (dir: string, id = FIRST) => path.join(dir, HER_DAY_FOLDER, `${characterKey(id)}.ledger.json`);
const bytes = (file: string) => { try { return readFileSync(file).toString('base64'); } catch { return null; } };

/** A morning seen from 09:00, written to the disk. */
async function seenMorning(w: World): Promise<void> {
  w.state.life = [{ activity: 'humming', from: T0, to: T0 + 8 * HOUR }];
  w.tickAt(T0); await settle(w);
}

test('on by default; off is kept across a restart; the switch has a file of its own beside hers', async () => {
  const dir = temp();
  const w = makeWorld({ start: T0, directory: dir });
  try {
    assert.deepEqual(w.host.daySwitch(FIRST), { on: true, since: null }, 'no file: on');
    await seenMorning(w);
    const off = await w.host.setDayEnabled(FIRST, false);
    assert.deepEqual(off, { ok: true, value: { on: false, since: T0 }, stored: true });
    assert.deepEqual(await w.host.setDayEnabled(FIRST, false), { ok: false, why: 'unchanged' });
    assert.ok(w.files().includes(`${characterKey(FIRST)}.settings.json`));
    const again = makeWorld({ start: T0 + HOUR, directory: dir });
    assert.equal(again.host.daySwitch(FIRST).on, false, 'a restart still has her off');
    assert.equal(again.host.daySwitch(SECOND).on, true, 'the other character is not touched');
  } finally { w.cleanup(); }
});

test('off: nothing of hers is recorded, written, shown or taken in, while the other character goes on as before', async () => {
  const w = makeWorld({ start: T0 });
  try {
    await seenMorning(w);
    w.state.current = SECOND; w.tickAt(T0 + 10 * MIN); w.state.current = FIRST; w.tickAt(T0 + 20 * MIN); await settle(w);
    assert.equal((await w.host.setDayEnabled(FIRST, false)).ok, true);
    const before = { ledger: bytes(ledgerFile(w.dir)), files: w.files() };
    // A morning of things that would be recorded: hidden, shown, a chat, a pat, a change of character and back.
    w.state.onScreen = false; w.tickAt(T0 + 30 * MIN);
    w.host.noteInteraction(FIRST, 'chat', T0 + 31 * MIN);
    w.state.onScreen = true; w.tickAt(T0 + 40 * MIN);
    w.host.noteInteraction(SECOND, 'pat', T0 + 41 * MIN);
    w.state.current = SECOND; w.tickAt(T0 + 50 * MIN); w.state.current = FIRST; w.tickAt(T0 + 60 * MIN);
    w.tickAt(T0 + 3 * HOUR); await settle(w);
    assert.equal(bytes(ledgerFile(w.dir)), before.ledger, 'her ledger: not one byte');
    assert.deepEqual(w.files().filter(f => f.startsWith(characterKey(FIRST))), before.files.filter(f => f.startsWith(characterKey(FIRST))), 'no new file of hers');
    assert.equal(w.host.core.isDirty(FIRST), false, 'nothing of hers held either');
    assert.equal(w.host.innerLoopView(FIRST), null);
    assert.equal(await w.host.returnView(FIRST), null);
    assert.equal(w.host.chatLines({ characterId: FIRST, userText: '今天怎么样' }), '');
    assert.equal(await w.host.markReturnWritten(FIRST, T0 + HOUR), false);
    assert.equal((await w.host.accept({ characterId: FIRST, source: 'inner-loop', drafts: [{ text: '在窗边哼歌', block: 's0900' }] })).refused, 'off');
    assert.deepEqual(await w.host.saveEvening(FIRST, DATE, { next: ['去河边'], keep: [] }), { ok: false, why: 'off' });
    assert.deepEqual(await w.host.saveGeneratedWorld(FIRST, worldPage()), { ok: false, why: 'off' });
    assert.deepEqual(await w.host.userSetWorldItem(FIRST, { kind: 'like', name: '下雨天', note: '' }), { ok: false, why: 'off' });
    const sources = herDaySources(w.host);
    assert.equal(await sources.innerLoop.begin(FIRST), null, 'the inner loop\'s call carries nothing of her day');
    assert.equal(sources.diary.extra(FIRST, DATE), null, 'nor the diary\'s');
    // The other character: recorded as before (she was shown at 50 minutes and her pat was taken).
    const other = w.host.core.store.ledger(SECOND);
    assert.ok(other.interactions.some(i => i.kind === 'pat' && i.at === T0 + 41 * MIN), 'her pat is in her own ledger');
    assert.ok(other.changes.some(c => c.at === T0 + 50 * MIN && c.seen), 'and her being shown');
  } finally { w.cleanup(); }
});

test('off: the diary\'s call gets no wrap-up of a day she has entries in, and nothing of hers is held in memory', async () => {
  const w = makeWorld({ start: T0, knobs: { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } } });
  try {
    await seenMorning(w);
    w.state.now = T0 + 20 * MIN;
    const taken = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '在窗边哼了一会儿歌' }] });
    assert.equal(taken.kept.length, 1);
    const sources = herDaySources(w.host);
    assert.notEqual(sources.diary.extra(FIRST, DATE), null, 'on: the day with an entry would be wrapped up');
    await w.host.setDayEnabled(FIRST, false);
    assert.equal(sources.diary.extra(FIRST, DATE), null, 'off: nothing is added to the diary\'s call');
    w.host.core.changed(FIRST);
    assert.equal(w.host.core.isDirty(FIRST), false, 'a change is not held for her');
    w.host.core.ledger(FIRST).interactions.push({ at: T0 + 30 * MIN, kind: 'chat' });
    assert.equal(w.host.core.ledger(FIRST).interactions.length, 0, 'what is handed out is a copy: nothing of hers is kept in memory');
  } finally { w.cleanup(); }
});

test('the stretch she was off is a hole: from the moment she went off to the moment she came back on, no block in it, nothing asked about it', async () => {
  const w = makeWorld({ start: T0 });
  try {
    await seenMorning(w);
    w.state.now = T0 + HOUR; await w.host.setDayEnabled(FIRST, false);
    w.tickAt(T0 + HOUR);
    w.state.onScreen = false; w.tickAt(T0 + 90 * MIN); // nobody sees her: while she is off this is not recorded
    w.state.onScreen = true; w.tickAt(T0 + 2 * HOUR);
    w.state.now = T0 + 3 * HOUR;
    const on = await w.host.setDayEnabled(FIRST, true);
    assert.deepEqual(on, { ok: true, value: { on: true, since: T0 + 3 * HOUR }, stored: true });
    assert.deepEqual(spans(JSON.parse(readFileSync(ledgerFile(w.dir), 'utf8')).unrecorded), [[60, 180]], 'the hole is on the disk as she comes back on');
    w.tickAt(T0 + 4 * HOUR); await settle(w);
    const view = w.host.innerLoopView(FIRST);
    assert.ok(!view?.block || view.block.to <= T0 + HOUR || view.block.from >= T0 + 3 * HOUR, 'she is not asked about a stretch while she was off');
    const ledger = w.host.core.store.ledger(FIRST);
    assert.deepEqual(spans(ledger.unrecorded), [[60, 180]], 'one hole, from the moment she went off to the moment she came back on');
    const blocks = w.host.core.blocksNow(FIRST, T0 + 4 * HOUR);
    assert.deepEqual(blocks.filter(b => b.from < T0 + 3 * HOUR && T0 + HOUR < b.to).map(b => b.kind), [], 'no block of any kind while she was off');
    assert.ok(blocks.some(b => b.kind === 'seen' && b.from <= T0 && b.to >= T0 + HOUR), 'the morning before is still seen');
    assert.equal(await w.host.returnView(FIRST), null, 'the stretch nobody saw while she was off is not asked about');
  } finally { w.cleanup(); }
});

test('the hole begins where she went off, not where she came back on, and holds across a restart in between', async () => {
  const dir = temp();
  const w = makeWorld({ start: T0, directory: dir });
  try {
    await seenMorning(w);
    w.tickAt(T0 + HOUR); await settle(w);
    w.state.now = T0 + HOUR; await w.host.setDayEnabled(FIRST, false);
    await settle(w);
    const later = makeWorld({ start: T0 + 2 * HOUR, directory: dir });
    later.state.life = w.state.life;
    later.state.lastStop = { at: T0 + 90 * MIN, closedMs: 30 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
    later.tickAt(T0 + 2 * HOUR); // the closed stretch is hers and she is off: nothing is noted
    later.tickAt(T0 + 3 * HOUR);
    later.state.now = T0 + 4 * HOUR; await later.host.setDayEnabled(FIRST, true);
    later.tickAt(T0 + 5 * HOUR); await settle(later);
    const ledger = later.host.core.store.ledger(FIRST);
    assert.ok(ledger.unrecorded.some(u => u.from === T0 + HOUR && u.to === T0 + 4 * HOUR), spans(ledger.unrecorded).join(' '));
    assert.deepEqual(ledger.closed, [], 'the closed stretch is inside her hole, not recorded as one');
  } finally { w.cleanup(); }
});

test('what was waiting when she went off and could not be written: the hole begins where it began', async () => {
  const fail = { ledger: false };
  const w = makeWorld({ start: T0, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
    if (fail.ledger && String(args[1]).endsWith('.ledger.json')) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    return rename(...args);
  }) as typeof rename } });
  try {
    await seenMorning(w);
    fail.ledger = true;
    w.state.onScreen = false; w.tickAt(T0 + 30 * MIN); await settle(w); // "hidden from 30" stays in memory only
    assert.equal(w.host.core.isDirty(FIRST), true);
    w.state.now = T0 + HOUR;
    const off = await w.host.setDayEnabled(FIRST, false);
    assert.equal(off.ok, true);
    assert.equal(JSON.parse(readFileSync(settingsFile(w.dir), 'utf8')).from, T0 + 30 * MIN, 'the hole begins at what was dropped');
    fail.ledger = false;
    w.state.now = T0 + 2 * HOUR; await w.host.setDayEnabled(FIRST, true);
    await settle(w);
    const ledger = w.host.core.store.ledger(FIRST);
    assert.ok(ledger.unrecorded.some(u => u.from === T0 + 30 * MIN && u.to === T0 + 2 * HOUR), spans(ledger.unrecorded).join(' '));
  } finally { w.cleanup(); }
});

test('back on, the ledger write that should carry the hole never lands: the next run reads it from her switch file', async () => {
  const dir = temp();
  const fail = { ledger: false };
  const w = makeWorld({ start: T0, directory: dir, atomic: { platform: 'linux', rename: (async (...args: Parameters<typeof rename>) => {
    if (fail.ledger && String(args[1]).endsWith('.ledger.json')) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    return rename(...args);
  }) as typeof rename } });
  try {
    await seenMorning(w);
    w.state.now = T0 + HOUR; await w.host.setDayEnabled(FIRST, false);
    fail.ledger = true;
    w.state.now = T0 + 2 * HOUR; await w.host.setDayEnabled(FIRST, true);
    assert.equal(JSON.parse(readFileSync(ledgerFile(dir), 'utf8')).unrecorded.length, 0, 'the hole did not reach the disk');
    const next = makeWorld({ start: T0 + 3 * HOUR, directory: dir });
    next.tickAt(T0 + 3 * HOUR); await settle(next);
    const ledger = next.host.core.store.ledger(FIRST);
    assert.ok(ledger.unrecorded.some(u => u.from === T0 + HOUR && u.to === T0 + 2 * HOUR), spans(ledger.unrecorded).join(' '));
  } finally { w.cleanup(); }
});

test('「允许记录」 going off and on while she is off does not touch her; her own hole covers it', async () => {
  const w = makeWorld({ start: T0 });
  try {
    await seenMorning(w);
    w.state.now = T0 + HOUR; await w.host.setDayEnabled(FIRST, false);
    const before = bytes(ledgerFile(w.dir));
    flip(w, false, T0 + 2 * HOUR);
    flip(w, true, T0 + 3 * HOUR); await settle(w);
    assert.equal(bytes(ledgerFile(w.dir)), before, 'not one byte of her ledger');
    w.state.now = T0 + 4 * HOUR; await w.host.setDayEnabled(FIRST, true); await settle(w);
    const ledger = w.host.core.store.ledger(FIRST);
    assert.ok(ledger.unrecorded.some(u => u.from === T0 + HOUR && u.to === T0 + 4 * HOUR), spans(ledger.unrecorded).join(' '));
  } finally { w.cleanup(); }
});

test('the shared gate is the outermost layer: closed, the switch is not changed and no file is written', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.recording = false;
    assert.deepEqual(await w.host.setDayEnabled(FIRST, false), { ok: false, why: 'off' });
    w.state.recording = null;
    assert.deepEqual(await w.host.setDayEnabled(FIRST, false), { ok: false, why: 'off' });
    assert.deepEqual(w.files(), []);
    w.state.recording = true;
    assert.deepEqual(await w.host.setDayEnabled('no-such-card', false), { ok: false, why: 'no-card' });
  } finally { w.cleanup(); }
});

test('a switch file that cannot be read is off, and is never written over', async () => {
  for (const content of ['{not json', JSON.stringify({ v: 99, on: true }), JSON.stringify({ v: 1, on: 'yes' })]) {
    const dir = temp();
    mkdirSync(path.join(dir, HER_DAY_FOLDER), { recursive: true });
    writeFileSync(settingsFile(dir), content);
    const w = makeWorld({ start: T0, directory: dir });
    try {
      w.tickAt(T0); w.host.noteInteraction(FIRST, 'chat', T0); w.tickAt(T0 + HOUR); await settle(w);
      assert.equal(w.host.daySwitch(FIRST).on, false, content);
      assert.equal(bytes(ledgerFile(dir)), null, 'nothing of hers recorded');
      assert.deepEqual(await w.host.setDayEnabled(FIRST, true), { ok: false, why: 'blocked' });
      assert.equal(readFileSync(settingsFile(dir), 'utf8'), content, 'not written over');
    } finally { w.cleanup(); }
  }
});

test('no automatic world page for a character whose switch is off', async () => {
  const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
  const w = makeWorld({ start: T0, knobs: ON });
  const calls: string[] = [];
  const writer = new WorldWriter({ host: w.host, model: () => 'sonnet', generate: async request => { calls.push(request.prompt); return WORLD_JSON; },
    userBusy: () => false, modelBusy: () => false, lastActivityAt: () => null });
  try {
    await w.host.setDayEnabled(FIRST, false);
    w.state.now = T0 + HOUR; writer.tick(); await writer.whenIdle();
    assert.equal(calls.length, 0);
    assert.deepEqual(await writer.regenerate(FIRST), { ok: false, why: 'off' }, 'not even when asked: nothing of hers may be written');
    assert.equal(calls.length, 0);
  } finally { writer.dispose(); w.cleanup(); }
});

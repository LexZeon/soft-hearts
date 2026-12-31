// 她的一天 (I-287 step 1i): what the page reads for one character (electron/memory/her-day/page.ts). Reading changes nothing: her files stay byte for
// byte, the working ledger is not read in, nothing is marked changed; and what it shows: her switch, why she is not recorded (closed words), each file and
// what is wrong with it, today's bar with its holes, every kept day (what she keeps to herself flagged), her world with who wrote each item and whose list
// the banned expressions are, the world page's tries. Real files in a temporary folder; every outside thing a fake (tests/her-day-host-support.ts).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { HER_DAY_FOLDER } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { FIRST, HOUR, MIN, SECOND, makeWorld, settle, stamp, type World } from './her-day-host-support';
import { world as worldPage } from './her-day-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T0 = stamp('2026-12-10', '09:00');
const m = (ms: number) => (ms - T0) / MIN;
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-page-'));
const folderBytes = (dir: string) => {
  const folder = path.join(dir, HER_DAY_FOLDER);
  try { return Object.fromEntries(readdirSync(folder).sort().map(name => [name, readFileSync(path.join(folder, name)).toString('base64')])); } catch { return {}; }
};
const failingLedger = (fail: { on: boolean }) => ({ platform: 'linux' as const, rename: (async (...args: Parameters<typeof rename>) => {
  if (fail.on && String(args[1]).endsWith('.ledger.json')) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
  return rename(...args);
}) as typeof rename });

async function lived(w: World): Promise<void> {
  w.state.life = [{ activity: 'humming', from: T0, to: T0 + 8 * HOUR }];
  w.tickAt(T0); await settle(w);
  w.state.now = T0 + 20 * MIN;
  await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '在窗边哼了一会儿歌', tell: 'private' }, { text: '把杯子洗了', tell: 'for-you' }] });
  await w.host.saveGeneratedWorld(FIRST, worldPage());
  await w.host.userSetBanned(FIRST, ['我自己的词']);
  await w.host.userSetWorldItem(FIRST, { kind: 'place', name: '我家后院', note: '' });
  await w.host.core.store.noteWorldTry(FIRST, '2026-12-10', T0);
  w.tickAt(T0 + HOUR); await settle(w);
}

test('reading the page changes nothing: not a byte of her files, the working ledger is not read in, nothing waits to be written', async () => {
  const dir = temp(), fail = { on: false };
  const w = makeWorld({ start: T0, directory: dir, knobs: ON, atomic: failingLedger(fail) });
  try {
    await lived(w);
    w.state.now = T0 + HOUR; await w.host.setDayEnabled(FIRST, false);
    fail.on = true;
    w.state.now = T0 + 2 * HOUR; await w.host.setDayEnabled(FIRST, true); // the hole did not reach her ledger file: the next read will add it
  } catch (error) { w.cleanup(); throw error; }
  const next = makeWorld({ start: T0 + 3 * HOUR, directory: dir, knobs: ON });
  try {
  const before = folderBytes(dir);
  const first = next.host.page(FIRST), second = next.host.page(FIRST);
  assert.deepEqual(folderBytes(dir), before, 'not one byte');
  assert.deepEqual(second, first, 'and reading again reads the same');
  assert.equal(next.host.core.isDirty(FIRST), false, 'nothing marked changed');
  // Her off stretch (60 to 120) is not in her ledger file; the read shows it, and the time after it up to now (the app was not running) is not known either.
  assert.deepEqual(first.today.holes.map(h => [m(h.from), m(h.to)]), [[-540, 0], [60, 180]], 'the hole the next read adds is shown');
  assert.deepEqual(next.host.core.store.ledger(FIRST).unrecorded, [], 'and it is still not in the file');
  first.days[0]!.entries[0]!.text = 'changed by a reader';
  assert.notEqual(next.host.page(FIRST).days[0]!.entries[0]!.text, 'changed by a reader', 'what is handed out is a copy');
  next.tickAt(T0 + 3 * HOUR); await settle(next);
  assert.ok(next.host.core.store.ledger(FIRST).unrecorded.some(u => m(u.from) === 60 && m(u.to) === 120), 'the read did not take the catch-up\'s place');
  } finally { w.cleanup(); }
});

test('what the page shows: her switch, every kept day newest first with what she keeps to herself, her world and who wrote each item, the tries', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    await lived(w);
    w.state.now = stamp('2026-12-11', '10:00');
    await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '第二天去了河边' }] });
    const page = w.host.page(FIRST, FIRST);
    assert.deepEqual(page.switch, { on: true, since: null });
    assert.equal(page.recording, true);
    assert.deepEqual(page.notRecording, []);
    assert.deepEqual(page.days.map(d => d.date).slice(0, 2), ['2026-12-11', '2026-12-10'], 'newest first');
    const yesterday = page.days.find(d => d.date === '2026-12-10')!.entries;
    assert.deepEqual(yesterday.map(e => [e.text, e.tell]), [['在窗边哼了一会儿歌', 'private'], ['把杯子洗了', 'for-you']], 'kept to herself is shown, flagged');
    assert.ok(page.world);
    assert.ok(page.world.items.some(i => i.name === '我家后院' && i.by === 'you'));
    assert.ok(page.world.items.some(i => i.by === 'card'));
    assert.deepEqual([page.world.banned, page.world.bannedBy], [['我自己的词'], 'you']);
    assert.deepEqual(page.worldStatus, { hasPage: true, triesToday: 0, triesPerDay: ON.live.worldAttemptsPerDay, generating: true });
    w.state.now = T0 + 2 * HOUR;
    assert.equal(w.host.page(FIRST).worldStatus.triesToday, 1, 'the tries of that day');
    assert.equal(w.host.page(SECOND, FIRST).worldStatus.generating, false);
    assert.deepEqual(w.host.page(FIRST).files.map(f => [f.kind, f.present, f.problem, f.startOver]),
      [['days', true, null, false], ['world', true, null, false], ['ledger', true, null, false], ['settings', true, null, false]]);
    assert.deepEqual(w.host.page(FIRST).files.map(f => f.file), ['jsonl', 'world.json', 'ledger.json', 'settings.json'].map(ext => `${HER_DAY_FOLDER}/${characterKey(FIRST)}.${ext}`));
  } finally { w.cleanup(); }
});

test('today\'s bar: seen and nobody-saw-her stretches as recorded; the time she is not recorded shows as the hole it will become', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    await lived(w);
    w.state.onScreen = false; w.tickAt(T0 + 2 * HOUR); w.state.onScreen = true; w.tickAt(T0 + 3 * HOUR); await settle(w);
    w.state.now = T0 + 4 * HOUR;
    const bar = w.host.page(FIRST).today;
    assert.equal(bar.date, '2026-12-10');
    assert.ok(bar.blocks.some(b => b.kind === 'unseen' && b.reason === 'hidden' && m(b.from) === 120 && m(b.to) === 180), JSON.stringify(bar.blocks.map(b => [b.kind, m(b.from), m(b.to)])));
    assert.ok(bar.blocks.some(b => b.kind === 'seen'));
    assert.deepEqual(bar.holes.map(h => [m(h.from), m(h.to)]), [[-540, 0]], 'before her first record nothing is known');
    await w.host.setDayEnabled(FIRST, false);
    w.state.now = T0 + 6 * HOUR;
    const off = w.host.page(FIRST);
    assert.deepEqual(off.notRecording, ['character-off']);
    assert.deepEqual(off.today.holes.map(h => [m(h.from), m(h.to)]), [[-540, 0], [240, 360]]);
    assert.deepEqual(off.today.blocks.filter(b => b.to > T0 + 4 * HOUR).map(b => b.kind), [], 'no block while she is off');
  } finally { w.cleanup(); }
});

test('why she is not recorded, in closed words, outermost first', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    await lived(w);
    w.state.recording = false; w.state.choice = { on: false, at: T0 + 2 * HOUR };
    w.state.now = T0 + 3 * HOUR;
    assert.deepEqual(w.host.page(FIRST).notRecording, ['recording-off']);
    assert.deepEqual(w.host.page(FIRST).today.holes.map(h => [m(h.from), m(h.to)]), [[-540, 0], [120, 180]], '「允许记录」 off: from when it went off');
    w.state.recording = null;
    assert.deepEqual(w.host.page(FIRST).notRecording, ['recording-unknown']);
    w.state.recording = true;
    await w.host.setDayEnabled(FIRST, false);
    w.state.recording = false;
    assert.deepEqual(w.host.page(FIRST).notRecording, ['recording-off', 'character-off']);
    assert.equal(w.host.page(SECOND).notRecording.includes('character-off'), false, 'the other character\'s own switch is on');
  } finally { w.cleanup(); }
  const master = makeWorld({ start: T0 });
  try { assert.deepEqual(master.host.page(FIRST).notRecording, ['master-off']); } finally { master.cleanup(); }
});

test('a file that cannot be read: which one, and which kind of trouble, so the page can offer the right way out', async () => {
  const cases: Array<{ kind: 'days' | 'world' | 'ledger' | 'settings'; ext: string; content: string; problem: string; startOver: boolean; files: boolean }> = [
    { kind: 'days', ext: 'jsonl', content: '{broken\n{also broken\n', problem: 'damaged', startOver: true, files: true },
    { kind: 'days', ext: 'jsonl', content: `${JSON.stringify({ v: 99, date: '2026-12-09' })}\n`, problem: 'newer', startOver: false, files: true },
    { kind: 'world', ext: 'world.json', content: 'x'.repeat(4_000_001), problem: 'too-large', startOver: true, files: false },
    { kind: 'settings', ext: 'settings.json', content: '{not json', problem: 'damaged', startOver: true, files: true },
    { kind: 'ledger', ext: 'ledger.json', content: '{not json', problem: 'damaged', startOver: false, files: false },
    { kind: 'ledger', ext: 'ledger.json', content: JSON.stringify({ v: 99 }), problem: 'newer', startOver: false, files: true },
  ];
  for (const c of cases) {
    const dir = temp();
    mkdirSync(path.join(dir, HER_DAY_FOLDER), { recursive: true });
    writeFileSync(path.join(dir, HER_DAY_FOLDER, `${characterKey(FIRST)}.${c.ext}`), c.content);
    const w = makeWorld({ start: T0, directory: dir, knobs: ON });
    try {
      const page = w.host.page(FIRST);
      const file = page.files.find(f => f.kind === c.kind)!;
      const name = `${c.kind} ${c.problem}`;
      assert.deepEqual([file.present, file.problem, file.startOver], [true, c.problem, c.startOver], name);
      assert.equal(page.notRecording.includes('files'), c.files, name);
      if (c.kind === 'world') assert.equal(page.world, null, name);
    } finally { w.cleanup(); }
  }
});

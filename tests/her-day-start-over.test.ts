// 她的一天 (I-287 step 1i): 「重新开始」 for one of her files that cannot be read (electron/memory/her-day/start-over.ts, store.ts startOver). Only what is
// blocked and not from a newer app; refused while the shared gate is closed; a days or world file starts empty and her day goes on; a switch file is
// written fresh with her day OFF (she was off while it could not be read; the user turns her on). The bin's part (the file kept byte for byte and found
// back) is in tests/i144b-recycle-items.test.ts. Real files in a temporary folder; every outside thing a fake.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { HER_DAY_FOLDER } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { FIRST, HOUR, makeWorld, settle, stamp, type World } from './her-day-host-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T0 = stamp('2026-12-10', '09:00');
const file = (dir: string, ext: string) => path.join(dir, HER_DAY_FOLDER, `${characterKey(FIRST)}.${ext}`);
/** A world whose file `ext` holds `content` before her day starts. */
function worldWith(ext: string, content: string): World {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-start-over-'));
  mkdirSync(path.join(dir, HER_DAY_FOLDER), { recursive: true });
  writeFileSync(file(dir, ext), content);
  return makeWorld({ start: T0, directory: dir, knobs: ON });
}
const fileOf = (w: World, kind: string) => w.host.page(FIRST).files.find(f => f.kind === kind)!;

test('a damaged days file: started over, it is gone, nothing blocks and her day is written again; her world page is not touched', async () => {
  const w = worldWith('jsonl', '{broken\n{also broken\n');
  try {
    writeFileSync(file(w.dir, 'world.json'), `${JSON.stringify({ v: 1, type: 'world', items: [] })}\n`);
    await w.host.core.store.reload(FIRST);
    const world = readFileSync(file(w.dir, 'world.json'), 'utf8');
    assert.equal(fileOf(w, 'days').startOver, true);
    assert.deepEqual(await w.host.startOver(FIRST, 'days'), { ok: true, value: 'days', stored: true });
    assert.equal(existsSync(file(w.dir, 'jsonl')), false);
    assert.deepEqual([fileOf(w, 'days').problem, fileOf(w, 'days').blocked], [null, false]);
    assert.equal(w.host.page(FIRST).notRecording.includes('files'), false);
    w.state.life = [{ activity: 'humming', from: T0, to: T0 + 8 * HOUR }];
    w.tickAt(T0); w.tickAt(T0 + HOUR); await settle(w);
    assert.ok(readFileSync(file(w.dir, 'jsonl'), 'utf8').includes('"type":"day"'), 'her day goes on in a fresh file');
    assert.equal(readFileSync(file(w.dir, 'world.json'), 'utf8'), world);
    assert.deepEqual(await w.host.startOver(FIRST, 'days'), { ok: false, why: 'unchanged' }, 'a file that reads fine is not started over');
  } finally { w.cleanup(); }
});

test('a too-large world file: started over, she has no page and the file is gone', async () => {
  const w = worldWith('world.json', 'x'.repeat(4_000_001));
  try {
    assert.equal(fileOf(w, 'world').problem, 'too-large');
    assert.equal((await w.host.startOver(FIRST, 'world')).ok, true);
    assert.equal(existsSync(file(w.dir, 'world.json')), false);
    assert.equal(w.host.page(FIRST).world, null);
  } finally { w.cleanup(); }
});

test('a damaged switch file: written fresh with her day off; she stays off until the user turns her on', async () => {
  const w = worldWith('settings.json', '{not json');
  try {
    assert.equal(w.host.daySwitch(FIRST).on, false, 'off while it cannot be read');
    assert.equal((await w.host.startOver(FIRST, 'settings')).ok, true, 'her own switch being off does not refuse it');
    assert.equal(JSON.parse(readFileSync(file(w.dir, 'settings.json'), 'utf8')).on, false);
    assert.equal(w.host.daySwitch(FIRST).on, false);
    assert.equal((await w.host.setDayEnabled(FIRST, true)).ok, true);
    assert.equal(w.host.daySwitch(FIRST).on, true);
  } finally { w.cleanup(); }
});

test('never for a newer app\'s file, never for a damaged ledger (it is not blocked), never while 「允许记录」 is off: and nothing is changed', async () => {
  const cases: Array<{ ext: string; kind: 'days' | 'ledger'; content: string; why: string; recording: boolean }> = [
    { ext: 'jsonl', kind: 'days', content: `${JSON.stringify({ v: 99, type: 'day', date: '2026-12-09' })}\n`, why: 'newer', recording: true },
    { ext: 'ledger.json', kind: 'ledger', content: '{not json', why: 'unchanged', recording: true },
    { ext: 'jsonl', kind: 'days', content: '{broken\n', why: 'off', recording: false },
  ];
  for (const c of cases) {
    const w = worldWith(c.ext, c.content);
    try {
      w.state.recording = c.recording;
      assert.deepEqual(await w.host.startOver(FIRST, c.kind), { ok: false, why: c.why }, c.why);
      assert.equal(readFileSync(file(w.dir, c.ext), 'utf8'), c.content, c.why);
    } finally { w.cleanup(); }
  }
});

// c645 (docs/claude/2026-12-25-review-c645-rest.md): a file set aside is not written over; another character coming onto the body while
// she closes her eyes; another body that cannot be measured; a claim of the user being there in her off-screen time, with no stretch to hang on.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { removeUnreadable, setUnreadableAside } from '../electron/foundation/unreadable-file';
import { MEMORY_NOTES_FILE, MemoryNotesStore } from '../electron/memory/memory-notes/store';
import { LISTEN_FILE, ListenStore } from '../electron/senses/listen-together/store';
import { UnboundPlaceStore } from '../electron/unbound/place-store';
import { liveRecording } from '../electron/memory/her-day/wiring';
import { createSaidNow } from '../electron/memory/her-day/said-now';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { DriftOff, type DriftContext, type DriftFacts } from '../src/stage/drift-off';
import { RealLooking, type RealLookFrameInput } from '../src/unbound/her/real-looking';
import { FIRST, HOUR, makeWorld, settle, stamp } from './her-day-host-support';
import { world } from './her-day-support';

test('two files set aside at the same millisecond: both copies stay, and deleting removes both', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c645-aside-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'memory-keywords.json');
  for (const text of ['first', 'second', 'third']) { await writeFile(file, text); await setUnreadableAside(file, 1_700_000_000_000); }
  const kept = await readdir(dir);
  assert.deepEqual((await Promise.all(kept.map(name => readFile(path.join(dir, name), 'utf8')))).sort(), ['first', 'second', 'third']);
  await removeUnreadable(file);
  assert.deepEqual(await readdir(dir), []);
});

const usual = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.7, B: 0, M: 0 };
const ctx = (over: Partial<DriftContext>): DriftContext => ({ mood: null, style: { size: 1, speed: 1 }, habit: 0, hurt: false, camera: null, head: null, eyes: [], ...over });
const facts = (phase: string): DriftFacts => ({ phase, p: 2, target: 2, kind: 'lie', W: 0, touched: false, poseOk: true });
const asleep = (drift: DriftOff) => { for (let i = 0; i < 600; i++) drift.step(0.1, facts('asleep')); return drift.breathRate(0.3); };

test('another character while she is closing her eyes: the night is breathed as the new one', () => {
  const tense = { ...usual, C: 100 }, content = { ...usual, E: 100 };
  const own = new DriftOff(() => 0.5);
  own.context = ctx({ mood: content, who: 'two' });
  const want = asleep(own);
  const drift = new DriftOff(() => 0.5);
  drift.context = ctx({ mood: tense, who: 'one' });
  for (let i = 0; i < 2000 && drift.state.stage !== 'closing'; i++) drift.step(0.1, facts('falling-asleep'));
  assert.equal(drift.state.stage, 'closing');
  const { depth, turn } = drift.state.her;
  drift.context = ctx({ mood: content, who: 'two' });
  drift.step(0.1, facts('falling-asleep'));
  // What moves her head on screen right now does not jump in the middle of it.
  assert.deepEqual([drift.state.her.depth, drift.state.her.turn], [depth, turn]);
  assert.ok(Math.abs(asleep(drift) - want) < 0.01, `breath ${drift.breathRate(0.3)} want ${want}`);
});

test('another body that cannot be measured does not look, and takes no height from the last one', () => {
  const real = new RealLooking(() => 0.5, true);
  const base: RealLookFrameInput = { may: 'all', view: null, character: null, eyes: { x: 0.5, y: 0.3 }, tall: null, headYaw: 0 };
  real.frame(1 / 60, { ...base, may: 'none', eyes: null, tall: { x: 2, y: 2 }, youKnown: true });
  real.reset();
  real.chooser.peekSoon();
  let most = 0;
  for (let i = 0; i < 120; i++) most = Math.max(most, real.frame(1 / 60, { ...base, youKnown: false }).weight);
  assert.deepEqual([most, real.moving], [0, false]);
});

test('away words that have the user there are dropped even when her off-screen stretch is already written about', async () => {
  const knobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
  const T = stamp('2026-12-10', '09:00');
  const stop = { at: stamp('2026-12-09', '23:00'), closedMs: 10 * HOUR, exact: true, cause: 'tray' as const, characterId: FIRST, clockBack: false };
  const w = makeWorld({ start: T, gate: recording => liveRecording(recording, knobs) });
  try {
    w.state.lastStop = stop;
    w.tickAt(T);
    await w.host.saveGeneratedWorld(FIRST, world());
    await settle(w);
    const said = createSaidNow(w.host);
    assert.equal(await w.host.markReturnWritten(FIRST, stop.at + stop.closedMs), true);
    const claim = '昨晚你陪我看了星星';
    const away = await said.record({ characterId: FIRST, userText: '你昨晚干嘛了', reply: claim + '。' }, { text: claim, when: 'away' });
    assert.deepEqual([away.kept, away.reason], [false, 'user-present']);
    // About now the user is there: kept. Away words without the user: kept.
    const now = await said.record({ characterId: FIRST, userText: '在吗', reply: '我在看你打字。' }, { text: '我在看你打字', when: 'now' });
    const alone = await said.record({ characterId: FIRST, userText: '你昨晚干嘛了', reply: '昨晚我一个人数了星星。' }, { text: '昨晚我一个人数了星星', when: 'away' });
    assert.deepEqual([now.kept, alone.kept], [true, true]);
  } finally { w.cleanup(); }
});

// The other places that set a file aside under a time of their own.
test('a store that sets its file aside again in the same millisecond keeps the earlier copy', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c645-stores-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  t.mock.method(Date, 'now', () => 1_700_000_000_000);
  for (const text of ['{broken 1', '{broken 2']) {
    await writeFile(path.join(dir, 'place.json'), text); await new UnboundPlaceStore(dir, {}, 'place.json').load();
    await writeFile(path.join(dir, MEMORY_NOTES_FILE), text); await new MemoryNotesStore(dir).load();
    await writeFile(path.join(dir, LISTEN_FILE), text); await new ListenStore(dir).load();
  }
  const kept = (await readdir(dir)).filter(name => name.includes('.unreadable-'));
  assert.equal(kept.length, 6, kept.join(' '));
});

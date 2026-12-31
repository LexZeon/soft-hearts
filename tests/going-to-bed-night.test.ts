/**
 * I-308 sample 「每晚换一种睡姿」 (docs/claude/2026-12-24-sleepy-way.md): one pose a night, the same all night and after a restart, drawn anew the
 * next night, leaning on her mood and character. On the real MoodHost in a throw-away folder, and on the pure choice.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BED_POSES, bedOrder, bedWeights, nightOf, setGoingToBedOn, type BedPose, type FatigueView } from '../shared/mood';
import { SleepNight } from '../electron/mood/sleep-night';
import { MoodHost } from '../electron/mood/mood';

after(() => setGoingToBedOn('night', null));
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).getTime();
const mood = (m: object = {}) => ({ D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.9, B: 0, M: 0, ...m });
const her = (values: object = {}, extra: object = {}) => ({ snapshot: { values: { D: 50, O: 50, E: 50, N: 50, C: 50, ...values }, boredom: 0, longing: 0, ...extra },
  parameters: { baseline: { D: 50, O: 50, E: 50, N: 50, C: 50 }, evidence: { level: 10 } } });
const tired = (phase: string) => ({ phase, A: 0.9, F: 0.9, W: 0, sleeping: phase === 'asleep', sleepEntryReady: true }) as unknown as FatigueView;
async function inFolder(run: (dir: string) => Promise<void>) { const dir = await mkdtemp(path.join(os.tmpdir(), 'sh-night-')); try { await run(dir); } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } } // a test that fails half way leaves a write running: its own words are to be seen, not "directory not empty"

test('one night is one night: noon to noon, by her own clock', () => {
  assert.equal(nightOf(at(24, 13)), '2026-12-24'); assert.equal(nightOf(at(24, 23)), '2026-12-24');
  assert.equal(nightOf(at(25, 3)), '2026-12-24'); assert.equal(nightOf(at(25, 11)), '2026-12-24'); assert.equal(nightOf(at(25, 12)), '2026-12-25');
});

test('switch off: the view is the very same object and no file appears', async () => inFolder(async dir => {
  setGoingToBedOn('night', false);
  const host = new SleepNight(dir, () => at(24, 23)); await host.load();
  const view = tired('asleep'); assert.equal(host.on(view, 'mira', her(), 'asleep'), view); await host.flush();
  assert.deepEqual(await readdir(dir), []);
}));

test('the same all night whatever her mood does, after a restart too; drawn anew the next night; two characters apart', async () => inFolder(async dir => {
  setGoingToBedOn('night', true);
  let now = at(24, 22), host = new SleepNight(dir, () => now); await host.load();
  assert.equal(host.on(tired('drowsy'), 'mira', her(), 'drowsy')!.bed, BED_POSES, 'drawn only as she falls asleep');
  const first = host.on(tired('falling-asleep'), 'mira', her(), 'falling-asleep')!.bed!;
  assert.deepEqual([...first].sort(), [...BED_POSES].sort());
  now = at(25, 2); assert.deepEqual(host.on(tired('asleep'), 'mira', her({ O: 95, C: 5 }), 'asleep')!.bed, first);
  assert.deepEqual(host.on(tired('awake'), 'mira', her(), 'awake')!.bed, first, 'getting up she still has it (no other pose on the way up)');
  await host.flush(); host = new SleepNight(dir, () => now); await host.load();
  assert.deepEqual(host.on(tired('falling-asleep'), 'mira', her({ C: 95 }), 'falling-asleep')!.bed, first, 'opened again the same night');
  now = at(25, 12) + 1; assert.deepEqual(host.on(tired('asleep'), 'mira', her(), 'asleep')!.bed, first, 'never another pose under her as she sleeps on past noon');
  host.on(tired('awake'), 'mira', her(), 'awake'); now = at(25, 23);
  const next = host.on(tired('falling-asleep'), 'mira', her(), 'falling-asleep')!.bed!;
  assert.equal(new Set(next).size, BED_POSES.length);
  const ids = [...'abcdefghijkl'], orders = new Set(ids.map(id => host.on(tired('asleep'), id, her(), 'asleep')!.bed!.join())); assert.equal(orders.size, 2, 'each her own');
  await host.flush(); assert.deepEqual(await readdir(dir), ['sleep-night.json']);
}));

test('before her first night her window already hears that her nights have a pose (it gets ready while she is up); nothing is drawn or kept for it', async () => inFolder(async dir => {
  setGoingToBedOn('night', true);
  const host = new SleepNight(dir, () => at(24, 15)); await host.load();
  assert.ok(host.on(tired('awake'), 'mira', her(), 'awake')!.bed?.length); assert.ok(host.on(tired('drowsy'), 'mira', her(), 'drowsy')!.bed?.length);
  await host.flush(); assert.deepEqual(await readdir(dir), []);
}));

test("the developer's test look shows a pose and keeps nothing", async () => inFolder(async dir => {
  setGoingToBedOn('night', true);
  const host = new SleepNight(dir, () => at(24, 15)); await host.load();
  const a = host.on(tired('asleep'), 'mira', her(), 'awake')!.bed; assert.ok(a); assert.equal(host.on(tired('asleep'), 'mira', her({ O: 90 }), 'awake')!.bed, a);
  await host.flush(); assert.deepEqual(await readdir(dir), []);
}));

test('a broken file is begun again, a wrong row is left out, and she still gets a pose', async () => inFolder(async dir => {
  setGoingToBedOn('night', true); const file = path.join(dir, 'sleep-night.json');
  for (const raw of ['', '{"version":1,"rows":[{"characterId":"mira","night":"2026-12-24","order":["curl","side","back","desk"]}]}' /* written before round 11: four of them */, '{"version":1,"rows":[{"characterId":"mira","night":"2026-12-24","order":["side","side","back","desk"]}]}', '{"version":2,"rows":[]}', '[]']) {
    await writeFile(file, raw); const host = new SleepNight(dir, () => at(24, 23)); await host.load();
    assert.equal(new Set(host.on(tired('asleep'), 'mira', her(), 'asleep')!.bed).size, BED_POSES.length, raw); await host.flush();
    assert.equal(JSON.parse(await readFile(file, 'utf8')).rows.length, 1);
  }
  const stuck = new SleepNight(dir, () => at(26, 23), async () => { throw new Error('disk'); }); assert.ok(stuck.on(tired('asleep'), 'mira', her(), 'asleep')!.bed); await stuck.flush();
}));

test('the real host: asleep by herself the view carries tonight\'s order, and a host opened again on the same folder carries the same', async () => inFolder(async dir => {
  setGoingToBedOn('night', true);
  const clock = { now: at(24, 23), mono: 1_000_000 }, open = async () => { const host = new MoodHost(dir, () => {}, () => clock.now, { fatigueClock: { wallMs: () => clock.now, monotonicMs: () => clock.mono, localMinute: () => 2 * 60 } }); await host.load(); host.activate('gene'); return host; };
  const step = (host: MoodHost) => { clock.now += 1000; clock.mono += 1000; host.tick(false, { fatigueActivity: { chat: false, tts: false, manualMotion: false } }); };
  let host = await open(); assert.deepEqual(host.get().fatigue?.bed, BED_POSES, 'awake: only that her nights have one');
  for (let s = 0; s < 40 * 3600 && host.get().fatigue?.phase !== 'asleep'; s++) step(host);
  const bed = host.get().fatigue?.bed; assert.equal(host.get().fatigue?.phase, 'asleep'); assert.equal(new Set(bed).size, BED_POSES.length);
  for (let s = 0; s < 60; s++) step(host); assert.deepEqual(host.get().fatigue?.bed, bed);
  await host.flush(); host = await open(); assert.deepEqual(host.get().fatigue?.bed, bed, 'after a restart'); await host.flush();
}));

const share = (m: object, who = {}, habit = 0, hurt = false) => { const w = bedWeights(mood(m), who, habit, hurt), all = Object.values(w).reduce((a, b) => a + b, 0); return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / all])) as Record<BedPose, number>; };
test('her mood and character lean it: the same night, other shares; never none, never certain', () => {
  const usual = share({}); for (const pose of BED_POSES) assert.ok(Math.abs(usual[pose] - 1 / BED_POSES.length) < 0.02, `at her usual all alike: ${pose} ${usual[pose].toFixed(2)}`);
  const more = (now: Record<BedPose, number>, pose: BedPose, than = usual) => assert.ok(now[pose] > than[pose] * 1.25, `${pose}: ${now[pose].toFixed(2)} against ${than[pose].toFixed(2)}`);
  more(share({ O: 85 }), 'side'); more(share({ E: 85 }), 'side'); more(share({ N: 85 }), 'desk'); more(share({ C: 85 }), 'desk');
  const leans = (now: Record<BedPose, number>, pose: BedPose) => assert.ok(now[pose] > usual[pose] * 1.08, `${pose}: ${now[pose].toFixed(2)}`);
  leans(share({ M: 80 }), 'side'); leans(share({ D: 90 }), 'desk'); leans(share({}, {}, 0, true), 'desk'); leans(share({}, { clingy: 95 }), 'side'); leans(share({}, { shy: 95 }), 'side'); leans(share({}, { lively: 95 }), 'desk'); leans(share({}, {}, 1), 'desk');
  for (const m of [{ O: 100, M: 100 }, { C: 100 }, { E: 100, D: 100 }]) for (const v of Object.values(share(m, { clingy: 100 }))) assert.ok(v > 0.05 && v < 0.9, `${JSON.stringify(m)}: ${v.toFixed(2)}`);
  for (const v of Object.values(bedWeights(mood({ O: NaN, M: NaN }), { clingy: NaN }, NaN, false))) assert.ok(v > 0);
});

test('every pose comes first some night, last night\'s less often, and not by turns', () => {
  let seed = 3; const rng = () => (seed = seed * 16807 % 2147483647) / 2147483647, seen = new Map<string, number>(); let last: BedPose | null = null, again = 0;
  for (let i = 0; i < 600; i++) { const o: BedPose[] = bedOrder(bedWeights(mood(), {}, 0, false), last, rng); assert.equal(new Set(o).size, BED_POSES.length); if (o[0] === last) again++; last = o[0]; seen.set(last, (seen.get(last) ?? 0) + 1); }
  for (const pose of BED_POSES) assert.ok(seen.get(pose)! > 200, `${pose} ${seen.get(pose)}`); assert.ok(again > 120 && again < 270, `the same two nights running ${again} of 600`);
});

// I-078 step 4 (docs/claude/2026-12-23-falling-asleep.md): who falls asleep how, the timelines, and the host side: your coming back stirs her,
// the test looks and commands. The body itself on the real frame loop: falling-asleep-stage.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { breathShape, FALLING_ASLEEP_KNOBS as K, fallingAsleepOn, gettingComfortable, noddingOff, setFallingAsleepOn, sleeperNow, stirredByReturn } from '../shared/behaviors/falling-asleep';
import type { HerMood } from '../shared/mood/reading';
import { CameBack, type SleeperNow } from '../electron/mood/came-back';
import { lookAfterWake, lookPhase, type SleepLook } from '../electron/mood/sleep-look';
import { asleepEntries } from '../electron/safety/test-commands/entries-asleep';
import { MoodHost } from '../electron/mood/mood';
import { herView } from './helpers/mood-body-view';
import { sampleKeys } from '../src/mood';
import { seeded } from './helpers/falling-asleep-run';

const USUAL: HerMood = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.7, B: 0, M: 0 }, STYLE = { size: 1, speed: 1 };
const her = (over: Partial<HerMood> = {}, style = STYLE, habit = 0, hurt = false) => sleeperNow({ ...USUAL, ...over }, style, habit, hurt, seeded(3));

test('off as shipped', () => { setFallingAsleepOn(null); assert.equal(K.enabled, false); assert.equal(fallingAsleepOn(), false); });

test('at her usual every number is the knob\'s own', () => {
  const s = her();
  assert.deepEqual([s.depth, s.shiftSize, s.heavy, s.lastLookS, s.closeS, s.popChance, s.breathHz, s.deeper, s.groggyS, s.lookS, s.frown, s.smile, s.turn].map(v => +v.toFixed(6)),
    [K.nod.depth, K.nestle.size, K.lids.heavy, K.lids.lastLookS, K.lids.closeS, K.lids.popChance, K.breath.rateHz, K.breath.deeper, K.wake.groggyS, K.wake.lookS, K.wake.frown, K.wake.smile, K.wake.turn]);
  assert.ok(s.dips >= K.nod.dips[0] && s.dips <= K.nod.dips[1] && s.shifts >= K.nestle.times[0] && s.shifts <= K.nestle.times[1]);
});

test('another state, another night: each of her numbers changes what it should', () => {
  const s = her();
  const close = her({ O: 90 }), missing = her({ M: 80 }), tense = her({ C: 90 }), settled = her({ E: 90 }), wound = her({ N: 90 }), glad = her({ D: 90 }), exhausted = her({ A: 1 }), rested = her({ A: 0.4 }), hurt = her({}, STYLE, 0, true);
  assert.ok(close.lookS > s.lookS && close.lastLookS > s.lastLookS && close.smile > s.smile && close.turn > s.turn, 'close: a longer look, more of a smile');
  assert.ok(missing.lookS > s.lookS, 'missing you: a longer look');
  assert.ok(tense.shifts > s.shifts && tense.frown > s.frown && tense.smile < s.smile, 'tense: tosses, frowns');
  assert.ok(settled.closeS > s.closeS && settled.breathHz < s.breathHz && settled.shifts <= s.shifts, 'settled: slower lids, longer breath');
  const nights = (over: Partial<HerMood>) => { const rng = seeded(8); let n = 0; for (let i = 0; i < 60; i++) n += sleeperNow({ ...USUAL, ...over }, STYLE, 0, false, rng).dips; return n / 60; };
  assert.ok(nights({ N: 90 }) > nights({}) + 0.3 && wound.popChance > s.popChance && wound.groggyS < s.groggyS, 'wound up: catches herself more, comes round quicker');
  assert.ok(glad.smile > s.smile); assert.ok(rested.groggyS < s.groggyS && exhausted.groggyS >= s.groggyS, 'sleepier: groggy longer');
  assert.ok(hurt.smile < 0.1 && hurt.lookS < s.lookS && hurt.turn < s.turn, 'hurt: she knows you, without a smile');
  const big = her({}, { size: 1.3, speed: 1.2 }), restless = her({}, STYLE, 1), calm = her({}, STYLE, -1);
  assert.ok(big.depth > s.depth && big.closeS < s.closeS, 'her own way of moving'); assert.ok(restless.shifts > calm.shifts && restless.shiftSize > calm.shiftSize, 'her 睡相');
});

test('nodding: each dip lower than the last, seated the last one is not caught, standing she comes back up', () => {
  for (let seed = 1; seed < 40; seed++) for (const over of [true, false]) {
    const n = noddingOff(2 + seed % 3, over ? 8 : null, over, seeded(seed)), dips = n.head.filter((k, i) => i > 0 && i < n.head.length && k[1] >= 0.54 && (n.head[i + 1]?.[1] ?? 0) <= k[1] && (n.head[i - 1][1] < k[1]));
    for (let i = 1; i < dips.length; i++) assert.ok(dips[i][1] >= dips[i - 1][1]);
    assert.ok(Math.abs(sampleKeys(n.head, n.duration) - (over ? 1 : 0)) < 1e-6);
    for (let i = 1; i < n.head.length; i++) assert.ok(n.head[i][0] > n.head[i - 1][0], 'time goes on');
    for (let i = 1; i < n.lids.length; i++) assert.ok(n.lids[i][0] > n.lids[i - 1][0], `lids ${seed} ${over}`);
  }
});

test('getting comfortable: shifts do not overlap, no two nights alike', () => {
  const a = gettingComfortable(4, 1, seeded(1)), b = gettingComfortable(4, 1, seeded(2));
  for (const plan of [a, b]) for (let i = 1; i < plan.shifts.length; i++) assert.ok(plan.shifts[i].at >= plan.shifts[i - 1].at + plan.shifts[i - 1].seconds);
  assert.notDeepEqual(a.shifts, b.shifts);
});

test('a sleeper\'s breath: the plain sine at 0, longer out than in when deep, continuous all the way round', () => {
  for (let i = 0; i < 100; i++) assert.ok(Math.abs(breathShape(i / 100, 0) - Math.sin(i / 100 * Math.PI * 2)) < 1e-12);
  const deep = Array.from({ length: 1000 }, (_, i) => breathShape(i / 1000, 1));
  const up = deep.filter((v, i) => v > deep[(i + 999) % 1000] + 1e-9).length, down = deep.filter((v, i) => v < deep[(i + 999) % 1000] - 1e-9).length;
  assert.ok(down > up * 1.1); assert.ok(Math.max(...deep.map((v, i) => Math.abs(v - deep[(i + 999) % 1000]))) < 0.012);
});

// ------------------------------------------------------------------------------------------------ you came back
const MINUTE = 60_000;
const sleeper = (phase: string, view = herView({ A: 0.8 })) => {
  const calls: string[] = [];
  const now: SleeperNow = { snapshot: view.snapshot, parameters: view.parameters, expressions: true, fatigue: { realPhase: () => ({ phase, phaseAgeMs: 0 }), view: () => view.fatigue,
    acceptWake: (_id: string, kind: string) => { calls.push(kind); return { accepted: true, from: phase, to: 'micro-awake', view: view.fatigue }; } } as never };
  return { now, calls };
};

test('your coming back stirs her only when she is really asleep, after a real absence, not again within the cooldown, and only when it is on', () => {
  setFallingAsleepOn(true);
  try {
    const host = new CameBack(() => 0.1), at = 10 * 60 * MINUTE;
    for (const phase of ['awake', 'drowsy', 'falling-asleep', 'micro-awake']) assert.equal(host.stirs('a', 30, at, sleeper(phase).now), false, phase);
    assert.equal(host.stirs('a', K.back.awayMinutes - 1, at, sleeper('asleep').now), false, 'a cup of water');
    const she = sleeper('asleep');
    assert.equal(host.stirs('a', 30, at, she.now), true); assert.deepEqual(she.calls, ['physical'], 'one light wake, never an explicit one');
    assert.equal(host.stirs('a', 30, at + 10 * MINUTE, sleeper('asleep').now), false, 'you go in and out');
    assert.equal(host.stirs('b', 30, at + 10 * MINUTE, sleeper('asleep').now), true, 'another character has her own');
    assert.equal(host.stirs('a', 30, at + (K.back.cooldownMinutes + 1) * MINUTE, sleeper('asleep').now), true);
    assert.equal(new CameBack(() => 0.99).stirs('a', 30, at, sleeper('asleep').now), false, 'not every time');
    setFallingAsleepOn(false);
    const off = sleeper('asleep'); assert.equal(new CameBack(() => 0).stirs('a', 30, at, off.now), false); assert.deepEqual(off.calls, []);
  } finally { setFallingAsleepOn(null); }
});

test('how easily it stirs her is hers: closer or missing you more often, deep asleep less', () => {
  const share = (mood: HerMood) => Array.from({ length: 1000 }, (_, i) => stirredByReturn(mood, 30, Infinity, i / 1000)).filter(Boolean).length / 1000;
  const usual = share(USUAL);
  assert.ok(Math.abs(usual - K.back.chance * 0.85) < 0.01); assert.ok(share({ ...USUAL, O: 90 }) > usual + 0.1); assert.ok(share({ ...USUAL, M: 90 }) > usual + 0.1); assert.ok(share({ ...USUAL, A: 0.4 }) > usual + 0.05);
  assert.ok(share({ ...USUAL, O: 10 }) < usual - 0.1);
});

async function withMood(run: (h: { host: MoodHost; clock: { now: number; mono: number }; pass(ms: number): void }) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-asleep-')), clock = { now: 1_800_000_000_000, mono: 1_000_000 };
  const host = new MoodHost(directory, () => {}, () => clock.now, { fatigueClock: { wallMs: () => clock.now, monotonicMs: () => clock.mono, localMinute: () => 2 * 60 } });
  const pass = (ms: number) => { for (let left = ms; left > 0; left -= 1000) { clock.now += Math.min(1000, left); clock.mono += Math.min(1000, left); host.tick(false, { fatigueActivity: { chat: false, tts: false, manualMotion: false } }); } };
  try { await host.load(); host.activate('gene'); host.setDeveloperMode(true); await run({ host, clock, pass }); }
  finally { setFallingAsleepOn(null); await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const away = (host: MoodHost, minutes: number) => { host.moments.presence({ presence: 'away', awayMinutes: minutes } as never); return host.moments.presence({ presence: 'back', awayMinutes: minutes } as never); };

test('the real host: she fell asleep by herself, you come back, she stirs, knows it, and sleeps on; off, she only sleeps', async t => {
  t.mock.method(Math, 'random', () => 0.01);
  for (const on of [true, false]) await withMood(async ({ host, pass }) => {
    setFallingAsleepOn(on);
    for (let h = 0; h < 40 && host.get().fatigue?.phase !== 'asleep'; h++) pass(30 * MINUTE);
    assert.equal(host.get().fatigue?.phase, 'asleep', 'she is really asleep');
    const before = { ...host.get().snapshot.values };
    away(host, 30);
    const notes = host.moments.recent.map(n => n.kind), after = host.get();
    assert.ok(notes.includes('back'), 'the return itself, as always');
    assert.equal(notes.includes('stirred-back'), on); assert.equal(after.fatigue?.phase, on ? 'micro-awake' : 'asleep'); assert.equal(after.fatigue?.sleeping, true);
    if (on) { assert.ok(after.snapshot.values.E > before.E || after.snapshot.values.C < before.C); pass(20_000); assert.equal(host.get().fatigue?.phase, 'asleep', 'and sleeps on'); }
  });
});

// ------------------------------------------------------------------------------------------------ the developer's looks
test('the sleep looks: half a minute under, a soft call stirs her and she goes back, a few of them or 醒醒 end it; off, a call ends it as before', () => {
  const look: SleepLook = { id: 'a', phase: 'falling-asleep', since: 0, until: 1e9 };
  assert.equal(lookPhase(look, 29_000), 'falling-asleep'); assert.equal(lookPhase(look, 31_000), 'asleep');
  const stirred = lookAfterWake(look, 40_000, 'direct-chat', true)!;
  assert.equal(lookPhase(stirred, 45_000), 'micro-awake'); assert.equal(lookPhase(stirred, 53_000), 'asleep'); assert.equal(stirred.until, look.until);
  // Messages and touches add up as in a real sleep: the third message, or the fourth pat, wakes her.
  const second = lookAfterWake(stirred, 45_000, 'direct-chat', true)!; assert.equal(lookPhase(second, 46_000), 'micro-awake'); assert.ok(second.w! > stirred.w!); assert.equal(lookAfterWake(second, 47_000, 'direct-chat', true), null);
  let pats = 0; for (let l: SleepLook | null = look; l; l = lookAfterWake(l, 40_000 + pats * 1500, 'physical', true)) pats++; assert.equal(pats, 4);
  assert.equal(lookAfterWake(look, 40_000, 'explicit-wake', true), null); assert.equal(lookAfterWake(look, 10_000, 'direct-chat', true), null);
  assert.equal(lookAfterWake({ ...look, phase: 'asleep' }, 5, 'physical', false), null, 'off: as before');
  const drowsy: SleepLook = { ...look, phase: 'drowsy' }; assert.equal(lookAfterWake(drowsy, 5, 'direct-chat', true), drowsy, 'a drowsy look stays, as before');
});

test('through the mood host: the look follows its time in the view, and the sleep model never changes', async () => {
  await withMood(async ({ host, clock }) => {
    setFallingAsleepOn(true);
    assert.equal(host.setTestFatigue('falling-asleep'), true); assert.equal(host.get().fatigue?.phase, 'falling-asleep'); assert.equal(host.get().fatigue?.gazeAllowed, true);
    clock.mono += 31_000; const asleep = host.get().fatigue!; assert.equal(asleep.phase, 'asleep'); assert.equal(asleep.sleeping, true); assert.equal(asleep.gazeAllowed, false);
    assert.equal(host.setTestFatigue('stirred'), true); const half = host.get().fatigue!; assert.equal(half.phase, 'micro-awake'); assert.ok(half.W > 0); assert.equal(half.gazeAllowed, false);
    // Found in the real app: her answer took longer than the look's twelve seconds and she shut her eyes on it.
    const talk = (chat: boolean) => host.tick(false, { fatigueActivity: { chat, tts: false, manualMotion: false } });
    for (let s = 0; s < 40; s++) { clock.mono += 1000; talk(true); assert.equal(host.get().fatigue?.phase, 'micro-awake', `${s} s into the answer`); }
    talk(false); clock.mono += 11_000; assert.equal(host.get().fatigue?.phase, 'micro-awake'); clock.mono += 2_000; assert.equal(host.get().fatigue?.phase, 'asleep', 'and then she sleeps on');
    clock.mono += 16 * MINUTE; assert.equal(host.get().fatigue?.phase, 'awake', 'over by itself');
    // Found in the real app: "醒醒" is a message first (it only stirs her) and wake words after; the words end the look.
    host.setTestFatigue('falling-asleep'); clock.mono += 31_000; host.wakeByWords('gene', 'wake-1'); assert.equal(host.get().fatigue?.phase, 'awake', '醒醒');
    host.setTestFatigue('drowsy'); host.wakeByWords('gene', 'wake-2'); assert.equal(host.get().fatigue?.phase, 'drowsy', 'a drowsy look is not a sleep');
  });
});

test('the two test commands: with it off they say where to turn it on and do nothing', () => {
  const calls: string[] = [], entries = asleepEntries({ mood: { fatigue: phase => { calls.push(String(phase)); return true; } } });
  try {
    setFallingAsleepOn(false); for (const e of entries) assert.match(String((e.run as () => unknown)()), /实验功能/); assert.deepEqual(calls, []);
    setFallingAsleepOn(true); for (const e of entries) (e.run as () => unknown)(); assert.deepEqual(calls, ['falling-asleep', 'stirred']);
  } finally { setFallingAsleepOn(null); }
});

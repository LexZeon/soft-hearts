/**
 * Two lines that were made apart and move the same thing of hers (docs/claude/2026-12-23-mood-merge-2.md): missing you and being hurt both
 * lower her head and shoulders; being sleepy and missing you both slow her; the pace of a call and her tone both change how her voice comes;
 * a silence after an act and after a line of hers is one silence. Read off the real window frame loop, the real mood engine and the mood host.
 */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { respondedSince } from '../electron/mood';
import { BODY_ACT_TIMING, BodyActsHost } from '../electron/unbound/body-acts';
import { dispositionsOf, cardOf, HURT_MODELS, momentView, type HurtModel } from '../scripts/dev/i263-hurt/scenes';
import type { StandFrame } from '../scripts/dev/i292-standing/loop';
import { standRun } from '../scripts/dev/i292-standing/run';
import { setStanceOn } from '../shared/behaviors/stance';
import { stanceManner } from '../shared/behaviors/stance/stance';
import { moodMotion } from '../shared/behaviors/performance/mood';
import { pacedCallKnobs, callPace } from '../shared/behaviors/voice-call/pace';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { advanceMood, applyMoodEvent, createMoodState, getMoodSnapshot } from '../shared/foundation/mood';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';
import { herMannerNow } from '../shared/mood';
import type { MoodView } from '../shared/mood';
import { speechToneFor } from '../shared/voice/speech-mood-tone';
import { herView } from './helpers/mood-body-view';

const missing = (view: MoodView, longing: number): MoodView => ({ ...view, snapshot: { ...view.snapshot, longing } });
const mean = (frames: readonly StandFrame[], key: 'headPitch' | 'lean', from: number, to: number) => {
  const w = frames.filter(f => f.t >= from && f.t < to); return w.reduce((sum, f) => sum + f[key], 0) / w.length;
};
/** The fastest her head and chest go from the hurt on, degrees a second. */
const fastest = (frames: readonly StandFrame[], fps: number) => frames.reduce((most, f, i) => i && f.t > 4.9 ? Math.max(most, Math.hypot(f.headYaw - frames[i - 1].headYaw, f.headPitch - frames[i - 1].headPitch, f.lean - frames[i - 1].lean) * fps) : most, 0);
/** Missing you (or not) from the start; hurt from 5 s. */
async function played(model: HurtModel, longing: number, hurt: 'hurt' | 'none', fps: number): Promise<StandFrame[]> {
  const calm = missing(momentView(model, 'none', true), longing), then = missing(momentView(model, hurt, true), longing);
  setStanceOn(true);
  try { return await standRun(model, fps, { seconds: 13, pointer: () => ({ x: 0.1, y: 0.2 }), view: t => t < 5 ? calm : then }, { dispositions: dispositionsOf(model), characterId: 'clash' }); }
  finally { setStanceOn(null); }
}

// ---------------------------------------------------------------- her head and shoulders: missing you, and hurt
for (const model of HURT_MODELS) test(`${model}: hurt while she misses you, she looks as hurt as ever, not twice as low, and glides from one to the other`, async () => {
  const longing = await played(model, 90, 'none', 30), alone = await played(model, 0, 'hurt', 30), both = await played(model, 90, 'hurt', 30), fine = await played(model, 90, 'hurt', 60);
  assert.ok(mean(longing, 'lean', 9, 13) > mean(both, 'lean', 3, 5) - 2 && mean(both, 'lean', 3, 5) > mean(alone, 'lean', 3, 5) + 3, 'before the hurt she droops from missing you');
  for (const frames of [both, fine]) for (const key of ['headPitch', 'lean'] as const)
    assert.ok(Math.abs(mean(frames, key, 9, 13) - mean(alone, key, 9, 13)) < 1.5, `${key}: ${mean(frames, key, 9, 13).toFixed(1)} against ${mean(alone, key, 9, 13).toFixed(1)} for the hurt alone`);
  assert.ok(fastest(both, 30) < fastest(alone, 30) + 4 && fastest(fine, 60) < fastest(both, 30) * 1.1, `${fastest(both, 30)} ${fastest(fine, 60)} against ${fastest(alone, 30)} deg/s`);
});

test('the longing gives way only while the hurt shows, and only in how she stands', () => {
  const hurt = missing(momentView('mumi', 'hurt', true), 90), calm = missing(momentView('mumi', 'none', true), 90);
  assert.equal(herMannerNow(hurt)!.M, 0); assert.equal(herMannerNow(calm)!.M, 90);
  assert.equal(herMannerNow(missing(momentView('mumi', 'hurt', false), 90))!.M, 90, 'the switch off: as before');
});

test('on the real engine a hurt begins with the longing at 0, and is over long before she could miss you again', () => {
  setHurtFeelings(true);
  try {
    for (const model of HURT_MODELS) {
      const p = cardOf(model), HOUR = 3_600_000;
      let now = 1_000_000_000_000, state = createMoodState(now, p);
      state.lastInteractionAt = now - 60 * HOUR; state = advanceMood(state, now += 1_000, { online: true }, p);
      assert.ok(state.longing > 60, 'she missed you');
      for (let i = 0; i < 4; i++) {
        state = applyMoodEvent(state, { type: 'chat', id: `m${i}` }, now += 40_000, p);
        state = applyMoodEvent(state, { type: 'appraisal', id: `a${i}`, responseTo: `m${i}`, context: 'offense', reason: '很凶', delta: { D: -6, O: -6, E: -6, N: 6, C: 6 } }, now += 2_000, p);
      }
      assert.ok(getMoodSnapshot(state, now, p).hurt!.depth > 80 && state.longing === 0, model);
      let hours = 0;
      while (getMoodSnapshot(state, now, p).hurt) { state = advanceMood(state, now += HOUR / 4, { online: true }, p); hours += 0.25; assert.ok(state.longing < 25, `${model}: ${state.longing} after ${hours} h`); }
      assert.ok(hours < 12, `${model}: ${hours} h`);
    }
  } finally { setHurtFeelings(false); }
});

test('a pat that ends the longing does not straighten her under the hand; she straightens after it', async () => {
  setStanceOn(true);
  try {
    const away = herView({ M: 90 }), here = herView({ M: 0 }), patted = (t: number) => t >= 5 && t < 8;
    const frames = await standRun('gene', 30, { seconds: 21, pointer: () => ({ x: 0.1, y: 0.2 }), view: t => t < 5.5 ? away : here, extra: t => ({ pat: patted(t) }) });
    const steady = await standRun('gene', 30, { seconds: 21, pointer: () => ({ x: 0.1, y: 0.2 }), view: () => away, extra: t => ({ pat: patted(t) }) });
    assert.ok(Math.abs(mean(frames, 'lean', 6.5, 8) - mean(steady, 'lean', 6.5, 8)) < 1, 'under the hand she stays as she was');
    assert.ok(mean(steady, 'lean', 17, 21) - mean(frames, 'lean', 17, 21) > 2.5, `afterwards ${mean(frames, 'lean', 17, 21)} against ${mean(steady, 'lean', 17, 21)}`);
  } finally { setStanceOn(null); }
});

// ---------------------------------------------------------------- slower: sleepy, and missing you
test('sleepy and missing you at once she is slower than with either, and never stuck', () => {
  const at = (her: Parameters<typeof herView>[0]) => { const m = herMannerNow(herView(her))!; return { stance: stanceManner(m).speed, springs: moodMotion(m).hz }; };
  const usual = at({}), sleepy = at({ A: 0.95 }), longing = at({ M: 100 }), both = at({ A: 0.95, M: 100 });
  assert.ok(both.stance < Math.min(sleepy.stance, longing.stance) && both.stance > usual.stance * 0.5, JSON.stringify({ usual, sleepy, longing, both }));
  assert.equal(longing.springs, usual.springs, 'longing slows how she shifts, not her springs');
  assert.ok(both.springs === sleepy.springs && both.springs > usual.springs * 0.7);
});

// ---------------------------------------------------------------- her voice in a call: when she begins, and how she sounds
test('in a call her pace is only when she begins and her tone only how she sounds: neither counts the other', () => {
  const baseline = { D: 50, O: 50, E: 50, N: 50, C: 50 };
  const pace = callPace({ values: { ...baseline, D: 95, N: 95 }, baseline, A: 0.1 } as never)!, paced = pacedCallKnobs(VOICE_CALL_KNOBS, pace);
  assert.ok(paced.endpointSilenceMs < VOICE_CALL_KNOBS.endpointSilenceMs);
  assert.deepEqual(Object.keys(pace).sort(), ['awake', 'breathMs', 'wait'], 'no rate, pitch or loudness in it');
  assert.deepEqual(Object.keys(speechToneFor({ primary: 'excited', context: 'positive' })).sort(), ['pitch', 'rate', 'say'], 'no waiting and no loudness in it');
});

// ---------------------------------------------------------------- one thing that happened, counted once
async function world(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-clashes-')), clock = { now: Date.UTC(2026, 11, 23, 4) };
  const mood = new MoodHost(directory, () => {}, () => clock.now);
  await mood.load(); mood.activate('gene');
  const timers = new Set<{ run(): void; at: number }>();
  const host = new BodyActsHost({ clock: () => clock.now, characterId: () => mood.get().characterId || null, moment: (kind, id) => mood.moments.note(kind, id), happened: () => {},
    respondedSince: (id, at) => respondedSince(mood, id, at), setTimer: (run, ms) => { const timer = { run, at: clock.now + ms }; timers.add(timer); return timer; }, clearTimer: timer => { timers.delete(timer as never); } });
  t.after(async () => { host.drop(); await mood.flush(); await rm(directory, { recursive: true, force: true }); });
  /** Which of her moments counted, after `ms` more. */
  const later = (ms: number, act: () => void = () => {}) => {
    clock.now += ms; mood.get(); const n = mood.moments.recent.length; act();
    for (const timer of [...timers]) if (timer.at <= clock.now) { timers.delete(timer); timer.run(); }
    return mood.moments.recent.slice(n).filter(note => note.applied).map(note => note.kind);
  };
  return { mood, host, later };
}

test('after she turned for you, a hand, a wave or a pat is an answer; nothing at all is a very small dip', async t => {
  const answers: Record<string, (mood: MoodHost) => void> = {
    'a hand': mood => mood.moments.answered('gene'), 'a wave': mood => { mood.moments.note('waved', 'gene'); },
    'a pat': mood => mood.event({ type: 'rua', id: 'pat-1', effectiveMs: 5_000 }),
  };
  for (const [how, answer] of Object.entries(answers)) {
    const w = await world(t);
    w.host.report({ bodyAct: 'spin', done: true });
    w.later(60_000, () => answer(w.mood));
    assert.deepEqual(w.later(BODY_ACT_TIMING.answerMs - 60_000), ['body-answered'], how);
  }
  const silent = await world(t);
  answers['a pat'](silent.mood); answers['a wave'](silent.mood); silent.later(60_000); // before the act: they answer nothing of it
  silent.host.report({ bodyAct: 'spin', done: true });
  assert.deepEqual(silent.later(BODY_ACT_TIMING.answerMs), ['body-unanswered']);
});

test('one silence and one answer count once, though a line of hers and an act of hers both waited for it', async t => {
  const quiet = await world(t);
  quiet.host.report({ bodyAct: 'point', done: true });
  assert.deepEqual(quiet.later(BODY_ACT_TIMING.answerMs - 1_000, () => { quiet.mood.moments.note('spoke-unanswered', 'gene'); }), ['spoke-unanswered']);
  assert.deepEqual(quiet.later(1_000), [], 'the same silence after the act');
  const warm = await world(t);
  warm.host.report({ bodyAct: 'point', done: true });
  assert.deepEqual(warm.later(BODY_ACT_TIMING.answerMs - 1_000, () => { warm.mood.moments.answered('gene'); warm.mood.moments.note('spoke-answered', 'gene'); }), ['spoke-answered']);
  assert.deepEqual(warm.later(1_000), [], 'the same answer after the act');
});

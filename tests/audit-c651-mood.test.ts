// c651 (DeepSeek's reproductions, judged and rewritten): what her mood is said to come from is true, what eased her longing holds, each return is
// its own, a night asleep costs her nothing, and no two contexts share a revision.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { moodNumbersText } from '../electron/mood/mood-numbers-text';
import { moodSituation, SITUATION_FOLLOW_SENTENCE } from '../electron/mood/mood-situation';
import { InnerLoop } from '../electron/initiative/inner-loop/inner-loop';
import { claimMoodCue } from '../electron/initiative/inner-loop/claim';
import { moodLightLine } from '../shared/foundation/i139-texts';
import { advanceMood, applyMoodEvent, applyMoodLift, createMoodState, DEFAULT_MOOD_PARAMETERS, getMoodSnapshot, restoreMoodState, serializeMoodState, type MoodSnapshot, type MoodState } from '../shared/foundation/mood';
import { MOOD_MOMENTS } from '../shared/foundation/mood-moments';
import { sameMoodContext } from '../shared/mood/mood-context';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, T0 = Date.UTC(2026, 11, 1, 4);
const p = DEFAULT_MOOD_PARAMETERS;

async function withHost(run: (host: MoodHost, clock: { now: number }) => void | Promise<void>, seed?: (directory: string) => Promise<void>, changed: ConstructorParameters<typeof MoodHost>[1] = () => {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-c651-')), clock = { now: T0 };
  await seed?.(directory);
  const host = new MoodHost(directory, changed, () => clock.now, { fatigueClock: { monotonicMs: () => clock.now, wallMs: () => clock.now, localMinute: () => 3 * 60 } });
  try { await host.load(); host.activate('gene'); await run(host, clock); } finally {
    await host.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
}
/** The three forms her mood is told in. */
function told(s: MoodSnapshot, now: number) {
  const input = { primary: s.primary, companion: s.companion, context: s.context, eventContext: null, reason: s.reason };
  return {
    light: moodLightLine({ ...input, variant: 0 }, 'zh-CN'), english: moodLightLine({ ...input, variant: 0 }, 'en'), numbers: moodNumbersText(s, '', ''),
    situation: moodSituation({ ...input, welcome: '', lastInteractionAt: s.lastInteractionAt, reunion: false, fatigue: '', today: [], now, random: () => 0 }).text,
  };
}

test('nothing happened: no form of her mood names a cause', () => {
  const s = getMoodSnapshot(createMoodState(T0, p), T0, p), words = told(s, T0);
  assert.equal(s.reason, '');
  assert.equal(words.light, '你现在心里挺平静的。');
  assert.equal(words.situation, `你现在的状态：你心里挺平静的。${SITUATION_FOLLOW_SENTENCE}`);
  assert.doesNotMatch(words.english, /because/u);
  assert.match(words.numbers, /；话题情境中性。近期事件变化：无；/u);
  assert.doesNotMatch(words.numbers, /最近原因/u);
});

test('something happened: the cause is told while some of it is still with her, and not the next morning', () => {
  const fed = applyMoodEvent(createMoodState(T0, p), { type: 'food', id: 'snack' }, T0, p);
  const at = (now: number) => told(getMoodSnapshot(advanceMood(fed, now, { online: true }, p), now, p), now);
  for (const words of [at(T0 + MINUTE), at(T0 + HOUR)]) {
    assert.match(words.light, /，起因是接受一份点心。/u);
    assert.match(words.situation, /起因是接受一份点心。/u);
    assert.match(words.numbers, /；最近原因：接受一份点心。/u);
  }
  const morning = at(T0 + 10 * HOUR);
  assert.doesNotMatch(morning.light + morning.situation, /起因/u);
  assert.doesNotMatch(morning.numbers, /最近原因/u);
  // A card whose numbers settle slowly keeps the cause as long as she keeps the feeling.
  const slow = { ...p, halfLifeMs: { ...p.halfLifeMs, O: 6 * HOUR } };
  assert.equal(getMoodSnapshot(advanceMood(fed, T0 + 10 * HOUR, { online: true }, slow), T0 + 10 * HOUR, slow).reason, '接受一份点心');
});

const missing = (away: number): MoodState => {
  const met = applyMoodEvent(createMoodState(T0, p), { type: 'chat', id: 'last' }, T0, p);
  return advanceMood(met, T0 + away, { online: true }, p);
};
const forehead = (state: MoodState, id: string, now: number) => applyMoodLift(state, { id, delta: MOOD_MOMENTS.forehead.delta, reason: 'forehead', longingEase: MOOD_MOMENTS.forehead.longingEase }, now, p);

test('missed past the top: one touch of foreheads eases her, it holds, and she goes on missing the user', () => {
  const now = T0 + 9 * DAY, state = missing(9 * DAY), ease = MOOD_MOMENTS.forehead.longingEase!;
  assert.equal(state.longing, 100);
  const eased = forehead(state, 'f1', now);
  const later = (ms: number) => advanceMood(eased, now + ms, { online: true }, p).longing;
  assert.ok(Math.abs(eased.longing - (100 - ease)) < 1e-6);
  assert.ok(Math.abs(later(1_000) - eased.longing) < 0.01, `a second later: ${later(1_000)}`);
  assert.ok(Math.abs(later(HOUR) - (eased.longing + p.longing.perHour)) < 1e-6, `an hour later: ${later(HOUR)}`);
  assert.equal(later(DAY), 100, 'a day later it has grown back');
  // The same in a thousand small steps as in one.
  let stepped = eased;
  for (let i = 1; i <= 1_000; i++) stepped = advanceMood(stepped, now + i * 3_600, { online: true }, p);
  assert.ok(Math.abs(stepped.longing - later(HOUR)) < 1e-6);
  // A saved file with it reads back, ease and all.
  const back = restoreMoodState(JSON.parse(JSON.stringify(serializeMoodState(eased))), now, p);
  assert.ok(Math.abs(advanceMood(back, now + HOUR, { online: true }, p).longing - later(HOUR)) < 1e-6);
});

test('below the top nothing about the ease changed; before the grace is over there is nothing to ease', () => {
  const now = T0 + 3 * DAY, state = missing(3 * DAY), eased = forehead(state, 'f1', now);
  assert.ok(Math.abs(state.longing - 90) < 1e-6);
  assert.ok(Math.abs(advanceMood(eased, now + HOUR, { online: true }, p).longing - 79.5) < 1e-6);
  // Eased below the top and then left long enough to pass it: she misses the user fully again, no old ease is taken off.
  assert.equal(advanceMood(eased, now + 5 * DAY, { online: true }, p).longing, 100);
  const early = forehead(missing(8 * HOUR), 'f1', T0 + 8 * HOUR);
  assert.equal(early.longing, 0);
  assert.equal(early.longingEase, 0);
});

test('each return is its own, however long it was; one return seen by the clock and by the camera is one', async () => {
  await withHost((host, clock) => {
    const closeness = () => host.get().snapshot.values.O;
    const back = () => { host.moments.presence({ presence: 'away' }); return host.moments.presence({ presence: 'back', awayMinutes: 30 }); };
    assert.equal(back(), true, 'first return');
    assert.equal(host.moments.arrive('gene', 30 * MINUTE), false, 'the camera saw the same return');
    for (const [name, come] of [['by the clock, the same length again', back], ['by the camera', () => host.moments.arrive('gene', 30 * MINUTE)], ['by the camera again', () => host.moments.arrive('gene', 40 * MINUTE)]] as const) {
      clock.now += 90 * MINUTE;
      const before = closeness();
      assert.equal(come(), true, name);
      assert.ok(closeness() > before + 0.5, name);
    }
  });
});

test('a night asleep beside the user: every moment to speak is let go, and nothing is charged when she wakes', async () => {
  let host!: MoodHost, scope = 0;
  const slept: string[] = [];
  const loop = new InnerLoop({ gate: { tryAcquire: () => { throw new Error('no gate'); } }, clock: () => T0, enabled: () => true, canStart: () => true, current: () => true,
    scope: () => ({ characterId: 'gene', gateScope: `g${scope}` }), parameters: () => p, quiet: () => ({ asleep: host.get().fatigue?.sleeping === true, drowsy: false, night: true, quiet: true }), prompt: () => '',
    decide: async () => { throw new Error('no model call'); }, realize: () => {}, releaseSpeech: claim => { host.releaseSpeech({ id: claim.id, at: claim.at }, claim.characterId); },
    offer: () => {}, present: async () => true, presentationCurrent: () => true, archive: async () => {}, record: entry => { slept.push(entry.result); } });
  let asleep = false;
  await withHost((made, clock) => {
    host = made;
    asleep = host.get().fatigue?.phase === 'asleep';
    assert.ok(asleep, 'precondition');
    for (let i = 0; i < 3 * 60 * 60; i++) { clock.now += 1_000; host.tick(true); }
    const { state } = (host as unknown as { profiles: Map<string, { state: MoodState }> }).profiles.get('gene')!;
    assert.equal(host.get().fatigue?.sleeping, true, 'still asleep');
    assert.ok(state.boredom > p.boredom.speechAt, 'moments to speak did come');
    assert.ok(slept.length >= 2, String(slept.length));
    assert.equal(state.unansweredSpeech, 0);
    assert.deepEqual(state.speechTimes, []);
  }, directory => writeFile(path.join(directory, 'fatigue-state.json'), JSON.stringify({ version: 1, profiles: [{ characterId: 'gene', A: 0.95, F: 0.9, W: 0, phase: 'asleep', wallMs: T0 }] })),
  view => { if (asleep) claimMoodCue(view.snapshot.cue, {}, cue => loop.claims(cue.id) ? 'inner' : null, loop); });
  loop.dispose();
});

test('someone else on stage and her own view never share a revision', async () => {
  await withHost(host => {
    const seen = new Map<number, ReturnType<MoodHost['get']>>();
    for (const view of [host.get(), host.stampOf('other', 'token-other'), host.get(), host.stampOf('third', 'token-third'), host.stampOf('other', 'token-other'), host.get(), host.get()]) {
      const same = seen.get(view.revision);
      assert.ok(!same || sameMoodContext(same, view), `revision ${view.revision} names ${same?.characterId} and ${view.characterId}`);
      seen.set(view.revision, view as ReturnType<MoodHost['get']>);
    }
    const last = [...seen.keys()];
    assert.deepEqual(last, [...last].sort((a, b) => a - b), 'and they only go up');
  });
});

test('a file saved while the ease still piled up past the top loads, and she misses the user as much as when it was saved', () => {
  const now = T0 + 9 * DAY;
  // What the old sum wrote: the ease grew by each touch past the top (144 after twelve), more than the file may hold.
  for (const [ease, longing] of [[144, 88], [48, 100], [12, 88]] as const) {
    const saved = { ...JSON.parse(JSON.stringify(serializeMoodState(missing(9 * DAY)))), longingEase: ease, longing };
    const back = restoreMoodState(saved, now, p);
    assert.ok(Math.abs(back.longing - longing) < 1e-6, `saved ${longing} with ease ${ease}: ${back.longing}`);
    assert.ok(back.longingEase! <= 100 - longing + 1e-6);
  }
  assert.equal(restoreMoodState({ ...JSON.parse(JSON.stringify(serializeMoodState(missing(DAY)))), longingEase: -1 }, T0 + DAY, p).longingEase, 0);
});

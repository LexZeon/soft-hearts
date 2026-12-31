// 2026-12-21: in the companion window an answer to a touch was counted with her own lines (30 minutes apart, 2 an hour), so a pinch soon
// after she had said something got no answer. It now has its own count: 3 minutes apart, 6 an hour; the two never eat each other.
// Record: docs/claude/2026-12-21-touch-speech-waits.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { TouchBrain, type TouchMoodPort } from '../electron/mood/touch/brain';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { InnerLoop } from '../electron/initiative/inner-loop/inner-loop';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import type { TouchJournalRow } from '../shared/behaviors/touch-response/interface';
import { TOUCH_RESPONSE_KNOBS as K } from '../shared/behaviors/touch-response/knobs';
import { applyMoodEvent, createMoodState, DEFAULT_MOOD_PARAMETERS as P, releaseUnspokenSpeech, restoreMoodState, touchAttentionBlock, type MoodCue } from '../shared/foundation/mood';
import { FixedBlush } from '../shared/behaviors/blush/fake';
import { FixedBoredomTiming } from '../shared/behaviors/boredom-timing/fake';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';

const MIN = 60_000;
const CAP = { gapMs: K.answerGapMs, perHour: K.answerPerHour };

async function withHost(run: (host: MoodHost, clock: { now: number }, pass: (ms: number) => void) => void | Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-touch-count-'));
  const clock = { now: 1_000_000 };
  const host = new MoodHost(directory, () => {}, () => clock.now, { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  try {
    await host.load(); host.activate('gene');
    await run(host, clock, ms => { clock.now += ms; host.get(); });
  } finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
/** The cue has passed. */
const AFTER_CUE = P.interaction.attentionMs + 1_000;

test('the numbers asked for: at least 3 minutes apart, at most 6 an hour; her own lines stay at the card\'s 30 minutes and 2 an hour', () => {
  assert.deepEqual(CAP, { gapMs: 3 * MIN, perHour: 6 });
  assert.deepEqual([P.frequency.speechIntervalMs, P.frequency.speechPerHour], [30 * MIN, 2]);
});

test('a touch right after she said something on her own is answered', () => withHost((host, _clock, pass) => {
  assert.equal(host.welcomeAttention(), true, 'her own line');
  pass(AFTER_CUE);
  assert.equal(host.welcomeAttention(), false, 'her own next one waits its 30 minutes');
  assert.equal(host.touchBlock('capped', CAP), null);
  assert.equal(host.touchAttention('capped', CAP), true, 'before: refused by her own interval');
}));

test('two answers 2 minutes apart: the second is held; 4 minutes apart: said', () => withHost((host, _clock, pass) => {
  assert.equal(host.touchAttention('capped', CAP), true);
  pass(2 * MIN);
  assert.equal(host.touchBlock('capped', CAP), 'touch-cap');
  assert.equal(host.touchAttention('capped', CAP), false);
  pass(2 * MIN);
  assert.equal(host.touchBlock('capped', CAP), null);
  assert.equal(host.touchAttention('capped', CAP), true);
}));

test('the seventh answer within an hour is held, and there is room again when the first one is an hour old', () => withHost((host, _clock, pass) => {
  for (let i = 0; i < 6; i++) { assert.equal(host.touchAttention('capped', CAP), true, `answer ${i + 1}`); pass(5 * MIN); }
  assert.equal(host.touchBlock('capped', CAP), 'touch-cap');
  assert.equal(host.touchAttention('capped', CAP), false);
  assert.equal(host.touchAttention('free', CAP), true, 'Unbound has no cap');
  pass(30 * MIN);
  assert.equal(host.touchAttention('capped', CAP), true);
}));

test('the two counts do not eat each other: answers leave her own next line alone', () => withHost((host, _clock, pass) => {
  for (let i = 0; i < 6; i++) { assert.equal(host.touchAttention('capped', CAP), true); pass(3 * MIN); }
  assert.equal(host.touchAttention('free', CAP), true); pass(AFTER_CUE);
  assert.equal(host.welcomeAttention(), true, 'her own line right after seven answers, both places');
}));

test('the two counts do not eat each other: each full, the other still open', () => {
  const at = 5_000_000, rules = { ...P, frequency: { ...P.frequency, speechWithoutReply: 9 } };
  const own = { ...createMoodState(at), lastSpeechAt: at - 31 * MIN, speechTimes: [at - 50 * MIN, at - 31 * MIN], unansweredSpeech: 2 };
  assert.equal(touchAttentionBlock(own, 'capped', at, rules), 'cap', 'her own two an hour are used up');
  assert.equal(touchAttentionBlock(own, 'capped', at, rules, undefined, CAP), null);
  const answers = { ...createMoodState(at), touchAnswers: [6, 5, 4, 3, 2, 1].map(n => at - n * 4 * MIN), lastTouchAnswerAt: at - 4 * MIN };
  assert.equal(touchAttentionBlock(answers, 'capped', at, rules, undefined, CAP), 'touch-cap');
  assert.equal(touchAttentionBlock(answers, 'capped', at, rules), null, 'her own speech does not see the answers');
});

test('a reminder she promised and what she noticed you do are not answers to a touch: counted as before', () => withHost((host, _clock, pass) => {
  assert.equal(host.promiseAttention(), true); pass(AFTER_CUE);
  assert.equal(host.welcomeAttention(), false, 'it counted as her own');
}));

test('an answer with no line said leaves the hour\'s count and keeps the gap; a claim of it can still become a look; a restart keeps the count', () => {
  const at = 5_000_000, attention = (mode: 'capped' | 'free', id = 'a') => applyMoodEvent(createMoodState(at), { type: 'attention', id, kind: 'speech', touch: mode, answer: CAP }, at);
  const capped = attention('capped');
  assert.deepEqual([capped.cue?.kind, capped.lastSpeechAt, capped.speechTimes, capped.unansweredSpeech, capped.touchAnswers], ['speech', null, [], 0, [at]]);
  const back = releaseUnspokenSpeech(capped, { id: 'a', at });
  assert.deepEqual(back.touchAnswers, []);
  assert.equal(touchAttentionBlock({ ...back, cue: null }, 'capped', at + MIN, P, undefined, CAP), 'touch-cap');
  for (const mode of ['capped', 'free'] as const) {
    const state = attention(mode);
    const after = applyMoodEvent(state, { type: 'attention', id: 'look', kind: 'motion', claimed: { id: 'a', kind: 'speech', at } }, at + 1_000);
    assert.equal(after.cue?.kind, 'motion', mode);
  }
  const restored = restoreMoodState(JSON.parse(JSON.stringify(capped)), at + MIN);
  assert.deepEqual([restored.touchAnswers, restored.lastTouchAnswerAt], [[at], at]);
  assert.throws(() => restoreMoodState({ ...capped, touchAnswers: 'x' }, at + MIN));
  const off = { ...P, frequency: { ...P.frequency, speechPerHour: 0 } };
  assert.equal(touchAttentionBlock(createMoodState(at), 'capped', at, off, undefined, CAP), 'cap', 'a card that never speaks stays quiet');
});

test('the brain gives the small window\'s answers their own count: a second pinch 2 minutes later is held, 4 minutes later said', () => withHost((host, clock) => {
  const journal: TouchJournalRow[] = [];
  const timers: (() => void)[] = [];
  const port: TouchMoodPort = { get: () => host.get(), lift: () => true, touchFaceChanged() {},
    touchAttention: (mode, answer) => { const ok = host.touchAttention(mode, answer); if (ok) brain.claims(host.get().snapshot.cue); return ok; } };
  const brain: TouchBrain = new TouchBrain({ mood: () => port, dispositions: () => deriveDispositions(null), clock: () => clock.now, random: () => 0,
    room: where => host.touchBlock(where === 'unbound' ? 'free' : 'capped', CAP), journal: row => { journal.push(row); },
    timers: { set: run => { timers.push(run); return timers.length; }, clear: () => {} } });
  // no-pet-ok: the touch place's own name in the interface
  const click = () => { brain.touch({ kind: 'click', part: 'head', side: null, where: 'pet', at: clock.now }); clock.now += K.decideAfterMs; timers.splice(0).forEach(run => run()); };
  assert.equal(host.welcomeAttention(), true); clock.now += AFTER_CUE;
  click(); clock.now += 2 * MIN; click(); clock.now += 2 * MIN; click();
  assert.deepEqual(journal.map(row => [row.speak, row.why]), [['asked', undefined], ['held', 'touch-cap'], ['asked', undefined]]);
}));

test('「少一点」 spaces her own lines only: an answer to a touch is neither held by that spacing nor adds to it', () => {
  const run = (order: ('own' | 'touch')[]) => {
    const gate = new ProactiveSpeechGate(() => 1_000_000); gate.setScope('scope');
    const loop = new InnerLoop({ gate, clock: () => 1_000_000, enabled: () => true, canStart: () => true, current: () => true, holds: () => true,
      scope: () => ({ characterId: 'gene', gateScope: 'scope' }), parameters: () => P, quiet: () => ({ asleep: false, drowsy: false, night: false, quiet: false }),
      rhythm: { awayMinutes: () => null, userAway: () => false, talk: () => 'less', random: () => 0.5 },
      prompt: () => '', decide: () => new Promise(() => {}), realize() {}, releaseSpeech() {}, offer() {}, present: async () => true, presentationCurrent: () => true, cancelOffer() {}, archive: async () => {} } as never);
    const taken = order.map((focus, i) => {
      const cue: MoodCue = { id: `cue-${i}`, kind: 'speech', at: 1_000_000, until: 1_003_000 };
      const ok = loop.offerOpportunity(cue, focus === 'touch' ? 'touch' : 'mood');
      loop.cancel();
      return ok;
    });
    loop.dispose(); gate.dispose();
    return taken;
  };
  assert.deepEqual(run(['own', 'own']), [true, false], 'the spacing is there');
  assert.deepEqual(run(['own', 'touch']), [true, true]);
  assert.deepEqual(run(['touch', 'own']), [true, true]);
});

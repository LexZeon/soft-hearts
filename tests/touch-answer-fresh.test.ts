// 2026-12-22: her answer to a touch belongs to the moment it was made in. A wish to answer that waits (tests/touch-speech-waits.test.ts) was asked
// for as soon as there was room, whatever had happened meanwhile: a new conversation, or a computer that slept for an hour. And an answer that is
// kept because you are in a meeting keeps its place in the hour's count until it is said or let go.
// Record: docs/claude/2026-12-22-touch-stance-smile.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { OpeningHost, type OpeningLoop } from '../electron/brain/opening-host';
import { MoodHost } from '../electron/mood/mood';
import { TouchBrain, type TouchMoodPort } from '../electron/mood/touch/brain';
import { FixedBlush } from '../shared/behaviors/blush/fake';
import { FixedBoredomTiming } from '../shared/behaviors/boredom-timing/fake';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import type { TouchHeldWhy, TouchJournalRow } from '../shared/behaviors/touch-response/interface';
import { TOUCH_RESPONSE_KNOBS as K } from '../shared/behaviors/touch-response/knobs';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import type { MoodView } from '../shared/mood/mood-runtime';

const HOUR = 3_600_000, DECIDE = K.decideAfterMs + 10;

/** The brain on a clock that can jump (a sleep, a clock set back) while its timers count only the time that was awake. */
function brain() {
  const state = { clock: 1_000_000, awake: 0, room: null as TouchHeldWhy | null, conversation: 'conv-1', token: 't1' };
  const timers: { at: number; run: () => void; id: number }[] = [], asked: number[] = [], journal: TouchJournalRow[] = [];
  let serial = 0;
  const view = () => ({ characterId: 'gene', conversation: state.conversation, expressions: true, revision: 1, token: state.token, developerMode: false, parameters: { ...DEFAULT_MOOD_PARAMETERS }, gesture: null,
    snapshot: { values: { D: 50, O: 50, E: 50, N: 50, C: 50 }, primary: 'calm', boredom: 0, longing: 0 }, fatigue: { phase: 'awake', A: 0.4 } }) as unknown as MoodView;
  const mood: TouchMoodPort = { get: view, lift: () => true, touchFaceChanged() {},
    touchAttention: () => { asked.push(state.clock); return state.room === null && b.claims({ id: `cue-${asked.length}`, kind: 'speech', at: state.clock }); } };
  const b: TouchBrain = new TouchBrain({ mood: () => mood, dispositions: () => deriveDispositions(null), clock: () => state.clock, random: () => 0, room: () => state.room, journal: row => { journal.push(row); },
    timers: { set: (run, ms) => { timers.push({ at: state.awake + ms, run, id: ++serial }); return serial; }, clear: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); } } });
  const pass = (ms: number) => {
    const end = state.awake + ms, to = (at: number) => { state.clock += at - state.awake; state.awake = at; };
    for (;;) { timers.sort((x, y) => x.at - y.at); if (!timers[0] || timers[0].at > end) break; const due = timers.shift()!; to(Math.max(state.awake, due.at)); due.run(); }
    to(end);
  };
  const touch = () => b.touch({ kind: 'click', part: 'head', side: null, where: 'unbound', at: state.clock } as never);
  const said = () => journal.map(row => [row.speak, row.why]);
  return { b, state, asked, journal, timers, pass, touch, said };
}
type Brain = ReturnType<typeof brain>;

test('a new conversation lets go of a touch she has not answered yet, waiting or not decided; what you do there is answered', () => {
  const change = (r: Brain) => { r.state.conversation = 'conv-2'; };
  const waiting = brain(); waiting.state.room = 'typing'; waiting.touch(); waiting.pass(DECIDE);
  assert.deepEqual(waiting.said(), [], 'the wish waits');
  change(waiting); waiting.state.room = null; waiting.pass(K.speakWaitMs);
  assert.deepEqual([waiting.asked, waiting.said()], [[], [['held', 'context']]]);

  const undecided = brain(); undecided.touch(); undecided.pass(K.decideAfterMs / 2); change(undecided); undecided.pass(K.speakWaitMs);
  assert.deepEqual([undecided.asked, undecided.said()], [[], []], 'nothing was decided there, so nothing is written');

  // The same place again within the time two touches are one: here it is the first.
  const again = brain(); again.touch(); again.pass(K.decideAfterMs / 2); change(again); again.touch(); again.pass(DECIDE);
  assert.deepEqual(again.journal.map(row => [row.speak, row.count]), [['asked', 1]]);
});

// Going to full screen or minimizing gives her mood a new token (electron/wiring/stage-cleanup-wiring.ts); you are still talking of the same thing.
test('her window hidden for full screen or minimized is no other conversation: she still answers, once, and the same touch goes on', () => {
  const away = (r: Brain) => { r.state.token = 't2'; };
  const waiting = brain(); waiting.state.room = 'typing'; waiting.touch(); waiting.pass(DECIDE); away(waiting); waiting.state.room = null; waiting.pass(K.speakWaitMs);
  assert.deepEqual([waiting.asked.length, waiting.said()], [1, [['asked', 'typing']]]);
  const undecided = brain(); undecided.touch(); undecided.pass(K.decideAfterMs / 2); away(undecided); undecided.touch(); undecided.pass(DECIDE);
  assert.deepEqual(undecided.journal.map(row => [row.speak, row.count]), [['asked', 2]]);
  // Out of sight while it waits: that is a stop of its own.
  const hidden = brain(); hidden.state.room = 'typing'; hidden.touch(); hidden.pass(DECIDE); away(hidden); hidden.state.room = 'hidden'; hidden.pass(K.speakCheckMs);
  assert.deepEqual([hidden.asked, hidden.said()], [[], [['held', 'hidden']]]);
});

test('the same with her real mood host: what a hidden window does to it leaves her answer', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-touch-hidden-')), clock = { now: 1_000_000 }, timers: (() => void)[] = [], journal: TouchJournalRow[] = [];
  let room: TouchHeldWhy | null = 'typing';
  const host: MoodHost = new MoodHost(directory, view => { brain.claims(view.snapshot.cue); }, () => clock.now, { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  const brain: TouchBrain = new TouchBrain({ mood: () => host as unknown as TouchMoodPort, dispositions: () => deriveDispositions(null), clock: () => clock.now, random: () => 0, room: () => room, journal: row => { journal.push(row); },
    timers: { set: run => { timers.push(run); return timers.length; }, clear: () => {} } });
  const step = (ms: number) => { clock.now += ms; timers.splice(0).forEach(run => run()); };
  try {
    await host.load(); host.setConversationSource(() => 'conv-1'); host.activate('gene');
    // no-pet-ok: the touch place's own name in the interface
    brain.touch({ kind: 'click', part: 'head', side: null, where: 'pet', at: clock.now }); step(K.decideAfterMs);
    const token = host.get().token; host.invalidate(); assert.notEqual(host.get().token, token);
    step(K.speakCheckMs); assert.equal(journal.length, 0, 'she still waits'); room = null; step(K.speakCheckMs);
    assert.deepEqual(journal.map(row => [row.speak, row.why]), [['asked', 'typing']]);
  } finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

test('a stop is still named as what it is after the change, and she keeps nothing of the old touch for later', () => {
  for (const [room, why] of [['hidden', 'hidden'], ['meeting', 'meeting'], ['typing', 'context']] as const) {
    const r = brain(); r.state.room = 'typing'; r.touch(); r.pass(DECIDE); r.state.conversation = 'conv-2'; r.state.room = room; r.pass(K.speakCheckMs);
    assert.deepEqual([r.asked, r.said()], [[], [['held', why]]]);
  }
});

test('the wait is over when its time is, room or not: after a sleep, a check that came late, a clock set back', () => {
  const start = () => { const r = brain(); r.state.room = 'typing'; r.touch(); r.pass(DECIDE); assert.deepEqual(r.said(), []); return r; };
  const slept = start(); slept.state.clock += HOUR; slept.state.room = null; slept.pass(K.speakCheckMs);
  assert.deepEqual([slept.asked, slept.said()], [[], [['held', 'typing']]]);
  const late = start(); late.state.clock += K.speakWaitMs + 50; late.state.room = null; late.pass(K.speakCheckMs);
  assert.deepEqual([late.asked, late.said()], [[], [['held', 'typing']]]);
  const back = start(); back.state.clock -= HOUR; back.pass(K.speakWaitMs + K.speakCheckMs); back.state.room = null; back.pass(K.speakWaitMs);
  assert.deepEqual([back.asked, back.said(), back.timers.length], [[], [['held', 'typing']], 0]);
  // In time it is said as before, in the last check too.
  const free = start(); free.pass(K.speakWaitMs - 2 * K.speakCheckMs); free.state.room = null; free.pass(K.speakCheckMs);
  assert.deepEqual(free.said(), [['asked', 'typing']]);
});

test('a computer that slept before she had decided: an hour-old touch is not answered, one held up for a moment is', () => {
  for (const [slept, said] of [[HOUR, []], [3_000, [['asked', undefined]]]] as const) {
    const r = brain(); r.touch(); r.state.clock += slept; r.pass(DECIDE);
    assert.deepEqual(r.said(), said);
  }
});

test('in a meeting she keeps the answer for later with its place in the hour: one place, however often you touch her there', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-touch-kept-')), clock = { now: 1_000_000 }, timers: (() => void)[] = [], journal: TouchJournalRow[] = [];
  const loop: OpeningLoop = { offerOpportunity: () => false, canTake: () => true, claims: () => false, asleep: () => false, silence: () => true, restReminderDue: () => false, quietNow: () => ({ asleep: false, drowsy: false, night: false, quiet: false }) };
  const opening: OpeningHost = new OpeningHost({ loop, innerOn: () => true, developerMode: () => false, clock: () => clock.now, releaseSpeech: (cue: { id: string; at: number }, id?: string) => host.releaseSpeech(cue, id),
    presence: { view: () => ({ presence: 'meeting', interrupt: 'no', why: 'meeting' }), characterId: () => 'gene' } } as never);
  const host: MoodHost = new MoodHost(directory, view => { opening.claim(view.snapshot.cue, { touch: cue => brain.claims(cue) }, view); }, () => clock.now, { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  const brain: TouchBrain = new TouchBrain({ mood: () => host as unknown as TouchMoodPort, dispositions: () => deriveDispositions(null), clock: () => clock.now, random: () => 0, room: () => 'meeting', journal: row => { journal.push(row); },
    timers: { set: run => { timers.push(run); return timers.length; }, clear: () => {} } });
  try {
    await host.load(); host.activate('gene');
    // no-pet-ok: the touch place's own name in the interface
    const click = () => { brain.touch({ kind: 'click', part: 'head', side: null, where: 'pet', at: clock.now }); clock.now += K.decideAfterMs; timers.splice(0).forEach(run => run()); };
    const taken = () => [1, 2, 3].findIndex(perHour => host.touchBlock('capped', { gapMs: 0, perHour }) === null); // places of the hour in use
    click(); clock.now += 4 * 60_000; host.get();
    assert.deepEqual(journal.map(row => [row.speak, row.why]), [['held', 'meeting']]);
    assert.equal(opening.held.peek(clock.now)?.kind, 'talk', 'she keeps it as something to say later');
    assert.equal(taken(), 1, 'and it keeps its place until then');
    const first = opening.held.peek(clock.now)!.cue.id; click(); clock.now += 60_000; host.get();
    assert.deepEqual([opening.held.peek(clock.now)!.cue.id === first, taken()], [false, 1], 'the newer one is kept, the place of the one let go is back');
  } finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

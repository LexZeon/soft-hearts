// 2026-12-21: the user's journal had 28 pinches she decided to answer
// and not one was ever said. Two of the reasons were the pinch itself (her satisfied look, the 15 seconds "you just did something"), and any
// "not right now" threw the answer away. Record: docs/claude/2026-12-21-touch-speech-waits.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { MoodHost } from '../electron/mood/mood';
import { createHerState } from '../electron/mood/her-state-host';
import { TouchBrain, type TouchMoodPort } from '../electron/mood/touch/brain';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { InnerLoop } from '../electron/initiative/inner-loop/inner-loop';
import { isTouchCause, touchAnswerHold, type OwnLineCause } from '../shared/behaviors/interrupt/own-line';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { TOUCH_HELD_WHYS, TOUCH_WAITS, type TouchHeldWhy, type TouchJournalRow } from '../shared/behaviors/touch-response/interface';
import { TOUCH_RESPONSE_KNOBS as K } from '../shared/behaviors/touch-response/knobs';
import { awayWhy, isTouchWait, touchAnswerGoesOn, touchRoom, type TouchRoomFacts } from '../shared/behaviors/touch-response/room';
import { applyMoodEvent, createMoodState, DEFAULT_MOOD_PARAMETERS, getMoodSnapshot, shownMoodCue, touchAttentionBlock, type MoodCue } from '../shared/foundation/mood';
import { FixedBlush } from '../shared/behaviors/blush/fake';
import { FixedBoredomTiming } from '../shared/behaviors/boredom-timing/fake';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import { ENGLISH_JOURNAL_UI_COPY as EN } from '../shared/foundation/ui-copy.journal.en';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import type { MoodView } from '../shared/mood/mood-runtime';
import { createActivityNote } from '../src/senses/activity-note';
import { WIRING_PRELUDE, wiringFunction, wiringHandler } from './helpers/wiring-source';

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const FREE: TouchRoomFacts = { on: true, asleep: false, onScreen: true, away: null, claudeReady: true, night: false, cap: false, touchCap: false, contact: false, game: false, call: false,
  talking: false, typing: false, replying: false, speaking: false, herLine: false, reunion: false, cue: false };

// ---------------------------------------------------------------- the pinch itself is no reason to be quiet

test('her satisfied look right after a pinch does not refuse the answer to it, and the look goes on under the line', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-touch-waits-'));
  const clock = { now: 1_000_000 };
  const host = new MoodHost(directory, () => {}, () => clock.now, { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  try {
    await host.load(); host.activate('gene');
    host.interaction({ token: host.get().token, sessionId: 'p1', type: 'phase', phase: 'cheek' });
    assert.equal(host.touchBlock('free'), 'contact', 'the hand is still on her');
    clock.now += 1_500;
    host.interaction({ token: host.get().token, sessionId: 'p1', type: 'cheek', id: 'p1-r', activeMs: 500 });
    host.interaction({ token: host.get().token, sessionId: 'p1', type: 'phase', phase: 'idle' });
    clock.now += K.decideAfterMs;
    const look = host.get().snapshot.cue;
    assert.equal(look?.kind, 'satisfied', 'she still shows what the pinch gave her when she decides');
    assert.equal(host.touchBlock('free'), null);
    assert.equal(host.touchAttention('free'), true, 'before: refused, every time');
    const after = host.get().snapshot.cue!;
    assert.equal(after.kind, 'speech');
    assert.equal(shownMoodCue(after)?.id, look!.id, 'her body goes on with the look');
  } finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

test('a touch answer still waits for the hand, her reunion and any other cue; the small window keeps its caps, Unbound has none', () => {
  const now = 5_000_000, base = { ...createMoodState(now), lastInteractionAt: now };
  const cue = (kind: MoodCue['kind']): MoodCue => ({ id: 'c', kind, at: now, until: now + 4_000 });
  assert.equal(touchAttentionBlock({ ...base, phase: 'cheek' }, 'free', now), 'contact');
  assert.equal(touchAttentionBlock({ ...base, reunion: { at: now, longing: 50 } as never }, 'free', now), 'reunion');
  for (const kind of ['look', 'motion', 'speech', 'reunion'] as const) assert.equal(touchAttentionBlock({ ...base, cue: cue(kind) }, 'free', now), 'cue', kind);
  assert.equal(touchAttentionBlock({ ...base, cue: cue('satisfied') }, 'free', now), null);
  const spoke = { ...base, cue: cue('satisfied'), lastSpeechAt: now - 60_000, speechTimes: [now - 60_000] };
  assert.equal(touchAttentionBlock(spoke, 'capped', now), 'cap');
  assert.equal(touchAttentionBlock(spoke, 'free', now), null);
  // Any other attention of hers (not a touch's) still waits for the satisfied look, as before.
  const own = applyMoodEvent({ ...base, cue: cue('satisfied') }, { type: 'attention', id: 'own', kind: 'speech', welcome: true } as never, now + 10, DEFAULT_MOOD_PARAMETERS);
  assert.equal(own.cue?.kind, 'satisfied');
  // The look under the line ends at its own time, and the line's end gives the rest of the look back.
  const over = applyMoodEvent({ ...base, cue: cue('satisfied') }, { type: 'attention', id: 'answer', kind: 'speech', touch: 'free' } as never, now + 10, DEFAULT_MOOD_PARAMETERS);
  assert.equal(over.cue?.under?.kind, 'satisfied');
  assert.equal(getMoodSnapshot(over, now + 10).cue?.under?.id, 'c');
});

test('what holds a touch answer back: your words, never the touch; everything still holds her own new lines', () => {
  const causes: OwnLineCause[] = ['input', 'touch', 'mood', 'app', 'message', 'stop', 'sentence', 'surface'];
  assert.deepEqual(causes.filter(isTouchCause), ['touch', 'mood']);
  assert.equal(touchAnswerHold('touch', 1_000, 0), 0); assert.equal(touchAnswerHold('mood', 1_000, 0), 0);
  assert.equal(touchAnswerHold('touch', 1_000, 9_000), 9_000, 'a touch while you type does not end the typing');
  assert.equal(touchAnswerHold('input', 1_000, 0), 16_000);
  assert.equal(touchAnswerHold('app', 1_000, 0), 0, 'a switch, a preview, a frame for your message: nobody is typing'); assert.equal(touchAnswerHold('app', 1_000, 9_000), 9_000);
  assert.equal(touchAnswerHold('message', 1_000, 16_000), 0, 'the keys of a line that went out are not typing now');

  // The host's own function: both marks, and the pending answer survives a second touch but not a key.
  const run = (cause: OwnLineCause, answering: boolean) => {
    const calls: string[] = [];
    const env = { Date: { now: () => 1_000 }, isTouchCause, touchAnswerHold, ownLineYields: (c: OwnLineCause) => ['message', 'stop', 'sentence', 'surface'].includes(c),
      visionGeneration: 0, visualSelfRuntime: { cancelActive() {} }, cancelAmbientPlayback() {}, ambientComments: null, syncFatigueActivity() {}, textMemorialHost: null, r20ProactiveOffers: null,
      visionPresentation: { clear() {} }, speechRuntime: { cancelReply() {} }, proactiveVision: { cancel() {} }, cameraSamples: { cancel() {} }, cancelReplyStyle() {}, broadcast() {},
      innerLoopHost: { loop: { answeringTouch: answering } }, proactiveSpeechGate: { cancel: () => calls.push('dropped') } };
    const body = `let userInputUntil = 0, userTypingUntil = 0, lastVisionSpeech = null;\n${wiringFunction('cancelProactiveVision')}\n${wiringFunction('noteVisionUserActivity')}\nreturn cause => { noteVisionUserActivity(cause); return [userInputUntil, userTypingUntil]; };`;
    const code = ts.transpileModule(`${WIRING_PRELUDE}\n${body}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const marks = (new Function(...Object.keys(env), code)(...Object.values(env)) as (c: OwnLineCause) => number[])(cause);
    return { marks, dropped: calls.length > 0 };
  };
  assert.deepEqual(run('touch', true), { marks: [16_000, 0], dropped: false }, 'pinching again while she thinks of her answer: it goes on');
  assert.deepEqual(run('mood', true), { marks: [16_000, 0], dropped: false });
  assert.deepEqual(run('app', true), { marks: [16_000, 0], dropped: true });
  assert.deepEqual(run('touch', false), { marks: [16_000, 0], dropped: true }, 'a line of her own not out yet still waits for you');
  assert.deepEqual(run('input', true), { marks: [16_000, 16_000], dropped: true }, 'you are typing: she lets it go, your message comes first');
});

test('the page tells the hand and the words apart, and a key right after a press is still told', () => {
  let now = 0; const told: string[] = [];
  const note = createActivityNote(() => ({ noteVisionUserActivity: async () => { told.push('hand'); }, noteUserInput: async () => { told.push('words'); } }), () => now);
  note({ type: 'pointerdown' }); note({ type: 'pointermove' }); note({ type: 'focus' }); note({ type: 'keydown' }); note({ type: 'input' });
  assert.deepEqual(told, ['hand', 'words']);
  now = 600; note({ type: 'pointermove' }); note({ type: 'compositionstart' });
  assert.deepEqual(told, ['hand', 'words', 'hand', 'words']);
  // A slider or a switch you move sends 'input' and takes arrow keys: your hand, no word was typed.
  for (const type of ['range', 'checkbox', 'select-one']) for (const event of ['input', 'keydown']) { told.length = 0; now += 600; note({ type: event, target: { type } }); assert.deepEqual(told, ['hand'], `${event} on ${type}`); }
  for (const type of ['text', 'textarea', undefined]) { told.length = 0; now += 600; note({ type: 'input', target: { type } }); assert.deepEqual(told, ['words'], String(type)); }
});

test('every caller says what you did: only the typing report is words; the rest of the app is your hand or neither', () => {
  const causes = (code: string, env: object) => {
    const seen: string[] = [], all: Record<string, unknown> = { noteVisionUserActivity: (cause: string) => { seen.push(cause); }, ...env };
    const js = ts.transpileModule(`${WIRING_PRELUDE}\nreturn (${code});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    try { (new Function(...Object.keys(all), js)(...Object.values(all)) as (...args: unknown[]) => unknown)(1, null); } catch { /* the preview needs more of the app after this line */ }
    return seen;
  };
  assert.deepEqual(causes(wiringHandler('noteUserInput'), {}), ['input']);
  assert.deepEqual(causes(wiringHandler('noteVisionUserActivity'), {}), ['touch']);
  assert.deepEqual(causes(wiringHandler('cancelVisionInitiative'), {}), ['app'], 'the page could not show her line');
  assert.deepEqual(causes(wiringHandler('prepareCharacterSpeechPreview'), {}), ['app'], 'you listened to a voice');
});

// ---------------------------------------------------------------- the rule: what waits, what stops

test('the room: each fact closes it with its own word; the waits wait, the stops stop, and a stop is never hidden by a wait', () => {
  assert.equal(touchRoom(FREE), null);
  const waits: [Partial<TouchRoomFacts>, TouchHeldWhy][] = [[{ contact: true }, 'contact'], [{ game: true }, 'game'], [{ call: true }, 'call'], [{ talking: true }, 'talking'],
    [{ typing: true }, 'typing'], [{ replying: true }, 'replying'], [{ speaking: true }, 'speaking'], [{ herLine: true }, 'her-line'], [{ reunion: true }, 'reunion'], [{ cue: true }, 'cue']];
  const stops: [Partial<TouchRoomFacts>, TouchHeldWhy][] = [[{ on: false }, 'off'], [{ asleep: true }, 'asleep'], [{ onScreen: false }, 'hidden'], [{ away: 'meeting' }, 'meeting'],
    [{ away: 'away' }, 'away'], [{ away: 'unsure' }, 'unsure'], [{ claudeReady: false }, 'claude'], [{ night: true }, 'night'], [{ cap: true }, 'cap'], [{ touchCap: true }, 'touch-cap']];
  for (const [fact, why] of waits) { assert.equal(touchRoom({ ...FREE, ...fact }), why); assert.equal(isTouchWait(why), true, why); }
  for (const [fact, why] of stops) {
    assert.equal(isTouchWait(why), false, why);
    for (const [busy] of waits) assert.equal(touchRoom({ ...FREE, ...busy, ...fact }), why, `${why} is said even while busy`);
  }
  assert.deepEqual(waits.map(w => w[1]).sort(), [...TOUCH_WAITS].sort(), 'every wait has its fact');
  assert.equal(awayWhy({ interrupt: 'yes', presence: 'away' }), null);
  assert.equal(awayWhy({ interrupt: 'no', presence: 'meeting' }), 'meeting');
  assert.equal(awayWhy({ interrupt: 'no', presence: 'away', why: 'look-unknown' }), 'unsure');
  assert.equal(awayWhy({ interrupt: 'no', presence: 'away', why: 'locked' }), 'away');
  assert.equal(touchAnswerGoesOn({ ...FREE }), true);
  for (const fact of [{ on: false }, { onScreen: false }, { call: true }, { talking: true }, { typing: true }, { replying: true }]) assert.equal(touchAnswerGoesOn({ ...FREE, ...fact }), false);
});

/** electron/wiring/touch-room-wiring.ts factsNow with this moment's sources given: what the rule above is told. */
test('the facts: every source of this moment reaches the rule, and at the claim her own cue is not asked again', () => {
  const w = { mood: null as string | null, loop: null as string | null, dragging: false, chat: false, reading: false, ambient: 0, playback: false, asr: false, gate: false, game: false, call: false, ready: true,
    onScreen: true, expressions: true, innerLoop: true as boolean, exiting: false, asleep: false, now: 2_000, box: false, presence: { interrupt: 'yes', presence: 'here' } as { interrupt: string; presence: string; why?: string } };
  const modes: string[] = [], within: number[] = [];
  const env = { Date: { now: () => w.now }, userTypingUntil: 1_000, awayWhy, TOUCH_RESPONSE_KNOBS: K, chatAvailability: { isAvailable: () => w.ready }, asrTask: null, readingInputSpeech: false,
    userActivity: { presence: () => w.presence }, unboundTypedWithin: (ms: number) => { within.push(ms); return w.box; }, voiceCallOn: () => w.call, rps: { host: { get active() { return w.game; } } },
    proactiveSpeechGate: { get busy() { return w.gate; } }, innerLoopHost: { loop: { asleep: () => w.asleep, touchBlock: () => w.loop } } };
  const needs = { get exiting() { return w.exiting; }, store: { current: { get innerLoop() { return w.innerLoop; } } }, companion: { mood: { get: () => ({ expressions: w.expressions }), touchBlock: (m: string) => { modes.push(m); return w.mood; } } },
    // no-pet-ok: the wiring's own names (petWindowDrag, the touch place 'pet')
    get petWindowDrag() { return { active: w.dragging }; }, pending: { values: () => (w.chat ? [{ kind: 'chat' }] : [{ kind: 'other' }]).values() }, ambientSpeakingOwners: { get size() { return w.ambient; } },
    speechPlaybackActivity: { get busy() { return w.playback; } }, foregroundAsr: { get foregroundBusy() { return w.asr; } }, herOnScreen: () => w.onScreen, replySpeechBusy: () => w.reading };
  const code = ts.transpileModule(`${WIRING_PRELUDE}\n${wiringFunction('boxTypingNow')}\n${wiringFunction('factsNow')}\nreturn factsNow;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  // no-pet-ok: the wiring's own names (petWindowDrag, the touch place 'pet')
  const facts = new Function(...Object.keys(env), code)(...Object.values(env)) as (n: unknown, where: 'pet' | 'unbound' | null) => TouchRoomFacts;
  // no-pet-ok: the wiring's own names (petWindowDrag, the touch place 'pet')
  const why = (where: 'pet' | 'unbound' | null = 'unbound') => touchRoom(facts(needs, where));
  // no-pet-ok: the wiring's own names (petWindowDrag, the touch place 'pet')
  assert.equal(why(), null); assert.equal(why('pet'), null); assert.deepEqual(modes, ['free', 'capped'], 'the small window asks with its caps');
  assert.ok(within.every(ms => ms === K.boxTypingMs));
  const cases: [Partial<typeof w>, TouchHeldWhy][] = [[{ mood: 'contact' }, 'contact'], [{ mood: 'reunion' }, 'reunion'], [{ mood: 'cue' }, 'cue'], [{ mood: 'cap' }, 'cap'], [{ mood: 'touch-cap' }, 'touch-cap'], [{ loop: 'cap' }, 'cap'], [{ loop: 'night' }, 'night'],
    [{ loop: 'her-line' }, 'her-line'], [{ gate: true }, 'her-line'], [{ dragging: true }, 'contact'], [{ chat: true }, 'replying'], [{ reading: true }, 'speaking'], [{ ambient: 1 }, 'speaking'], [{ playback: true }, 'speaking'],
    [{ asr: true }, 'talking'], [{ game: true }, 'game'], [{ call: true }, 'call'], [{ ready: false }, 'claude'], [{ onScreen: false }, 'hidden'], [{ expressions: false }, 'off'], [{ innerLoop: false }, 'off'],
    [{ exiting: true }, 'off'], [{ asleep: true }, 'asleep'], [{ now: 500 }, 'typing'], [{ box: true }, 'typing'], [{ presence: { interrupt: 'no', presence: 'meeting' } }, 'meeting']];
  for (const [change, expected] of cases) {
    const before = { ...w }; Object.assign(w, change);
    assert.equal(why(), expected, JSON.stringify(change));
    Object.assign(w, before); assert.equal(why(), null);
  }
  w.mood = 'cue'; w.loop = 'her-line'; assert.equal(why(null), null, 'her cue for this very answer is out');
  w.chat = true; assert.equal(why(null), 'replying', 'but your message still counts');
});

// ---------------------------------------------------------------- the waiting wish

function brain(options: { room?: () => TouchHeldWhy | null; random?: number; taken?: () => boolean } = {}) {
  const state = { clock: 1_000_000, room: null as TouchHeldWhy | null, character: 'gene', expressions: true, phase: 'awake' };
  const timers: { at: number; run: () => void; id: number }[] = [];
  const asked: string[] = [], journal: TouchJournalRow[] = [];
  let serial = 0;
  const view = () => ({ characterId: state.character, expressions: state.expressions, revision: 1, token: 't', developerMode: false, parameters: { ...DEFAULT_MOOD_PARAMETERS }, gesture: null,
    snapshot: { values: { D: 50, O: 50, E: 50, N: 50, C: 50 }, primary: 'calm', boredom: 0, longing: 0 }, fatigue: { phase: state.phase, A: 0.4 } }) as unknown as MoodView;
  const mood: TouchMoodPort = { get: view, lift: () => true, touchFaceChanged() {},
    touchAttention: mode => { asked.push(mode); return state.room === null && b.claims({ id: `cue-${asked.length}`, kind: 'speech', at: state.clock }); } };
  const b: TouchBrain = new TouchBrain({ mood: () => mood, dispositions: () => deriveDispositions(null), clock: () => state.clock, random: () => options.random ?? 0, room: options.room ?? (() => state.room), ...(options.taken ? { taken: options.taken } : {}),
    journal: row => { journal.push(row); }, timers: { set: (run, ms) => { timers.push({ at: state.clock + ms, run, id: ++serial }); return serial; },
      clear: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); } } });
  const advance = (ms: number) => {
    const end = state.clock + ms;
    for (;;) {
      timers.sort((x, y) => x.at - y.at);
      if (!timers[0] || timers[0].at > end) break;
      const due = timers.shift()!; state.clock = Math.max(state.clock, due.at); due.run();
    }
    state.clock = end;
  };
  const pinch = (id = `p-${++serial}`) => { b.moodPort.started!('pinch', id, state.character); b.moodPort.contacted!('pinch', state.clock, state.character, id); };
  const touch = (kind: 'click' | 'pull', part: 'head' | 'shoulder' = 'head') => b.touch({ kind, part, side: null, where: 'unbound', at: state.clock,
    ...(kind === 'pull' ? { strength: 0.6, heldMs: 900, ended: 'released' } : {}) } as never);
  return { b, state, asked, journal, advance, pinch, touch, timers };
}
const DECIDE = K.decideAfterMs + 10;

test('she decided to answer and one of you is busy: it waits, and is said as soon as there is room, with what it waited for', () => {
  for (const why of TOUCH_WAITS) {
    const r = brain(); r.state.room = why;
    r.pinch(); r.advance(DECIDE);
    assert.deepEqual([r.asked.length, r.journal.length], [0, 0], `${why}: waiting, nothing asked yet`);
    r.advance(5_000); assert.equal(r.asked.length, 0);
    r.state.room = null; r.advance(K.speakCheckMs);
    assert.equal(r.asked.length, 1, `${why}: said`);
    assert.deepEqual(r.journal.map(row => [row.kind, row.speak, row.why]), [['pinch', 'asked', why]]);
    r.advance(60_000); assert.equal(r.asked.length, 1, 'once');
  }
});

test('with room it is said at once, as before; the wait has an end; a real stop ends it at once and nothing is kept', () => {
  const free = brain(); free.touch('click'); free.advance(DECIDE);
  assert.deepEqual(free.journal.map(row => [row.speak, row.why]), [['asked', undefined]]);
  const refused = brain({ taken: () => false }); refused.touch('pull'); refused.advance(DECIDE);
  assert.deepEqual(refused.journal.map(row => [row.speak, row.why]), [['held', 'refused']], 'the inner loop did not take it (before: the row said she was asked)');
  const late = brain(); late.state.room = 'speaking'; late.touch('pull'); late.advance(DECIDE + K.speakWaitMs - 1_000);
  assert.equal(late.journal.length, 0);
  late.advance(2_000); assert.deepEqual(late.journal.map(row => [row.speak, row.why]), [['held', 'speaking']]);
  late.state.room = null; late.advance(30_000); assert.equal(late.asked.length, 0, 'too late to be about that touch');
  assert.ok(K.speakWaitMs >= 15_000 && K.speakWaitMs <= 20_000);
  for (const why of TOUCH_HELD_WHYS.filter(w => !isTouchWait(w))) {
    const stop = brain(); stop.state.room = why; stop.pinch(); stop.advance(DECIDE);
    assert.deepEqual(stop.journal.map(row => [row.speak, row.why]), [['held', why]], why);
    const turned = brain(); turned.state.room = 'typing'; turned.pinch(); turned.advance(DECIDE); turned.state.room = why; turned.advance(K.speakCheckMs);
    assert.deepEqual(turned.journal.map(row => row.why), [why], `${why} in the middle of the wait`);
    turned.state.room = null; turned.advance(30_000);
    assert.equal(turned.journal.length, 1); assert.ok(!turned.journal.some(row => row.speak === 'asked'));
  }
});

test('one wish at most: a newer touch takes its place; the same pinch going on is not rolled again; another character ends it', () => {
  const r = brain(); r.state.room = 'replying';
  r.pinch(); r.advance(DECIDE);
  r.pinch(); r.pinch(); r.advance(DECIDE);
  assert.equal(r.journal.length, 0, 'the same pinch (merged): still the one wish');
  r.touch('click'); r.advance(DECIDE);
  assert.deepEqual(r.journal.map(row => [row.kind, row.speak, row.why]), [['pinch', 'held', 'newer']]);
  r.state.room = null; r.advance(K.speakCheckMs);
  assert.deepEqual(r.asked.length, 1); assert.match(r.b.promptLine('gene'), /点了你/u);
  const other = brain(); other.state.room = 'typing'; other.pinch(); other.advance(DECIDE);
  other.state.character = 'fio-test'; other.state.room = null; other.advance(K.speakCheckMs);
  assert.deepEqual([other.asked.length, other.journal[0]?.why], [0, 'character']);
});

test('you speak first: your reply hears of the touch (pinch, click, pull) and the waiting wish goes; never twice', () => {
  for (const kind of ['pinch', 'click', 'pull'] as const) {
    const r = brain(); r.state.room = 'typing';
    if (kind === 'pinch') r.pinch(); else r.touch(kind);
    r.advance(DECIDE);
    const words = r.b.chatWords(kind === 'pinch' ? ['pinch'] : []);
    assert.match(words, /用户刚才/u, `${kind}: told in this turn`);
    r.state.room = null; r.advance(K.speakWaitMs + 1_000);
    assert.equal(r.asked.length, 0, `${kind}: she does not say it again`);
    assert.deepEqual(r.journal.map(row => [row.speak, row.why]), [['held', 'told']]);
  }
  // Your message goes out before she has even decided (within a second of the touch): the same.
  const early = brain(); early.state.room = 'replying'; early.pinch(); early.advance(300); early.b.chatWords(['pinch']); early.advance(DECIDE);
  early.state.room = null; early.advance(K.speakWaitMs);
  assert.deepEqual([early.asked.length, early.journal.map(row => row.why)], [0, ['told']]);
  early.pinch(); early.pinch(); early.advance(DECIDE);
  assert.equal(early.asked.length, 1, 'pinched on after that message: a new thing to answer');
  // A turn that told something else leaves the wish alone.
  const r = brain(); r.state.room = 'typing'; r.pinch(); r.advance(DECIDE);
  r.b.chatWords(['pat']); r.state.room = null; r.advance(K.speakCheckMs);
  assert.equal(r.asked.length, 1);
});

/** The turn as the app builds it: the real mood host (its note names the pinch as her last cause), her state's line and the brain. */
async function realTurn(run: (t: { pinch(): void; advance(ms: number): void; room(why: TouchHeldWhy | null): void; turn(): { note: string; body: string; contacts: readonly string[] };
  journal: TouchJournalRow[]; out(delivered: boolean): void; cues(): number }) => void, random = 0): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-touch-turn-'));
  const clock = { now: 1_000_000 }, box = { room: null as TouchHeldWhy | null }, timers: { at: number; run: () => void; id: number }[] = [], journal: TouchJournalRow[] = [], cues: string[] = [];
  let serial = 0;
  const host = new MoodHost(directory, view => { const cue = view.snapshot.cue; if (cue?.kind === 'speech' && !cues.includes(cue.id) && b.claims(cue)) { cues.push(cue.id); b.promptLine('gene'); } }, () => clock.now,
    { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  const b = new TouchBrain({ mood: () => host, dispositions: () => deriveDispositions(null), clock: () => clock.now, random: () => random, room: () => box.room, journal: row => { journal.push(row); },
    timers: { set: (go, ms) => { timers.push({ at: clock.now + ms, run: go, id: ++serial }); return serial; }, clear: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); } } });
  try {
    await host.load(); host.activate('gene'); host.setTouchPort(b.moodPort);
    const state = createHerState({ stage: { current: () => null } as never, capture: () => null, legacy: () => null, now: () => clock.now,
      contacts: () => b.untold(host.recentContacts()), body: (...turn) => b.chatWords(...turn) });
    run({ journal, room: why => { box.room = why; }, cues: () => cues.length, out: delivered => b.answered(cues.at(-1)!, delivered),
      pinch() {
        const sessionId = `p${++serial}`;
        host.interaction({ token: host.get().token, sessionId, type: 'phase', phase: 'cheek' }); clock.now += 1_500;
        host.interaction({ token: host.get().token, sessionId, type: 'cheek', id: `${sessionId}-r`, activeMs: 500 }); host.interaction({ token: host.get().token, sessionId, type: 'phase', phase: 'idle' });
      },
      advance(ms) {
        const end = clock.now + ms;
        for (;;) { timers.sort((x, y) => x.at - y.at); if (!timers[0] || timers[0].at > end) break; const due = timers.shift()!; clock.now = Math.max(clock.now, due.at); due.run(); }
        clock.now = end;
      },
      turn() { const note = host.chatContext(), told = state.chatTurn(note); return { note, body: told.body ?? '', contacts: told.contacts }; } });
  } finally { b.dispose(); await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}

test('you speak first after a pinch she wants to answer: the turn says "用户刚才……捏" in words, though the mood note names the pinch too', async () => {
  await realTurn(t => { // waiting for you to finish typing
    t.room('typing'); t.pinch(); t.advance(DECIDE);
    const turn = t.turn();
    assert.match(turn.note, /最近原因：有效捏脸/u, 'the case found in the isolated app');
    assert.match(turn.body, /用户刚才.*捏/u, 'before: only the cause in the note, and the reply passed the pinch over'); assert.deepEqual(turn.contacts, ['pinch']);
    t.room(null); t.advance(K.speakWaitMs + 1_000);
    assert.deepEqual([t.cues(), t.journal.map(row => row.why)], [0, ['told']], 'and not again by herself');
    assert.equal(t.turn().body, '', 'news once');
  });
  await realTurn(t => { t.room('replying'); t.pinch(); t.advance(300); assert.match(t.turn().body, /用户刚才.*捏/u, 'your message went out before she had decided'); t.room(null); t.advance(K.speakWaitMs); assert.equal(t.cues(), 0); });
  for (const why of ['night', 'cap', 'call'] as const) await realTurn(t => { // she may not say it by herself now: your next words get it
    t.room(why); t.pinch(); t.advance(DECIDE + (why === 'call' ? K.speakWaitMs : 0));
    assert.deepEqual(t.journal.map(row => [row.speak, row.why]), [['held', why]]); assert.match(t.turn().body, /用户刚才.*捏/u, why);
  });
  await realTurn(t => { t.pinch(); t.advance(DECIDE); assert.equal(t.cues(), 1); t.out(true); assert.equal(t.turn().body, '', 'she answered it herself'); });
  await realTurn(t => { t.pinch(); t.advance(DECIDE); t.out(false); assert.match(t.turn().body, /用户刚才.*捏/u, 'your message cut her answer off before it was out'); });
  await realTurn(t => { t.pinch(); t.advance(DECIDE); assert.equal(t.journal[0]?.speak, 'quiet'); assert.equal(t.turn().body, '', 'she let it pass: the mood note is enough, as before'); }, 0.999);
});

test('she answered the pinch with a line of her own: the next turn does not tell it again; a later pinch, or a line that never came out, is told', () => {
  const r = brain(), contact = (at: number) => ({ kind: 'pinch' as const, at });
  const at = r.state.clock; r.pinch(); r.advance(DECIDE);
  assert.match(r.b.promptLine('gene'), /捏/u);
  assert.deepEqual(r.b.untold([contact(at)]), [{ ...contact(at), owed: true }], 'not out yet: still owed');
  r.b.answered('another-cue', true); assert.equal(r.b.untold([contact(at)]).length, 1, 'only its own cue');
  r.b.answered('cue-1', true);
  assert.deepEqual(r.b.untold([contact(at), contact(at + 9_000)]), [contact(at + 9_000)]);
  const c = brain(); c.touch('click'); c.advance(DECIDE); c.b.promptLine('gene');
  c.b.answered('cue-1', false); // your message came first and ended it
  assert.match(c.b.chatWords([]), /点了你/u, 'before: her prompt had marked it told, so nobody answered it');
  const d = brain(); d.touch('click'); d.advance(DECIDE); d.b.promptLine('gene'); d.b.answered('cue-1', true);
  assert.equal(d.b.chatWords([]), '');
});

// ---------------------------------------------------------------- the inner loop

test('the inner loop asks the touch\'s own room for a touch, goes on through another touch, and says how it ended', async () => {
  const run = async (goesOn: boolean) => {
    const state = { now: 1_000_000 }, starts: unknown[] = [], done: [string, boolean][] = [], offered: string[] = [];
    let give!: (value: { text: string }) => void;
    const gate = new ProactiveSpeechGate(() => state.now); gate.setScope('scope');
    const loop = new InnerLoop({ gate, clock: () => state.now, createId: () => 'line-1', enabled: () => true,
      canStart: focus => { starts.push(focus); return focus === 'touch'; }, current: focus => focus === 'touch' && goesOn, holds: () => true,
      scope: () => ({ characterId: 'gene', gateScope: 'scope' }), parameters: () => DEFAULT_MOOD_PARAMETERS, quiet: () => ({ asleep: false, drowsy: false, night: false, quiet: false }),
      prompt: () => 'prompt', decide: () => new Promise(resolve => { give = resolve as never; }), realize() {}, releaseSpeech() {}, touch: { done: (id, delivered) => { done.push([id, delivered]); }, byHand: () => true },
      offer: message => { offered.push(message.id); }, present: async () => true, presentationCurrent: () => true, cancelOffer() {}, archive: async () => {} });
    const cue: MoodCue = { id: 'touch-cue', kind: 'speech', at: state.now, until: state.now + 3_000 };
    assert.equal(loop.touchBlock(), null);
    assert.equal(loop.offerOpportunity({ ...cue, id: 'own' }), false, 'an ordinary opportunity asks the ordinary gate');
    assert.equal(loop.offerOpportunity({ ...cue }, 'touch'), true);
    assert.equal(loop.answeringTouch, true); assert.equal(loop.touchBlock(), 'her-line', 'another touch waits for this one');
    await flush(); give?.({ text: '{"action":"speak","text":"又捏我。"}' }); await flush();
    if (offered.length) await loop.ack(offered[0]);
    await flush(); loop.sweep(); await flush();
    const out = { starts, done, offered, answering: loop.answeringTouch };
    loop.dispose(); gate.dispose();
    return out;
  };
  const said = await run(true);
  assert.ok(said.starts.includes('touch')); assert.equal(said.offered.length, 1); assert.deepEqual(said.done, [['touch-cue', true]]); assert.equal(said.answering, false);
  const typed = await run(false); // you began to type while she was thinking
  assert.equal(typed.offered.length, 0); assert.deepEqual(typed.done, [['touch-cue', false]]);
});

test('the inner loop\'s own reasons, read without taking anything: night, no speech for this card', () => {
  const quiet = { asleep: false, drowsy: false, night: false, quiet: false }, parameters = { p: DEFAULT_MOOD_PARAMETERS };
  const gate = new ProactiveSpeechGate(() => 1); gate.setScope('scope');
  const loop = new InnerLoop({ gate, clock: () => 1_000_000, enabled: () => true, canStart: () => true, current: () => true, scope: () => ({ characterId: 'gene', gateScope: 'scope' }),
    parameters: () => parameters.p, quiet: () => quiet, prompt: () => '', decide: async () => ({ text: '' }), realize() {}, releaseSpeech() {}, offer() {}, present: async () => true,
    presentationCurrent: () => true, archive: async () => {} } as never);
  assert.equal(loop.touchBlock(), null);
  quiet.quiet = true; assert.equal(loop.touchBlock(), 'night'); quiet.quiet = false;
  parameters.p = { ...DEFAULT_MOOD_PARAMETERS, frequency: { ...DEFAULT_MOOD_PARAMETERS.frequency, speechPerHour: 0 } };
  assert.equal(loop.touchBlock(), 'cap');
  loop.dispose(); gate.dispose();
});

// ---------------------------------------------------------------- the journal

test('the journal row says the true reason in plain words, a closed word only, both languages', () => {
  const row = { type: 'touch', characterId: 'gene', kind: 'pinch', part: 'face', where: 'unbound', count: 1, face: 'smile', reaction: null, speak: 'held', chance: 3 } as const;
  const build = (extra: object) => buildJournalEntry({ ...row, ...extra } as never, 1_000_000 as never) as any;
  const zh = (text: string, ...values: readonly unknown[]) => text.replace(/\{(\d)\}/gu, (_m, i) => String(values[Number(i)]));
  for (const why of TOUCH_HELD_WHYS) {
    const held = build({ why }); assert.equal(held?.why, why);
    assert.ok(describeJournalEntry(held, zh).length > describeJournalEntry(build({}), zh).length, why);
    assert.doesNotMatch(describeJournalEntry(held, zh), /[a-z]{3,}-|undefined/u);
  }
  assert.match(describeJournalEntry(build({ why: 'speaking' }), zh), /她的话还没读完/u);
  assert.match(describeJournalEntry(build({ speak: 'asked', why: 'speaking' }), zh), /先等了一下/u);
  assert.equal(build({ why: 'something you said' }), null, 'never text');
  assert.equal(build({ speak: 'quiet', why: 'speaking' }), null, 'a reason only when she wanted to speak');
  const en = (text: string, ...values: readonly unknown[]) => { assert.ok(text in EN || !/[一-鿿]/u.test(text), 'no English: ' + text); return zh(EN[text] ?? text, ...values); };
  for (const why of TOUCH_HELD_WHYS) for (const speak of ['held', 'asked']) assert.doesNotMatch(describeJournalEntry(build({ why, speak }), en), /[一-鿿]/u, why);
});

// What the user told one character stays with her. The small background model keeps a process ready between messages and that process remembers what it was asked;
// the reason it writes for a change of mood is shown to the user and goes into the next prompt of whoever it is about. So a process hears one character only
// (electron/initiative/inner-loop/warm-line.ts `whose`). Everything said here is made up; no model is asked.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { SpeakOnlyJudge, type SpeakOnlyEmojiPort } from '../electron/brain/speak-only/judge-host';
import { speakOnlyAppJudge } from '../electron/brain/speak-only/wiring';
import type { WarmProcess } from '../electron/initiative/inner-loop/warm-line';
import { createReactions, type ReactionMoodPort } from '../electron/mood/reactions/wiring';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import type { MoodView } from '../shared/mood/mood-runtime';
import type { MoodReactionPort } from '../shared/behaviors/reactions/interface';
import { MoodHost } from '../electron/mood';
import { evaluate } from './helpers/chat-world';
import { wiringFunction } from './helpers/wiring-source';

const TOLD = '那部片子里有个割腕的镜头', LATER = '今天的面包烤糊了', none = '{"event":"none","reactions":[],"delta":{},"confidence":0.9}';
const settle = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
const never = new AbortController().signal;

/** Processes that answer at once, or when `hold` is let go. */
async function world(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'warm-one-'));
  const heard: string[][] = [], alone: string[] = [], state = { front: 'ling', now: 1_700_000_000_000, hold: null as Promise<void> | null, holdAlone: null as Promise<void> | null, broken: false, starts: 0, port: null as MoodReactionPort | null };
  let timers: { at: number; fn: () => void; id: number }[] = [], next = 0;
  const advance = async (ms: number) => { const end = state.now + ms; for (;;) { await settle(); timers.sort((a, b) => a.at - b.at || a.id - b.id); const due = timers[0]; if (!due || due.at > end) break; timers.shift(); state.now = Math.max(state.now, due.at); due.fn(); } state.now = end; await settle(); };
  const start = async (): Promise<WarmProcess> => {
    state.starts++; if (state.broken) throw new Error('it does not start');
    const lines: string[] = []; heard.push(lines);
    const process = { alive: true, busy: false, settled: async () => {}, close() { process.alive = false; },
      async runTurn(line: string, _signal: AbortSignal, emit: (type: 'delta', text: string) => void) { lines.push(line); process.busy = true; await state.hold; process.busy = false; emit('delta', none); return { output: none, superseded: false }; } };
    return process;
  };
  const view = () => ({ characterId: state.front, expressions: true, parameters: DEFAULT_MOOD_PARAMETERS, snapshot: { primary: 'calm', values: { ...DEFAULT_MOOD_PARAMETERS.baseline }, phase: 'idle', intensity: DEFAULT_MOOD_PARAMETERS.intensity, blush: null }, fatigue: { phase: 'awake' } }) as unknown as MoodView;
  const mood = { get: view, isTestMoodActive: () => false, setReactionPort: (port: MoodReactionPort | null) => { state.port = port; }, reactionBlush: () => ({ done: true }), lift: () => {} } as unknown as ReactionMoodPort;
  const app = createReactions({ directory: () => directory, defaultEnabled: true, mood: () => mood, persona: () => '', petVisible: () => true, available: () => true, actions: () => null, stage: () => true, chatBusy: () => false, // no-pet-ok: the port's own name
    ask: async prompt => { alone.push(prompt); await state.holdAlone; return none; },
    warmLine: { binary: async () => 'x', clock: () => state.now, timers: { set: (fn, ms) => { const id = ++next; timers.push({ at: state.now + Math.max(0, ms), fn, id }); return id; }, clear: id => { timers = timers.filter(one => one.id !== id); } }, startProcess: start } });
  t.after(async () => { await app.dispose(); await rm(directory, { recursive: true, force: true }); });
  await app.load(); app.setEnabled(true); await advance(20_000);
  assert.equal(heard.length, 1, 'one process is ready');
  const react = (words: string) => app.host['options'].ask(words, app.host.systemPrompt, never);
  const options = speakOnlyAppJudge(true, async prompt => { alone.push(prompt); return none; }, () => app.speakOnlyWarm(), { offered: () => [], send: () => {} } as unknown as SpeakOnlyEmojiPort)!;
  const judge = new SpeakOnlyJudge(options);
  const book = async (id: string, characterId: string, userText: string) => { judge.heard(characterId, id); await judge.judge(id, { characterId, userText, reply: '嗯。', persona: '', moodNow: '' } as Parameters<SpeakOnlyJudge['judge']>[1]); };
  return { heard, alone, state, advance, react, book, judge, options, where: (words: string) => heard.findIndex(lines => lines.some(line => line.includes(words))), app };
}

test('after a change of character the next one is not judged where the last one was heard', async t => {
  const w = await world(t);
  await w.react(TOLD); await w.book('a1', 'ling', TOLD);
  assert.equal(w.heard[0]!.length, 2, 'the reaction and the book of one character share the process');
  w.state.front = 'yan';
  await w.react(LATER); await w.book('b1', 'yan', LATER);
  assert.equal(w.heard[0]!.length, 2, 'the old process hears nothing of her');
  assert.equal(w.alone.filter(prompt => prompt.includes(LATER)).length, 2, 'both were asked alone');
  assert.ok(w.alone.every(prompt => !prompt.includes(TOLD)));
  await w.advance(40_000);
  assert.equal(w.heard.length, 2, 'a fresh process is started for her when it is quiet');
  await w.react(`${LATER}二`); await w.book('b2', 'yan', `${LATER}三`);
  assert.equal(w.heard[1]!.length, 2);
  assert.ok(w.heard[1]!.every(line => !line.includes('割腕')));
});

test('somebody else on stage: her book is not kept where the one in front was heard, and her words do not get in there', async t => {
  const w = await world(t);
  await w.react(TOLD);
  await w.book('c1', 'yan', LATER);
  assert.equal(w.where(LATER), -1); assert.equal(w.alone.filter(prompt => prompt.includes(LATER)).length, 1);
  await w.options.playful!('她们在说面包', 'system', never, 'yan');
  assert.equal(w.where('面包'), -1, 'nor the question whether they are playing');
  await w.options.ask('不知道是谁的', 'system', never);
  assert.equal(w.where('不知道是谁的'), -1, 'a call that does not say whose it is never goes to a process that remembers');
  await w.book('a2', 'ling', `${TOLD}二`);
  assert.equal(w.heard[0]!.length, 2, 'the one in front keeps hers');
});

test('a call that waited in the row while the character changed is asked alone', async t => {
  const w = await world(t);
  let go = () => {}; w.state.hold = new Promise(resolve => { go = resolve; });
  const first = w.react(TOLD); await settle();
  const second = w.react(`${TOLD}二`); await settle();
  w.state.front = 'yan'; w.state.hold = null; go();
  await Promise.all([first, second]);
  assert.equal(w.heard[0]!.length, 1); assert.equal(w.alone.filter(prompt => prompt.includes(`${TOLD}二`)).length, 1);
  await w.advance(40_000); await w.react(LATER);
  assert.equal(w.heard.length, 2); assert.ok(w.heard[1]!.every(line => !line.includes('割腕')));
});

test('nor does a call that still waits get into the fresh process that was started for the next one meanwhile', async t => {
  const w = await world(t);
  let go = () => {}, goAlone = () => {}; w.state.hold = new Promise(resolve => { go = resolve; }); w.state.holdAlone = new Promise(resolve => { goAlone = resolve; });
  const calls = [w.react(TOLD)]; await settle();
  calls.push(w.react(`${TOLD}二`), w.react(`${TOLD}三`)); await settle();
  w.state.front = 'yan'; w.state.hold = null; go(); await settle();
  assert.equal(w.alone.length, 1, 'the second is asked alone, and takes its time');
  await w.advance(40_000);
  assert.equal(w.heard.length, 2, 'meanwhile a process is ready for the next one');
  w.state.holdAlone = null; goAlone();
  // An answer for every one of them: the danger in what was told last is still judged after the change of character.
  assert.deepEqual(await Promise.all(calls.map(call => call.catch(() => 'lost'))), [none, none, none]);
  assert.equal(w.heard[1]!.length, 0, 'it heard nothing of what was told to the last one');
  assert.equal(w.alone.length, 2);
});

test('what the user deleted is not in its sight: it closes and hears no more, also when a call runs at that moment', async t => {
  const w = await world(t);
  w.app.forgetHeard(); await w.react(TOLD);
  assert.equal(w.heard[0]!.length, 1, 'one that has heard nothing stays');
  w.app.forgetHeard(); await w.react(LATER);
  assert.equal(w.heard[0]!.length, 1); assert.equal(w.alone.length, 1, 'the next message does not wait for a fresh one');
  await w.advance(20_000);
  let go = () => {}; w.state.hold = new Promise(resolve => { go = resolve; });
  const running = w.react(`${TOLD}二`); await settle();
  assert.equal(w.heard[1]!.length, 1, 'a fresh one answers again');
  w.app.forgetHeard();
  const waiting = w.react(`${LATER}二`); await settle();
  w.state.hold = null; go();
  assert.deepEqual(await Promise.all([running, waiting]), [none, none], 'the call under way ends as it is');
  assert.equal(w.heard[1]!.length, 1); assert.equal(w.alone.length, 2);
  await w.advance(20_000); await w.react(`${LATER}三`);
  assert.equal(w.heard.length, 3); assert.ok(w.heard[2]!.every(line => !line.includes('割腕')));
});

test('three failures in a row: it does not try all the time, but it does try again', async t => {
  const w = await world(t);
  w.state.broken = true;
  w.app.forgetHeard(); await w.react(TOLD); w.app.forgetHeard(); // gone; from here every start fails
  await w.advance(5 * 60_000);
  assert.equal(w.state.starts, 4, 'the first one and three that failed');
  await w.advance(10 * 60_000); w.app.userTurn('m9', LATER);
  assert.equal(w.state.starts, 5, 'one try in ten minutes');
  w.state.broken = false;
  await w.advance(10 * 60_000); await w.react(LATER);
  assert.equal(w.heard.at(-1)!.length, 1, 'it answers from a ready process again, without a restart of the app');
});

test('the wiring: a deleted line, recording switched off and what she read being deleted each tell it', () => {
  let forgotten = 0;
  const hear: Record<string, () => void> = {}, nothing = () => {};
  evaluate(`${wiringFunction('attachMood')}\nattachMood(companion); return true;`, { recordingKnown: () => true, onRecordingChanged: nothing, reactions: { attach: nothing, forgetHeard: () => { forgotten++; } }, moodJudge: { host: { view: () => null }, noteMood: nothing }, bodyActsNoted: nothing,
    onRecordingOff: (run: () => void) => { hear.off = run; }, onReadGone: (run: () => void) => { hear.read = run; }, besideNow: nothing, besideOver: nothing, besideClockMoved: nothing, togetherClockMoved: nothing, notThere: nothing, stageMoods: null,
    poseSensing: null, lastWordAt: nothing, voiceFollowsFace: nothing, proactiveSpeechGate: { clockMoved: nothing }, innerLoopHost: { clockMoved: nothing }, userActivity: null, touchBrain: null,
    companion: { currentScope: () => ({}), memory: { onTurnsRemoved: (run: () => void) => { hear.turns = run; } },
      mood: { nights: {}, worry: { kept: { from: nothing } }, recordingChanged: nothing, setMoodJudgeSource: nothing, setJudgeObserver: nothing, onClockMoved: nothing, company: { besideFrom: nothing, awayFrom: nothing, wordsFrom: nothing } } } });
  for (const [at, which] of ['turns', 'off', 'read'].entries()) { assert.equal(typeof hear[which], 'function', which); hear[which]!(); assert.equal(forgotten, at + 1, which); }
});

test('another character comes to the front: her process is made at once, not at the next look half a minute later', async t => {
  const w = await world(t);
  await w.react(TOLD); await w.advance(6_000); // the look after the call: all well, the next one is half a minute away
  w.state.front = 'yan'; w.state.port!.front!();
  await w.advance(1_000);
  assert.equal(w.heard.length, 2, 'hers is being made while the user is still typing');
  await w.advance(5_000); await w.react(LATER);
  assert.equal(w.heard[1]!.length, 1, 'and it takes her first message'); assert.equal(w.alone.length, 0);
  w.state.front = 'ling'; w.state.port!.front!(); w.state.front = 'yan'; w.state.port!.front!();
  await w.advance(1_000);
  assert.equal(w.heard.length, 2, 'there and back in a moment: hers is still hers');
});

test('the moods tell it: once for a change of character, not for the same one again', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-hearts-front-')), mood = new MoodHost(directory, () => {}, () => 1_000_000); let told = 0;
  t.after(async () => { await mood.flush(); await rm(directory, { recursive: true, force: true }); });
  await mood.load();
  mood.activate('ling'); mood.setReactionPort({ ownsBlush: () => false, appraisal: (_id, _to, delta) => delta, observe: () => {}, front: () => { told++; assert.equal(mood.activeCharacterId, 'yan', 'she is in front already'); } });
  mood.activate('yan'); mood.activate('yan');
  assert.equal(told, 1);
});

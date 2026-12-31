// 2026-12-22 (user chose 「轻声回应」): at night (by default about 22:26 to 07:34) or while she is drowsy, a touch of yours may be answered
// aloud once, as by day, only softer. Asleep and everything she starts by herself stay as quiet as before.
// Record: docs/claude/2026-12-22-night-touch.md.
import test from 'node:test';
import { within } from './helpers/until';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { createHerState } from '../electron/mood/her-state-host';
import { TouchBrain } from '../electron/mood/touch/brain';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { innerLineEvent } from '../electron/initiative/inner-loop/line-event';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { TOUCH_RESPONSE_KNOBS as K } from '../shared/behaviors/touch-response/knobs';
import { lineVoice, softTouchFact, softTouchNow, touchStopsAtQuiet } from '../shared/behaviors/touch-response/night';
import { touchRoom } from '../shared/behaviors/touch-response/room';
import { DEFAULT_MOOD_PARAMETERS, type MoodCue } from '../shared/foundation/mood';
import { FixedBlush } from '../shared/behaviors/blush/fake';
import { FixedBoredomTiming } from '../shared/behaviors/boredom-timing/fake';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import type { FatiguePhase } from '../shared/mood/fatigue';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { HeldLines } from '../src/brain/held-lines';
import { sayInitiative } from '../src/voice/say-initiative';
import { pauseAudioWorld } from './helpers/feed-pause-audio';
import { flush as audioFlush } from './helpers/r02-audio-world';

const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const AWAKE = { asleep: false, drowsy: false, night: false, quiet: false };

test('the rule: only your own touch, at night or drowsy, not asleep; an unreadable clock and sleep still stop it', () => {
  const night = { ...AWAKE, night: true, quiet: true }, drowsy = { ...AWAKE, drowsy: true, quiet: true }, asleep = { ...night, asleep: true };
  assert.equal(softTouchNow(night, true), true);
  assert.equal(softTouchNow(drowsy, true), true);
  assert.equal(softTouchNow(AWAKE, true), false, 'by day it is an ordinary line');
  assert.equal(softTouchNow(asleep, true), false);
  assert.equal(softTouchNow(night, false), false, 'something she noticed by herself is her own line');
  assert.equal(touchStopsAtQuiet(night), false);
  assert.equal(touchStopsAtQuiet(drowsy), false);
  assert.equal(touchStopsAtQuiet(asleep), true);
  assert.equal(touchStopsAtQuiet({ ...AWAKE, quiet: true }), true, 'the clock could not be read: quiet');
  assert.equal(softTouchFact(night), '现在是深夜。');
  assert.equal(softTouchFact(drowsy), '你现在很困。');
  assert.equal(softTouchFact({ ...night, drowsy: true }), '现在是深夜，你现在很困。');
});

interface Offer { text: string; soft: boolean }
interface Night {
  clock: { now: number }; offers: Offer[]; prompts: string[]; rest: () => number;
  pinch(): Promise<void>; turn(): string; own(id: string, focus?: 'mood' | 'play' | 'touch'): boolean;
}
/** The real mood host, touch brain and inner loop (electron/initiative/inner-loop/host.ts), at a chosen hour and phase. */
async function night(options: { minute?: number | (() => number); phase?: FatiguePhase | (() => FatiguePhase); answer?: string; quietSince?: boolean; thinking?: () => void }, run: (n: Night) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-night-touch-'));
  const clock = { now: 1_000_000 }, timers: { at: number; run: () => void; id: number }[] = [], offers: Offer[] = [], prompts: string[] = [];
  let serial = 0;
  const host = new MoodHost(directory, view => { const cue = view.snapshot.cue; if (cue?.kind === 'speech' && brain.claims(cue)) inner.loop.offerOpportunity(cue, 'touch'); }, () => clock.now,
    { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  const gate = new ProactiveSpeechGate(() => clock.now); gate.setScope('g');
  const surface = { waitForPresentation: async () => true, isPresentationCurrent: () => true };
  const brain: TouchBrain = new TouchBrain({ mood: () => host, dispositions: () => deriveDispositions(null), clock: () => clock.now, random: () => 0,
    // The room's two facts that come from the inner loop, as electron/wiring/touch-room-wiring.ts reads them.
    room: () => { const block = inner.loop.touchBlock(), mood = host.touchBlock('capped', { gapMs: K.answerGapMs, perHour: K.answerPerHour });
      return touchRoom({ on: true, asleep: inner.loop.asleep(), onScreen: true, away: null, claudeReady: true, night: block === 'night', cap: mood === 'cap', touchCap: mood === 'touch-cap',
        contact: mood === 'contact', game: false, call: false, talking: false, typing: false, replying: false, speaking: false, herLine: block === 'her-line', reunion: false, cue: mood === 'cue' }); },
    taken: () => inner.loop.answeringTouch,
    timers: { set: (go, ms) => { timers.push({ at: clock.now + ms, run: go, id: ++serial }); return serial; }, clear: id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); } } });
  const inner = createInnerLoopHost({
    gate, clock: () => clock.now, setting: () => true, expressions: () => true, canExpress: () => true, current: () => true,
    characterId: () => 'gene', gateScope: () => 'g', parameters: () => DEFAULT_MOOD_PARAMETERS, fatiguePhase: () => (typeof options.phase === 'function' ? options.phase() : options.phase) ?? 'awake',
    context: { localMinute: () => (typeof options.minute === 'function' ? options.minute() : options.minute) ?? 23 * 60 + 30, persona: () => '你是 Gene。', language: () => '', mood: () => '平静。', lastInteractionAt: () => options.quietSince ? null : clock.now,
      profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '', touch: id => brain.promptLine(id) },
    touch: { free: () => true, goesOn: () => true, done: (id, delivered) => brain.answered(id, delivered), byHand: id => brain.answersHand(id) },
    play: { eligible: () => true, invited() {} }, random: () => 0, decide: async prompt => { prompts.push(prompt); options.thinking?.(); return { text: options.answer ?? '{"action":"speak","text":"嗯……别捏。"}' }; },
    realize() {}, releaseSpeech() {}, offer: (message, soft) => { offers.push({ text: message.text, soft: soft === true }); queueMicrotask(() => void inner.loop.ack(message.id)); }, cancelOffer() {},
    surface: () => surface, restReminderFile: () => path.join(directory, 'inner-loop-state.json'),
    presentationIdentity: () => 'id', archive: async () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged() {},
  });
  try {
    await host.load(); host.activate('gene'); host.setTouchPort(brain.moodPort);
    const state = createHerState({ stage: { current: () => null } as never, capture: () => null, legacy: () => null, now: () => clock.now,
      contacts: () => brain.untold(host.recentContacts()), body: (...turn) => brain.chatWords(...turn) });
    const advance = (ms: number) => {
      const end = clock.now + ms;
      for (;;) { timers.sort((a, b) => a.at - b.at); if (!timers[0] || timers[0].at > end) break; const due = timers.shift()!; clock.now = Math.max(clock.now, due.at); due.run(); }
      clock.now = end;
    };
    // Start the first read here: used() treats an unresolved night as already spent.
    assert.equal(await within(inner.reminders!.load()), undefined, 'the reminder night was read');
    await run({ clock, offers, prompts, rest: () => Number(inner.loop.restReminderDue()),
      async pinch() {
        const sessionId = `p${++serial}`;
        host.interaction({ token: host.get().token, sessionId, type: 'phase', phase: 'cheek' }); clock.now += 1_500;
        host.interaction({ token: host.get().token, sessionId, type: 'cheek', id: `${sessionId}-r`, activeMs: 500 }); host.interaction({ token: host.get().token, sessionId, type: 'phase', phase: 'idle' });
        advance(K.decideAfterMs + 10); await flush(); await flush();
      },
      turn() { return state.chatTurn(host.chatContext()).body ?? ''; },
      own(id, focus) { return inner.loop.offerOpportunity({ id, kind: 'speech', at: clock.now, until: clock.now + 3_000 } as MoodCue, focus); },
    });
  } finally { brain.dispose(); inner.loop.dispose(); gate.dispose(); await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}

test('night and drowsy: your pinch is answered aloud, softly; she is told the fact and nothing about how to say it', async () => {
  for (const [options, fact] of [[{ minute: 23 * 60 + 30 }, '现在是深夜。'], [{ minute: 15 * 60, phase: 'drowsy' as const }, '你现在很困。']] as const) {
    await night(options, async n => {
      await n.pinch();
      assert.deepEqual(n.offers, [{ text: '嗯……别捏。', soft: true }], fact);
      const prompt = n.prompts[0];
      assert.match(prompt, /用户刚才.*捏/u);
      assert.ok(prompt.includes(fact), fact);
      assert.doesNotMatch(prompt, /小声|轻声|不要大声|该安静|不能说话|提醒用户早点休息/u);
      assert.doesNotMatch(prompt, /invite/u, 'no game is offered along with it at night');
    });
  }
  await night({ minute: 15 * 60 }, async n => {
    await n.pinch();
    assert.deepEqual(n.offers, [{ text: '嗯……别捏。', soft: false }], 'by day: at your usual level');
    assert.doesNotMatch(n.prompts[0], /现在是深夜。|你现在很困。/u);
    assert.match(n.prompts[0], /invite/u, 'by day a touch may still turn into an invitation, as before');
  });
});

test('touched just before night or before she grew drowsy, answered after it: the line is soft; begun at night, it stays soft', async () => {
  for (const [from, to] of [[22 * 60 + 20, 22 * 60 + 40], [23 * 60 + 30, 12 * 60]] as const) {
    let minute: number = from;
    await night({ minute: () => minute, thinking: () => { minute = to; } }, async n => {
      await n.pinch();
      assert.deepEqual(n.offers, [{ text: '嗯……别捏。', soft: true }], `${from} -> ${to}`);
    });
  }
  let phase: FatiguePhase = 'awake';
  await night({ minute: 15 * 60, phase: () => phase, thinking: () => { phase = 'drowsy'; } }, async n => {
    await n.pinch();
    assert.deepEqual(n.offers, [{ text: '嗯……别捏。', soft: true }]);
  });
});

test('the small window reads a marked line softly and an unmarked one at your level', () => {
  const voice = { volume: 0.8 }, said: { text: string; volume: number; replyId: string }[] = [];
  const speech = { speak: (text: string, config: { readonly volume: number }, context: { replyId: string }) => { said.push({ text, volume: config.volume, replyId: context.replyId }); } };
  sayInitiative(speech, voice, { message: { id: 'a', text: '嗯。' }, soft: true });
  sayInitiative(speech, voice, { message: { id: 'b', text: '好。' } });
  assert.deepEqual(said.map(s => [s.text, s.replyId]), [['嗯。', 'a'], ['好。', 'b']]);
  assert.ok(said[0].volume < 0.8 * 0.6, 'clearly quieter');
  assert.equal(said[1].volume, 0.8);
});

test('asleep: she says nothing and no model is asked', async () => {
  for (const phase of ['asleep', 'micro-awake'] as const) await night({ phase }, async n => {
    await n.pinch();
    assert.deepEqual([n.offers, n.prompts], [[], []]);
    assert.equal(n.own('asleep-touch', 'touch'), true, 'taken as silence');
    assert.deepEqual(n.prompts, []);
  });
});

test('what she starts by herself at night is as quiet as before, even right after your touch', async () => {
  await night({ answer: '{"action":"speak","text":"在吗"}', quietSince: true }, async n => { // (the night's one rest reminder is another, older rule: not due here)
    await n.pinch(); n.offers.length = 0; n.prompts.length = 0;
    for (const [id, focus] of [['mood-1', 'mood'], ['play-1', 'play'], ['noticed-1', 'touch']] as const) {
      n.clock.now += 3_600_000;
      n.own(id, focus); await flush();
    }
    assert.deepEqual(n.offers, [], 'no line: her feeling, a game, and something she noticed you do (not a touch)');
    for (const prompt of n.prompts) assert.doesNotMatch(prompt, /这次可以说话|现在是深夜。/u);
  });
});

test('the answer to a touch spends no rest reminder', async () => {
  await night({}, async n => {
    assert.equal(n.rest(), 1);
    await n.pinch();
    assert.equal(n.offers.length, 1);
    assert.equal(n.rest(), 1, 'the one gentle reminder of the night is still hers');
  });
});

test('the same spacing as by day in the small window: not again within three minutes; and never said twice', async () => {
  await night({}, async n => {
    await n.pinch(); assert.equal(n.offers.length, 1);
    n.clock.now += 150_000; await n.pinch(); // long enough that she wants to (day or night alike), short of the three minutes
    assert.equal(n.offers.length, 1, 'two and a half minutes later: the answers’ own spacing holds');
    assert.match(n.turn(), /用户刚才.*捏/u, 'so your next words hear of it');
    n.clock.now += K.answerGapMs; await n.pinch();
    assert.equal(n.offers.length, 2);
  });
  await night({ answer: '{"action":"none"}' }, async n => {
    await n.pinch(); assert.deepEqual(n.offers, []);
    assert.match(n.turn(), /用户刚才.*捏/u, 'she chose not to: the next turn is told, as by day');
  });
});

test('the line reaches the page marked soft, at home and while she is out', async () => {
  const message = { id: 'a', text: '嗯', origin: { kind: 'proactive' as const, id: 'a', at: 1, sources: ['inner' as const], labels: ['自己想说的'] } };
  assert.deepEqual(innerLineEvent(message, false, {}, false), { type: 'offer', message });
  assert.deepEqual(innerLineEvent(message, true, { held: true }, false), { type: 'offer', message, held: true, soft: true });
  assert.deepEqual(innerLineEvent(message, true, undefined, true), { type: 'offer', message, silent: true, soft: true });
  for (const soft of [true, false]) {
    const read: boolean[] = [];
    const lines = new HeldLines({ ackVision: async () => true, ackAmbient: async () => null, free: () => true, voiceOn: () => true,
      speak: async (_text, _context, how) => { read.push(how === true); }, stop() {}, ended() {}, rememberVision() {}, rememberAmbient() {} });
    lines.vision(innerLineEvent(message, soft, { held: true }, false)); await flush();
    assert.deepEqual(read, [soft]);
  }
});

// ---------------------------------------------------------------- the level

const usual = Object.freeze({ ...DEFAULT_SETTINGS.voice, enabled: true, volume: 0.8 });
const quiet = 0.8 * 10 ** (K.softAnswerDb / 20);

test('the knob: clearly quieter, only for the soft line, the settings untouched', () => {
  assert.ok(K.softAnswerDb <= -4 && K.softAnswerDb >= -16);
  assert.equal(lineVoice(usual, false), usual);
  assert.ok(Math.abs(lineVoice(usual, true).volume - quiet) < 1e-12);
  const settings = { volume: 1 };
  lineVoice(settings, true);
  assert.equal(settings.volume, 1, 'your setting is never written');
  assert.equal(lineVoice({ volume: 0 }, true).volume, 0);
  assert.equal(lineVoice({ volume: 0.5 }, true, 6).volume, 0.5, 'never louder than usual');
});

test('every voice path: this line at the night level, the next one at yours, also when your message cut it off', async () => {
  for (const provider of ['system', 'bailian', 'fish', 'instrument'] as const) {
    const levels: number[] = [];
    let ids = 0;
    const config = { ...DEFAULT_TTS_CONFIG, provider, apiHost: 'https://synthetic.invalid', apiKey: 'k' } as unknown as TtsConfig;
    const settings = { ...usual };
    const output = new VoiceOutput({
      getTtsConfig: () => config, getVoiceConfig: () => settings, createId: () => `id-${++ids}`,
      api: { async synthesizeSpeech() {}, async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent: () => () => {} },
      onSpeaking() {}, onError: message => assert.fail(message), wait: async () => {},
      createSystem: () => ({ voices: () => [], speak: (_text, how) => { levels.push(how.volume); return new Promise<void>(() => {}); }, stop() {} }),
      createPlayer: () => ({ finished: new Promise<void>(() => {}), begin: async (_id, volume) => { levels.push(volume!); }, accept: async () => {}, acceptSamples: async () => {}, stop() {}, dispose() {} }),
    });
    void output.speak('嗯，别捏。', lineVoice(settings, true), { replyId: 'night' }); await flush();
    output.stop('superseded'); // your message
    void output.speak('好，你说。', lineVoice(settings, false), { replyId: 'next' }); await flush();
    const reply = output.openReply(settings, 'reply-2');
    if (reply) { void reply.append('在听。', { replyId: 'reply-2', segmentIndex: 0 }); await flush(); }
    output.dispose();
    assert.ok(Math.abs(levels[0] - quiet) < 1e-12, `${provider}: the night line, ${levels[0]}`);
    assert.ok(levels.length >= 2 && levels.slice(1).every(level => level === usual.volume), `${provider}: every later line, ${levels.join(' ')}`);
  }
});

test('the loudness following does not pull it up: the same samples go out, through a lower gain', async t => {
  const world = pauseAudioWorld(t);
  const wave = Int16Array.from({ length: 4800 }, (_, i) => Math.round(Math.sin(i / 17) * 6000)), tone = Buffer.from(wave.buffer).toString('base64');
  const audio = new SharedAudioOutput({ createContext: world.createContext, now: world.now, timers: world.timers });
  const heard: { gain: number; peak: number }[] = [];
  for (const soft of [false, true, false]) {
    const player = new StreamingVoicePlayer({ onSpeaking() {}, output: audio, now: world.now, timers: world.timers });
    await player.begin('line', lineVoice(usual, soft).volume);
    void player.accept({ id: 'line', type: 'audio', format: 'pcm_s16le', sampleRate: 24000, channels: 1, data: tone } as never);
    await audioFlush(); await world.advance(20);
    const context = world.contexts[world.contexts.length - 1];
    const source = context.sources.at(-1)! as unknown as { buffer: { getChannelData?: () => Float32Array } };
    const samples = (source.buffer as { getChannelData(): Float32Array }).getChannelData?.() ?? new Float32Array(0);
    heard.push({ gain: context.gains.at(-1)!.gain.value, peak: samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0) });
    player.dispose();
  }
  audio.dispose();
  assert.ok(Math.abs(heard[1].gain - quiet) < 1e-12);
  assert.deepEqual([heard[0].gain, heard[2].gain], [usual.volume, usual.volume]);
  assert.equal(heard[1].peak, heard[0].peak, 'the leveller sets the same loudness; only the gain after it differs');
});

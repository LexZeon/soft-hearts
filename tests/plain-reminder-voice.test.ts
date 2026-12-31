/**
 * 2026-12-26 (docs/claude/2026-12-26-together-plainvoice.md): the plain reminder this computer words itself while Claude is out is never sent
 * to a voice that bills by the character. The real inner loop and reminder words, the real host voice wiring and speech runtime, and the real
 * window's choice of voice and player; the synthesizer only counts what it is asked for, the sound device is made up. No request is made.
 */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { innerLineEvent } from '../electron/initiative/inner-loop/line-event';
import type { InnerLoopMessage } from '../electron/initiative/inner-loop/inner-loop';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { CompletedReplySpeech } from '../electron/voice/completed-reply-speech';
import { FrozenReadingVoices } from '../electron/voice/frozen-reading-voices';
import { SpeechRuntime } from '../electron/voice/speech-runtime';
import { readingScope, readingVoice } from '../electron/voice/stage-voices';
import { characterSpeechPersona } from '../electron/voice/speech-persona';
import { completeReading, ReplySpeechStyles } from '../electron/mood/speech-emotion';
import * as sharedVoice from '../shared/voice';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { DEFAULT_TTS_CONFIG, type TtsConfig, type TtsProvider } from '../shared/voice/tts';
import { sayInitiative } from '../src/voice/say-initiative';
import { ownLineConfig } from '../src/voice/own-line-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { HeldLines } from '../src/brain/held-lines';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { VoiceOutput, type VoiceOutputEvent } from '../src/voice/VoiceOutput';
import { loadWithFakes, standIn } from './helpers/load-with-fakes';
import { pauseAudioWorld } from './helpers/feed-pause-audio';
import { flush } from './helpers/r02-audio-world';

const PLAIN = '到点了，你让我提醒你：关火', HERS = '该关火啦';
const WINDOW = 7;
const optional = async (file: string): Promise<Record<string, unknown>> => import(file).catch(() => ({}));

/** Her line as the companion window is offered it: the real inner loop, Claude out or answering. */
async function offered(claudeOut: boolean, how: 'known' | 'asked' = 'known') {
  const state = { now: 1_000_000 };
  const gate = new ProactiveSpeechGate(() => state.now); gate.setScope('g');
  const events: ReturnType<typeof innerLineEvent>[] = [];
  const host = createInnerLoopHost({
    gate, clock: () => state.now, setting: () => true, expressions: () => true, canExpress: () => !claudeOut || how === 'asked', current: () => true,
    characterId: () => 'c1', gateScope: () => 'g', parameters: () => DEFAULT_MOOD_PARAMETERS, fatiguePhase: () => 'awake',
    context: { localMinute: () => 14 * 60, persona: () => '角色卡', language: () => '', mood: () => '', lastInteractionAt: () => state.now - 600_000,
      profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
    moment: { current: () => ({ kind: 'reminder', quietOk: true }), promptLine: () => '', done: () => {} },
    plainReminder: { clear: () => true, out: () => claudeOut && how === 'known', line: () => PLAIN },
    decide: async () => { if (claudeOut) throw new Error("Can't reach the API server"); return { text: JSON.stringify({ action: 'speak', text: HERS }) }; },
    random: () => 0, realize: () => {}, releaseSpeech: () => {}, cancelOffer: () => {}, surface: () => null, presentationIdentity: () => 'p',
    offer: (message: InnerLoopMessage, soft?: boolean) => { events.push(innerLineEvent(message, soft === true, undefined, false)); },
    archive: async () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {},
  });
  assert.equal(host.loop.offerOpportunity({ id: 'cue1', kind: 'speech', at: state.now, until: state.now + 5_000 }, 'moment'), true);
  await flush();
  const event = events[0]!;
  assert.equal(event?.type, 'offer');
  return { host, event: event as Extract<typeof event, { type: 'offer' }> };
}

/** 声音's wiring as it is in the host, with a synthesizer that only counts. */
async function voiceHost(provider: TtsProvider, inner: unknown) {
  const requests: { provider: string; text: string }[] = [], events: { type: string; cancelled?: boolean; message?: string }[] = [];
  const settings = structuredClone(DEFAULT_SETTINGS) as any;
  const choose = (next: TtsProvider) => { settings.tts = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: next, apiHost: 'https://synthetic.invalid', apiKey: 'made-up', fishApiKey: 'made-up' }; card.voice = { provider: next, voiceId: 'made-up-voice' }; };
  const card = { id: 'c1', name: '阿一', personality: '', description: '', systemPrompt: '', voice: { provider, voiceId: 'made-up-voice' } };
  settings.voice.enabled = true; settings.voice.volume = 0.8;
  choose(provider);
  const handlers = new Map<string, (...args: any[]) => any>();
  const win = { webContents: { id: WINDOW, send: (channel: string, value: any) => { if (channel === 'desk:speech') events.push(value); } } };
  const wiring = loadWithFakes('electron/wiring/voice-wiring.ts', {
    electron: standIn({}),
    '../../shared/voice': sharedVoice,
    '../voice': standIn({ CompletedReplySpeech, FrozenReadingVoices, SpeechRuntime, readingScope, readingVoice, characterSpeechPersona,
      speechSynthesizer: () => async (config: TtsConfig, text: string) => { requests.push({ provider: config.provider, text }); } }),
    '../voice/billed-voice': await import('../electron/voice/billed-voice'),
    '../mood': standIn({ completeReading, ReplySpeechStyles }),
    './shell-wiring': standIn({ windows: () => [win], broadcast: () => {} }),
    './initiative-wiring': standIn({ innerLoopHost: inner }),
    './voice-call-ipc-wiring': standIn(), './reading-settlement-wiring': standIn(), './unbound-wiring': standIn({ unboundInputCall: () => standIn() }), './voice-keep-wiring': standIn({ wireVoiceKeep: () => standIn() }), './voice-shadow-wiring': standIn({ wireVoiceShadow: () => standIn() }),
  });
  const part = wiring.wireVoice({
    store: { current: settings, directory: 'tmp/none' }, characterCards: { getActive: () => card, getCard: () => card },
    companion: { currentScope: () => ({ characterId: 'c1' }), currentSpeechScope: () => 'scope', mood: { get: () => ({ snapshot: { context: 'neutral', primary: 'calm' }, characterId: 'c1' }) } },
    journalExtras: { readNotes: { numberOf() {}, offered() {}, whose() {} } }, appJournal: { record() {} }, media: {}, unbound: null, pet: null, controls: null, // no-pet-ok: the existing window field
    lastAmbientSpeech: null, lastVisionSpeech: { owner: WINDOW, id: 'cue1', guard: { canSpeak: () => true } },
    completedFatigueFeeling: () => undefined, syncFatigueActivity() {},
  });
  const capture = (name: string, run: (...args: any[]) => any) => { handlers.set(name, run); };
  part.register({ host: capture, scopedHost: capture });
  return { requests, events, settings, choose,
    begin: (id: string) => part.provides.beginInitiativeSpeech(WINDOW, id) as void,
    synthesize: (request: string, text: string, replyId: string) => handlers.get('synthesizeSpeech')!(WINDOW, request, text, { replyId }) as Promise<void> };
}

/** The window's own choice of voice (src/wiring/voice-wiring.ts speakingTtsConfig), its player and a made-up sound device. */
async function windowSide(t: TestContext, config: () => TtsConfig, host: Awaited<ReturnType<typeof voiceHost>>) {
  const w = pauseAudioWorld(t), errors: string[] = [], system: string[] = [];
  const page = loadWithFakes('src/wiring/voice-wiring.ts', {
    '../../shared/voice': sharedVoice,
    '../voice': standIn({ FishVoiceFallback, readingVoices: { speaking: () => null } }),
    '../voice/own-line-voice': await optional('../src/voice/own-line-voice'),
    './cards-wiring': standIn({ characterState: { activeId: 'c1', cards: [{ id: 'c1', name: '阿一', voice: { provider: config().provider, voiceId: 'made-up-voice' } }] } }),
    './settings-wiring': standIn({ settings: new Proxy({}, { get: (_target, key) => (host.settings as any)[key] }) }),
  });
  let listener: ((event: VoiceOutputEvent) => void) | null = null;
  const audio = new SharedAudioOutput({ createContext: w.createContext, now: w.now, timers: w.timers });
  const sent: Promise<void>[] = [];
  const output = new VoiceOutput({
    getTtsConfig: () => page.speakingTtsConfig(), getVoiceConfig: () => host.settings.voice,
    api: { async synthesizeSpeech(id, text, context) { const run = host.synthesize(id, text, context!.replyId); sent.push(run); await run; },
      async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent(callback) { listener = callback; return () => { listener = null; }; } },
    onSpeaking() {}, onError: message => errors.push(message), createId: () => 'q1', audio, now: w.now,
    createPlayer: callbacks => new StreamingVoicePlayer({ ...callbacks, now: w.now, timers: w.timers }),
    createSystem: () => ({ voices: () => [], speak: (text: string) => { system.push(text); return Promise.resolve(); }, stop() {} }),
  });
  t.after(() => { output.dispose(); audio.dispose(); });
  const run = async (ms = 8_000) => {
    for (let at = 0; at < ms; at += 20) { await w.advance(20); await new Promise(resolve => setImmediate(resolve)); }
    await Promise.allSettled(sent);
    for (const event of host.events.splice(0)) listener?.({ ...event, id: 'q1' } as VoiceOutputEvent);
    await flush();
  };
  /** How much made sound reached the device: her instrument voice, made in this window. */
  const sounded = () => w.contexts.flatMap(context => context.sources).filter(source => source.startAt >= 0 && (source.buffer?.duration ?? 0) > 0.2).length;
  return { output, errors, system, run, sounded };
}

async function read(t: TestContext, provider: TtsProvider, claudeOut: boolean, how: 'known' | 'asked' = 'known') {
  const line = await offered(claudeOut, how);
  const host = await voiceHost(provider, line.host);
  const page = await windowSide(t, () => host.settings.tts as TtsConfig, host);
  host.begin(line.event.message.id); // the host's acknowledgement of the shown bubble
  void sayInitiative(page.output, host.settings.voice, line.event).catch(() => {});
  await page.run();
  return { line, host, page };
}

for (const provider of ['bailian', 'fish'] as const) {
  for (const how of ['known', 'asked'] as const) {
    test(`${provider}, Claude out (${how}): the plain reminder is heard in her own instrument voice and nothing is asked of the paid one`, async t => {
      const r = await read(t, provider, true, how);
      assert.equal(r.line.event.message.text, PLAIN);
      assert.deepEqual(r.host.requests, []);
      assert.ok(r.page.sounded() > 0, 'still heard');
      assert.deepEqual(r.page.errors, []);
    });
  }
  test(`${provider}: a reminder she words herself is read in her usual voice, as before`, async t => {
    const r = await read(t, provider, false);
    assert.deepEqual(r.host.requests, [{ provider, text: HERS }]);
  });
  test(`${provider}: the host refuses the paid voice for the plain line even when a window asks for it`, async () => {
    const line = await offered(true);
    const host = await voiceHost(provider, line.host);
    host.begin(line.event.message.id);
    await host.synthesize('q9', PLAIN, line.event.message.id);
    assert.deepEqual(host.requests, []);
    assert.deepEqual(host.events.filter(event => event.type !== 'tone').map(event => [event.type, event.cancelled]), [['error', true]], 'ended quietly: nothing is said about it');
  });
  test(`${provider}: chosen after the line was offered with a free voice, it still is not asked`, async t => {
    const line = await offered(true);
    const host = await voiceHost('system', line.host);
    host.choose(provider);
    const page = await windowSide(t, () => host.settings.tts as TtsConfig, host);
    host.begin(line.event.message.id);
    void sayInitiative(page.output, host.settings.voice, line.event).catch(() => {});
    await page.run();
    assert.deepEqual(host.requests, []);
    assert.ok(page.sounded() > 0);
  });
}

test('a free voice reads the plain line as it is: the system voice stays the system voice, her instrument stays hers', async t => {
  await t.test('system', async t => {
    const r = await read(t, 'system', true);
    assert.deepEqual([r.page.system, r.host.requests, r.page.sounded()], [[PLAIN], [], 0]);
  });
  await t.test('instrument', async t => {
    const r = await read(t, 'instrument', true);
    assert.deepEqual([r.page.system, r.host.requests], [[], []]);
    assert.ok(r.page.sounded() > 0);
  });
});

test('reading aloud off: the plain line stays unread', async t => {
  const line = await offered(true);
  const host = await voiceHost('fish', line.host);
  host.settings.voice.enabled = false;
  const page = await windowSide(t, () => host.settings.tts as TtsConfig, host);
  void sayInitiative(page.output, host.settings.voice, line.event).catch(() => {});
  await page.run(2_000);
  assert.deepEqual([host.requests, page.system, page.sounded()], [[], [], 0]);
});

test('out on the full screen, the held plain line is read the same way; her own held line in her usual voice', async () => {
  for (const claudeOut of [true, false]) {
    const line = await offered(claudeOut);
    const said: unknown[] = [];
    const held = new HeldLines({ ackVision: async () => true, ackAmbient: async () => null, free: () => true, voiceOn: () => true,
      speak: async () => { said.push(ownLineConfig({ ...DEFAULT_TTS_CONFIG, provider: 'fish' }).provider); }, stop: () => {}, ended: () => {}, rememberVision: () => {}, rememberAmbient: () => {} });
    held.vision({ ...line.event, held: true });
    await flush();
    assert.deepEqual(said, [claudeOut ? 'instrument' : 'fish']);
  }
});

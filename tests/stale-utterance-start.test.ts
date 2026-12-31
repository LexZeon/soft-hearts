/**
 * 2026-12-19 (Codex T-1530; docs/claude/2026-12-19-audition-mouth-and-stale-start.md): speech A is stopped and B begins; A's engine then
 * reports `start` late. The stopped utterance still knew its own engine object, so the callback passed its identity check and spoke for
 * the whole reader: B's segment was booked heard, the speaking notice and the next segment fired before B's own start, and A's late end and
 * error polluted the diagnostics. A stopped utterance now loses its engine before the engine is cancelled: nothing it reports later counts.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import type { EmotionalVoicePlaybackState, VoicePlaybackEvent, VoicePlaybackMark } from '../src/voice/EmotionalVoice';
import { SpeechOutput } from '../src/voice/speech';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { engine, type Utterance } from './helpers/r02-speech-engine';
import { until as waitUntil } from './helpers/until';

type Late = Utterance & { onboundary: ((event?: unknown) => void) | null };

for (const late of ['start', 'end', 'error', 'boundary'] as const) {
  test(`a stopped utterance cannot signal the next one: late ${late}`, async t => {
    const e = engine(t);
    const events: string[] = [];
    const output = new SpeechOutput(active => events.push('speaking:' + active), {
      timers: e.timers, now: e.now,
      onTrack: fact => events.push('track:' + fact.type),
      onEvent: event => events.push('event:' + event.type),
    });
    const a = output.speak('上一句。', DEFAULT_SETTINGS.voice);
    const old = e.queued[0] as Late;
    output.stop();
    await a;
    const b = output.speak('下一句。', DEFAULT_SETTINGS.voice);
    await e.advance(100);
    const current = e.queued[1];
    assert.ok(current);
    events.length = 0;
    if (late === 'start') old.onstart?.();
    if (late === 'end') old.onend?.();
    if (late === 'error') old.onerror?.({ error: 'canceled' });
    if (late === 'boundary') old.onboundary?.();
    assert.deepEqual(events, []);
    e.start(current);
    e.end(current);
    await b;
    assert.deepEqual((events as string[]).filter(x => x.startsWith('speaking:')), ['speaking:true', 'speaking:false']);
    output.dispose();
  });
}

test('a normal handoff still completes once per sentence', async t => {
  const e = engine(t), starts: boolean[] = [];
  const output = new SpeechOutput(value => starts.push(value), { timers: e.timers, now: e.now });
  for (const text of ['第一句。', '第二句。']) {
    const done = output.speak(text, DEFAULT_SETTINGS.voice);
    const item = e.queued.at(-1)!;
    e.start(item); e.end(item);
    await done;
    item.onstart?.();
  }
  assert.equal(starts.filter(Boolean).length, 2);
  output.dispose();
});

const HUIHUI = 'Microsoft Huihui - Chinese (Simplified, PRC)';
test('read aloud: a late start of the stopped utterance does not book the next segment as heard early', async t => {
  const e = engine(t);
  e.synth.getVoices = () => [{ voiceURI: 'zh', lang: 'zh-CN', name: HUIHUI }] as SpeechSynthesisVoice[];
  const heard: string[] = [], speaking: boolean[] = [];
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true, voiceURI: 'zh', rate: 1 };
  const output = new VoiceOutput({
    getTtsConfig: () => ({ ...DEFAULT_TTS_CONFIG, provider: 'system' }), getVoiceConfig: () => voice,
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, onSpeechEvent: () => () => {} },
    onSpeaking: value => speaking.push(value), onError: () => {}, onSegmentHeard: f => heard.push(`${f.replyId}:${f.segmentIndex}:${f.phase}`),
    now: e.now, timers: e.timers,
    wait: ms => new Promise<void>(resolve => e.timers.set(resolve, ms)),
    createSystem: (onSpeaking, hooks) => new SpeechOutput(onSpeaking, { ...hooks, timers: e.timers, now: e.now }),
  });
  t.after(() => output.dispose());
  const a = output.speak('上一句。', voice, { replyId: 'a', segmentIndex: 0 });
  await e.advance(10);
  const old = e.queued[0] as Late;
  output.stop(); await a.catch(() => {});
  const b = output.speak('下一句。', voice, { replyId: 'b', segmentIndex: 0 });
  await e.advance(250);
  speaking.length = 0; heard.length = 0;
  old.onstart?.(); old.onend?.(); old.onerror?.({ error: 'canceled' });
  await e.advance(10);
  assert.deepEqual(heard, [], 'nothing of B is heard before B starts');
  assert.deepEqual(speaking, []);
  const current = e.queued.at(-1)!;
  assert.notEqual(current, old);
  e.start(current); await e.advance(50);
  assert.deepEqual(heard, ['b:0:start']);
  e.end(current); await e.advance(50);
  await b.catch(() => {});
  assert.deepEqual(heard, ['b:0:start', 'b:0:end']);
});

/** The instrument voice (I-299) plays through the cloud player: the stopped session's late marks are as harmless. */
test('instrument voice: a late audible mark of the stopped reading books nothing for the next one', async () => {
  const config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'instrument',
    voicePlan: { wanted: 'instrument', used: 'instrument', gender: 'female', systemVoiceURI: '', fallback: null, instrument: 'ocarina', instrumentPitch: 0 } } as unknown as TtsConfig;
  const voice = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true }; // the default style (I-299)
  type Callbacks = { onSpeaking(v: boolean): void; onState(s: EmotionalVoicePlaybackState): void; onError(m: string): void; onMark?(m: VoicePlaybackMark): void };
  const players: Player[] = [], heard: string[] = [];
  let clock = 0, ids = 0;
  class Player {
    samples = 0;
    private resolve!: () => void;
    readonly finished = new Promise<void>(done => { this.resolve = done; });
    constructor(readonly callbacks: Callbacks) { players.push(this); }
    async begin(): Promise<void> {}
    async accept(_e: VoicePlaybackEvent): Promise<void> {}
    async acceptSamples(): Promise<void> { this.samples++; }
    mark(kind: VoicePlaybackMark['kind'], tag: number): void { this.callbacks.onMark?.({ kind, tag, atMs: ++clock }); }
    stop(): void { this.resolve(); } dispose(): void { this.resolve(); }
  }
  const output = new VoiceOutput({
    getTtsConfig: () => config, getVoiceConfig: () => voice,
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent: () => () => {} },
    onSpeaking: () => {}, onError: () => {}, onSegmentHeard: f => heard.push(`${f.replyId}:${f.phase}`),
    createId: () => `id-${++ids}`, now: () => clock,
    createSystem: () => ({ voices: () => [], speak: () => Promise.resolve(), stop() {}, dispose() {} }),
    createPlayer: callbacks => new Player(callbacks as Callbacks),
  });
  const wait = (ready: () => unknown) => waitUntil(ready);
  const a = output.speak('你好呀。', voice, { replyId: 'a', segmentIndex: 0 });
  await wait(() => players[0]?.samples > 0);
  output.stop(); await a.catch(() => {});
  const b = output.speak('我在这里。', voice, { replyId: 'b', segmentIndex: 0 });
  await wait(() => players[1]?.samples > 0);
  heard.length = 0;
  players[0]!.mark('audible', 0);
  assert.deepEqual(heard, [], 'the stopped reading\'s late mark books nothing');
  players[1]!.mark('audible', 0);
  assert.deepEqual(heard, ['b:start']);
  output.stop(); await b.catch(() => {});
  output.dispose();
});

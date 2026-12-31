// The short sounds beside her lines (a call's 「嗯」, the feeding and waiting sounds) and her own pace (I-316, 2026-12-29). In the system voice they are at the pace
// she is read at; in Bailian's a change of it asks for none of them again, so the card that offers it names no payment for them. No key, no request, no sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppSettings } from '../shared/foundation/settings';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { characterTtsConfig, type TtsConfig } from '../shared/voice';
import type { TtsStreamEvent } from '../shared/voice/tts';
import { FeedCueSynth } from '../electron/senses/feed-cue';
import { FeedCuePlayer } from '../src/initiative/feed-cue-player';
import { FeedCuePrefetch } from '../src/initiative/feed-cue-prefetch';
import { SpeechOutput } from '../src/voice/speech';
import { captureSystemPreview, setSystemVoiceWishSource, systemWishOf } from '../src/voice/voice-language';
import { FillerPlayer } from '../src/voice/voice-call/filler-player';
import { flush } from './helpers/r02-audio-world';
import { pausableEngine } from './helpers/feed-pause-audio';
import { bailian, HER, SLOWER, system, world } from './helpers/own-voice-pace-world';

test('the system voice: her reply, the short sounds of a call and the feeding and waiting sounds are all at her own pace and pitch', async t => {
  const w = world({ voice: { ...system, rate: 0.7, pitch: 1.5 } }), config = () => characterTtsConfig(w.settings(), { id: HER, voice: w.voice() });
  const e = pausableEngine(t), voice = () => ({ ...DEFAULT_SETTINGS.voice, enabled: true, rate: 1.2 }), g = globalThis as { window?: unknown }, before = g.window;
  g.window ??= globalThis;
  setSystemVoiceWishSource(() => systemWishOf(config().voicePlan));
  t.after(() => { setSystemVoiceWishSource(() => null); g.window = before; });
  const said = () => { const { rate, pitch } = e.queued.at(-1)! as unknown as { rate: number; pitch?: number }; return [Math.round(rate * 100), Math.round((pitch ?? 1) * 100)]; };
  const speech = new SpeechOutput(() => {}, { timers: e.timers, now: e.now });
  void speech.speak('你好。', { ...voice(), systemPreview: captureSystemPreview() }); await e.advance(100);
  assert.deepEqual(said(), [84, 150]);
  speech.stop();
  await new FillerPlayer({} as never, voice).play('mm');
  assert.deepEqual(said(), [84, 150], 'a call');
  for (const kind of ['ah', 'think'] as const) {
    const player = new FeedCuePlayer({ api: {}, getTtsConfig: config, getVoiceConfig: voice, timers: e.timers, now: e.now }), count = e.queued.length;
    e.synth.speaking = e.synth.pending = false; // the one before has ended
    void player.play(kind, 5000); await e.advance(100);
    assert.equal(e.queued.length, count + 1);
    assert.deepEqual(said(), [84, 168], `${kind}: a touch brighter than her lines, as before`);
    player.dispose();
  }
});

test('Bailian: after a reply was heard, a change of her pace makes no sound of hers again, and the card says nothing of one', async t => {
  const asked: string[] = [], w = world({ voice: bailian });
  const synth = new FeedCueSynth(async (config: TtsConfig, text, _signal, emit) => { asked.push(`${text}@${config.rate}`); await emit({ type: 'audio', data: Buffer.alloc(9600).toString('base64'), format: 'pcm_s16le', sampleRate: 24000, channels: 1 } as TtsStreamEvent); return { firstAudioMs: 1, audioBytes: 9600 }; }, () => 0);
  const config = () => characterTtsConfig(w.settings(), { id: HER, voice: w.voice() }), voice = () => w.settings().voice as AppSettings['voice'];
  // As the windows have it (src/wiring/voice-wiring.ts): the feeding player and the waiting one, each window its own, over the host's one cache.
  const window = () => {
    const make = (kinds?: readonly ['think']) => new FeedCuePlayer({ api: { synthesizeFeedCue: kind => synth.clip(kind, config()) }, getTtsConfig: config, getVoiceConfig: voice, ...(kinds ? { kinds } : {}) });
    const players = [make(), make(['think'])]; t.after(() => players.forEach(player => player.dispose()));
    return new FeedCuePrefetch({ prefetch: () => players.forEach(player => player.prefetch()), getTtsConfig: config, voiceOn: () => voice().enabled });
  };
  const first = window(); first.playback({ phase: 'playing', provider: 'bailian', replyId: 'r1' }); await flush(); await flush();
  assert.equal(asked.length, 3);
  const { card } = await w.say('说慢一点', SLOWER);
  assert.doesNotMatch(card?.detail ?? '', /付费/u);
  assert.equal((await w.tap())?.state, 'applied');
  assert.equal(config().rate, 0.85);
  first.voiceContextChanged(); first.playback({ phase: 'playing', provider: 'bailian', replyId: 'r2' }); await flush(); await flush();
  const second = window(); second.playback({ phase: 'playing', provider: 'bailian', replyId: 'r3' }); await flush(); await flush();
  assert.equal(asked.length, 3, asked.join(' '));
  w.wear({ ...bailian, voiceId: 'longxiaochun_v2' }); first.voiceContextChanged(); await flush(); await flush();
  assert.equal(asked.length, 6, 'another voice is another set');
});

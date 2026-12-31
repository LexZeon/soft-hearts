/**
 * Her mouth while she speaks in her instrument voice, on the product's own path: VoiceOutput -> StreamingVoicePlayer on a fake sound device
 * (tests/helpers/feed-pause-audio.ts) -> the speech-face cues -> UnboundMouth, drawn 60 times a second on the same clock. No sound is heard;
 * every number (the samples, the schedule, the cues, the easing) is the product's. Used by tests/i288-score-mouth*.test.ts.
 */
import type { TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../../shared/voice/tts';
import type { SpeechTone } from '../../shared/voice/speech-mood-tone';
import type { SpeechFaceCue } from '../../shared/voice/speech-face-cue';
import { SharedAudioOutput } from '../../src/voice/audio-output';
import { StreamingVoicePlayer } from '../../src/voice/EmotionalVoice';
import { VoiceOutput } from '../../src/voice/VoiceOutput';
import type { InstrumentPlayChoice } from '../../shared/foundation/instrument-voice';
import { synthesizeInstrumentVoice } from '../../src/voice/instrument/synthesize';
import type { Instrument, SpokenNote } from '../../src/voice/instrument/types';
import { UnboundMouth } from '../../src/unbound/mouth';
import { pauseAudioWorld } from './feed-pause-audio';
import { until as waitUntil } from './until';

export const VOWEL_NAMES = ['a', 'i', 'u', 'e', 'o'] as const;
export interface DrawnFrame { t: number; open: number; shares: Record<(typeof VOWEL_NAMES)[number], number>; source: string; /** The model's own mouth shapes, a i u e o. */ morphs: number[] }

export const macrotask = () => new Promise<void>(done => setImmediate(done));
export const until = (ready: () => unknown): Promise<void> => waitUntil(ready);

export function instrumentConfig(instrument: Instrument, pitch = 0): TtsConfig {
  return { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'instrument',
    voicePlan: { wanted: 'instrument', used: 'instrument', gender: 'female', systemVoiceURI: '', fallback: null, instrument, instrumentPitch: pitch } } as unknown as TtsConfig;
}

/** A mouth with the five vowel shapes (or only the ones named) as the last slots of a small model. */
export function mouthOf(clock: () => number, has: readonly string[] = VOWEL_NAMES): { mouth: UnboundMouth; influences: number[] } {
  const influences = [0, 0, 0, 0, 0], at = (v: string) => has.includes(v) ? VOWEL_NAMES.indexOf(v as never) : -1;
  return { influences, mouth: new UnboundMouth(influences, 0, { i: at('i'), u: at('u'), e: at('e'), o: at('o') }, { clock }) };
}

export function instrumentMouthWorld(t: TestContext, options: { instrument?: Instrument; /** I-299: how she plays; the old tests keep the way she spoke before ('legacy'), 'unset' is a settings file that never chose (the default). */ style?: InstrumentPlayChoice | 'unset'; has?: readonly string[]; provider?: string; latency?: number; /** The device takes this long to open (ms). */ deviceMs?: number; /** The old way: the vowel reader guesses from the sound. */ guess?: boolean; fps?: number } = {}) {
  const world = pauseAudioWorld(t);
  const createContext = () => { const context = world.createContext(); const fake = world.contexts[world.contexts.length - 1];
    if (options.latency) fake.outputLatency = options.latency;
    if (options.deviceMs) { fake.state = 'suspended'; fake.resume = () => new Promise(done => { world.timers.set(() => { fake.state = 'running'; done(); }, options.deviceMs!); }); }
    return context; };
  const audio = new SharedAudioOutput({ createContext, now: world.now, timers: world.timers });
  const config = { ...instrumentConfig(options.instrument ?? 'square'), ...(options.provider ? { provider: options.provider } : {}) } as TtsConfig;
  const voice = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true, ...(options.style === 'unset' ? {} : { instrumentStyle: options.style ?? 'legacy' }) };
  const { mouth, influences } = mouthOf(() => world.now() / 1000, options.has);
  const cues: { cue: SpeechFaceCue; at: number }[] = [], errors: string[] = [], frames: DrawnFrame[] = [];
  const hear = (cue: SpeechFaceCue) => { cues.push({ cue, at: world.now() }); mouth.voiceCue(cue); };
  const requests: { id: string; text: string }[] = [], heard: { replyId: string; segmentIndex: number; phase: string; at: number }[] = [];
  let id = 0, deliver: (event: never) => void = () => {};
  const output = new VoiceOutput({
    getTtsConfig: () => config, getVoiceConfig: () => voice, audio, now: world.now, timers: world.timers, createId: () => `id-${++id}`,
    api: { async synthesizeSpeech(id, text) { requests.push({ id, text }); }, async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent: listener => { deliver = listener as never; return () => {}; } },
    createPlayer: callbacks => { // the real player, on this clock
      const player = new StreamingVoicePlayer({ ...callbacks, now: world.now, timers: world.timers });
      if (options.guess) { const take = player.acceptSamples.bind(player); player.acceptSamples = (id, samples, rate, tag, first) => take(id, samples, rate, tag, first); }
      return player;
    },
    onSegmentHeard: fact => heard.push({ ...fact, at: world.now() }), onSpeaking: active => mouth.speaking(active), onError: message => errors.push(message), onSpeechFace: hear,
    createSystem: () => ({ voices: () => [], speak: () => Promise.resolve(), stop() {}, dispose() {} }),
  });
  t.after(() => { output.dispose(); audio.dispose(); });
  let frame = 0, drawnAt = world.now();
  const origin = world.now(), fps = options.fps ?? 60;
  /** Draws her mouth 60 (or `fps`) times a second for `ms`, everything (device, timers, cues) moving on the same clock. */
  async function draw(ms: number): Promise<void> {
    const end = world.now() + ms;
    while (world.now() < end) {
      frame = Math.max(frame + 1, Math.ceil((world.now() - origin) * fps / 1000 + 1e-9));
      const next = origin + Math.round(frame * 1000 / fps);
      await world.advance(Math.max(1, next - world.now()));
      await macrotask(); // a sentence made in a later task reaches the player
      mouth.restore(); mouth.apply((world.now() - drawnAt) / 1000); drawnAt = world.now();
      frames.push({ t: world.now(), open: mouth.shownOpen, shares: { ...mouth.vowelShares }, source: mouth.lastReading.source ?? '-', morphs: [...influences] });
    }
  }
  /** Every sound given to the device so far: when it starts (ms, this clock, output latency included) and how long it is. */
  const sounds = () => world.contexts.flatMap(context => context.sources.filter(source => source.startAt >= 0 && source.buffer && source.buffer.duration > 0.05)
    .map(source => ({ at: context.origin + (source.startAt + context.outputLatency) * 1000, offset: source.offset, seconds: source.buffer!.duration, stopAt: source.stopAt })));
  /** Reads `parts` as one reply, each sentence asked for when the one before allows it; resolves when it has played out or was stopped. */
  async function reply(replyId: string, parts: readonly string[], tone: SpeechTone | null = null): Promise<void> {
    const playback = output.openReply(voice, replyId)!;
    for (let i = 0; i < parts.length; i++) if (!await playback.append(parts[i], { replyId, segmentIndex: i } as never, tone ?? undefined)) return;
    await playback.close();
  }
  return { ...world, audio, output, config, voice, mouth, influences, cues, errors, frames, draw, sounds, hear, reply, requests, heard, deliver: (event: unknown) => deliver(event as never) };
}

/** The vowel with the largest share of the opening; '-' when her mouth is shut. */
export function strongest(frame: DrawnFrame): string {
  let best = '-', most = 0.002;
  for (const vowel of VOWEL_NAMES) if (frame.shares[vowel] > most) { most = frame.shares[vowel]; best = vowel; }
  return best;
}

export interface NoteRead { note: SpokenNote; shown: string; open: number; match: boolean }
/** At the middle of each note (cut short where the next one takes over): what her mouth shows on the nearest drawn frame, against the score. */
export function readNotes(frames: readonly DrawnFrame[], notes: readonly SpokenNote[], startMs: number): NoteRead[] {
  return notes.map((note, i) => {
    const end = Math.min(note.endSec, notes[i + 1]?.startSec ?? Infinity), middle = startMs + (note.startSec + end) * 500;
    const frame = frames.reduce((best, f) => Math.abs(f.t - middle) < Math.abs(best.t - middle) ? f : best);
    const shown = strongest(frame);
    return { note, shown, open: frame.open, match: shown === note.vowel };
  });
}

export const speechOf = (text: string, instrument: Instrument, tone: SpeechTone | null = null, pitch = 0) => synthesizeInstrumentVoice(text, { instrument, pitchSemitones: pitch, tone });

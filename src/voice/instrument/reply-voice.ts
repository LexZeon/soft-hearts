/**
 * I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): her instrument voice as a reading voice of VoiceOutput.
 * The window makes the sound itself, one sentence at a time, and hands it to the cloud voices' player (StreamingVoicePlayer.acceptSamples),
 * so the device, the lease, stopping, the feed pause, the bubble gates and her mouth and face are the ones already there.
 * No host request: no synthesis call, no cancel or release for it (its request ids carry INSTRUMENT_REQUEST_PREFIX so VoiceOutput never
 * sends one to the host). Kept out of VoiceOutput.ts, which is near its size pin.
 */
import type { TtsConfig } from '../../../shared/foundation/tts-config';
import { DEFAULT_INSTRUMENT, cleanInstrumentPitch, cleanInstrumentPlay, type InstrumentPlayChoice } from '../../../shared/foundation/instrument-voice';
import type { SpeechTone } from '../../../shared/voice/speech-mood-tone';
import { MELODY_CLASS_IDS, type MelodyClassId } from '../../../shared/behaviors/instrument-melody/knobs';
import { speakableText } from '../../../shared/voice/speakable-text';
import { splitReplySegments } from '../../../shared/voice/reply-segments';
import type { ReadyVowels } from '../face-timeline/ready-vowels';
import { splitSpeechText } from '../speech-split';
import { sentenceEndOf } from './melody/sentence-end';
import { NEUTRAL_MELODY_PROFILE, type MelodyContext, type MelodyProfile } from './melody/types';
import { scoreVowels } from './score-mouth';
import { instrumentVoiceSteps, synthesizeInstrumentVoice, type InstrumentOptions } from './synthesize';
import { isInstrument, type Instrument, type InstrumentSpeech } from './types';

/** A request id of the instrument voice: made here, never known to the host. */
export const INSTRUMENT_REQUEST_PREFIX = 'instrument:';
export const isInstrumentRequest = (id: string | null | undefined): boolean => typeof id === 'string' && id.startsWith(INSTRUMENT_REQUEST_PREFIX);

/** What one playback speaks with, frozen when it opens (a change of instrument or pitch stops a preview, like any voice change). */
export interface InstrumentVoiceSpec {
  instrument: Instrument; pitch: number; tone: SpeechTone | null;
  /** I-299: how she plays (the setting voice.instrumentStyle; absent = the default). Only a sentence of a reading or a preview follows it; her short sounds never do. */
  play?: InstrumentPlayChoice;
  /** I-299: her melody class and the seed her motif is made from (her card, through the voice plan). */
  melodyProfile?: MelodyProfile;
}

/** `style`: the user's choice of how her instrument voice plays (settings.voice.instrumentStyle); none is the default. */
export function instrumentSpecOf(config: Pick<TtsConfig, 'voicePlan'>, style?: unknown): InstrumentVoiceSpec {
  const plan = config.voicePlan, melody = plan?.melody;
  const melodyProfile: MelodyProfile = melody && (MELODY_CLASS_IDS as readonly string[]).includes(melody.classId) ? { classId: melody.classId as MelodyClassId, seed: String(melody.seed) } : NEUTRAL_MELODY_PROFILE;
  return { instrument: isInstrument(plan?.instrument) ? plan.instrument : DEFAULT_INSTRUMENT, pitch: cleanInstrumentPitch(plan?.instrumentPitch) ?? 0, tone: null, play: cleanInstrumentPlay(style), melodyProfile };
}

/**
 * I-299: what a sentence of a reading is played with, from the user's choice. `legacy` gives nothing (the way she spoke before, sample for sample);
 * the others say the play style, her melody weights and (melody styles) where this sentence stands in the reply, and whether the light harmony sits under it.
 */
export function playOptionsOf(spec: Pick<InstrumentVoiceSpec, 'play' | 'melodyProfile'>, context?: MelodyContext): Pick<InstrumentOptions, 'playStyle' | 'melody'> {
  const play = cleanInstrumentPlay(spec.play), profile = spec.melodyProfile ?? NEUTRAL_MELODY_PROFILE;
  if (play === 'legacy') return {};
  if (play === 'letters') return { playStyle: 'letters', melody: { profile } };
  return { playStyle: 'melody', melody: { profile, ...(context ? { context } : {}), ...(play === 'harmony' ? { harmony: true } : {}) } };
}

/**
 * Where sentence `index` of a reading stands. The count is known when the reading is whole (a preview, or a reply that has closed) or when a later sentence has already
 * arrived (this one is surely not the last). Otherwise it is left out and the sentence closes fully: a reply is made as it streams, the first sound must not wait for the
 * rest (首字速度), and a reply that ends on a hanging note is worse than a middle sentence that settles early. `previousEnd` is how the sentence before ended.
 */
export function melodyContextOf(segments: readonly string[], index: number, whole: boolean): MelodyContext {
  return { index, ...(whole || segments.length > index + 1 ? { count: segments.length } : {}), ...(index > 0 ? { previousEnd: sentenceEndOf(segments[index - 1]) } : {}) };
}

/** The voice field of its diagnostics and its playback identity: the instrument's name (never words). */
export const instrumentVoiceName = (spec: Pick<InstrumentVoiceSpec, 'instrument'>): string => spec.instrument;

/** One text read on its own (a preview, a single line): cut into her sentences so the first one sounds as soon as it is made. */
export function instrumentSegments(text: string): string[] {
  try {
    const parts = splitReplySegments(text.trim(), { complete: true }).map(part => part.text).filter(part => speakableText(part)); // a sentence that is only a direction is not one of hers to play
    if (parts.length) return parts;
  } catch { /* a text too long for the sentence cutter: the cloud voice's cut */ }
  return splitSpeechText(text);
}

/** 50 ms of silence: what a sentence with no notes plays, so its gate and its bubble still move on. */
const SILENCE_S = 0.05;
/** A sound made here: the samples, how long making it took (ms, the window's clock), and the vowels of its score for her mouth. */
export interface InstrumentSound { pcm: Float32Array; sampleRate: number; synthMs: number; vowels: ReadyVowels }
const optionsOf = (spec: InstrumentVoiceSpec, soundsBefore = 0): InstrumentOptions => ({ instrument: spec.instrument, pitchSemitones: spec.pitch, tone: spec.tone, soundsBefore });
/** Makes one short text's sound at once (her short sounds: a syllable or two, a few ms). A sentence goes through say-sentence.ts. */
export function instrumentSentence(text: string, spec: InstrumentVoiceSpec, now: () => number): InstrumentSound {
  const started = now(), speech = synthesizeInstrumentVoice(text, optionsOf(spec));
  return soundOf(speech, Math.max(0, Math.round(now() - started)));
}
/** The making of one piece of a sentence, step by step (I-299: in the style the user chose; `context` is where the sentence stands in its reply). */
export const stepsOf = (text: string, spec: InstrumentVoiceSpec, soundsBefore: number, context?: MelodyContext) => instrumentVoiceSteps(text, { ...optionsOf(spec, soundsBefore), ...playOptionsOf(spec, context) });
/** What the player is given. `goesOn`: another piece of the same sentence follows, so this one ends where that one's first note belongs. */
export function soundOf(speech: InstrumentSpeech, synthMs: number, goesOn = false): InstrumentSound {
  const pcm = !speech.pcm.length ? new Float32Array(Math.ceil(speech.sampleRate * SILENCE_S)) : goesOn ? speech.pcm.subarray(0, Math.ceil(speech.nextSec * speech.sampleRate)) : speech.pcm;
  return { pcm, sampleRate: speech.sampleRate, synthMs, vowels: scoreVowels({ notes: speech.notes, durationSec: pcm.length / speech.sampleRate }) };
}

/**
 * Lets the window do its other work (a click, a drawn frame) before the next piece of the making. A message, not a timer: the timers of a
 * window in the background run once a second, and her voice would wait for them.
 */
export const yieldToWindow = (): Promise<void> => new Promise(done => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); done(); };
  port2.postMessage(0);
});

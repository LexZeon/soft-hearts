/**
 * I-288 batch 1: plays one line in her instrument voice through the same player the cloud voices use (StreamingVoicePlayer.acceptSamples),
 * so the output device, the lease, stopping and the mouth all are the ones already there. Used by the developer test command "测试：乐器声"
 * and by the preview on the character page (src/wiring/instrument-trial-wiring.ts); reading a reply aloud goes another way (say-sentence.ts).
 * It behaves as a preview: her mouth and face follow it, the stage's own accents and the other window's mouth do not read it.
 */
import type { SpeechFaceCue } from '../../../shared/voice/speech-face-cue';
import type { SpeechTone } from '../../../shared/voice/speech-mood-tone';
import { StreamingVoicePlayer } from '../EmotionalVoice';
import { SpeechFaceSender } from '../face-timeline';
import { PREVIEW_KEY_PREFIX } from '../speech-face/cues';
import type { AudioOutputTimers, SharedAudioOutput } from '../audio-output';
import { playOptionsOf, type InstrumentVoiceSpec } from './reply-voice';
import { scoreVowels } from './score-mouth';
import { synthesizeInstrumentVoice } from './synthesize';
import type { Instrument } from './types';

/** The one fixed line the test command says. Never shown: only cut into syllables for the notes, in the developer test command. */
// ui-zh-ok: 开发者测试命令里合成用的样句，不显示在界面上，只拿来切音节
export const INSTRUMENT_TEST_LINE = '你回来啦！今天过得怎么样？';

export interface InstrumentTestPorts {
  audio: SharedAudioOutput;
  /** Her mouth: true when the sound is heard, false when it is not. */
  setSpeaking(active: boolean): void;
  /** Her face's data (loudness, vowels), as a preview's. */
  speechFace(cue: SpeechFaceCue): void;
  /** Stops whatever she is reading now (a test line never plays over a reply). */
  stopOthers(): void;
  /** 0..1, the user's reading volume. */
  volume(): number;
  error(message: string): void;
  now?(): number;
  timers?: AudioOutputTimers;
}

export class InstrumentTestVoice {
  private player: StreamingVoicePlayer | null = null;
  private face: SpeechFaceSender | null = null;
  private serial = 0;
  /** The line playing now, as her mouth knows it. */
  private key = '';

  constructor(private readonly ports: InstrumentTestPorts) {}

  /** Says `text` with `instrument` (calm unless a tone is given; `pitchSemitones` from the instrument's middle, batch 3's preview; `look`: I-299, how she plays now, the setting and her class (instrumentSpecOf); none is the way she spoke before). Resolves when it has played out or been stopped. */
  async play(instrument: Instrument, text: string = INSTRUMENT_TEST_LINE, tone?: SpeechTone | null, pitchSemitones = 0, look?: Pick<InstrumentVoiceSpec, 'play' | 'melodyProfile'>): Promise<void> {
    this.stop();
    this.ports.stopOthers();
    const speech = synthesizeInstrumentVoice(text, { instrument, tone, pitchSemitones, ...(look ? playOptionsOf(look, { index: 0, count: 1 }) : {}) });
    if (!speech.pcm.length) return;
    const id = `instrument-test-${++this.serial}`, now = this.ports.now ?? (() => performance.now());
    const key = this.key = `${PREVIEW_KEY_PREFIX}${id}#0`;
    const face = this.face = new SpeechFaceSender({ now, emit: cue => this.ports.speechFace(cue), timers: () => this.ports.timers });
    const player = this.player = new StreamingVoicePlayer({
      output: this.ports.audio, now, timers: this.ports.timers,
      onSpeaking: active => { if (this.player === player) this.ports.setSpeaking(active); },
      onError: message => { if (this.player === player) this.ports.error(message); },
      onLevels: levels => { if (this.player === player) face.chunk(`instrument|${instrument}`, key, levels, true); },
    });
    const ready = player.begin(id, Math.max(0, Math.min(1, this.ports.volume())));
    const finished = player.finished; // taken after begin(): each sound has its own
    try {
      await ready;
      await player.acceptSamples(id, speech.pcm, speech.sampleRate, 0, undefined, scoreVowels(speech));
      await player.accept({ id, type: 'done', firstAudioMs: 0, audioBytes: speech.pcm.length * 2 });
      face.end();
      await finished;
    } catch (error) {
      if (this.player === player) this.ports.error(error instanceof Error ? error.message : String(error));
    } finally {
      if (this.player === player) { face.clear(); this.player = null; this.face = null; this.ports.setSpeaking(false); player.dispose(); }
    }
  }

  stop(): void {
    const player = this.player;
    if (!player) return;
    this.player = null;
    this.face?.cut(); this.face?.send({ kind: 'stop', key: this.key }); this.face = null; // what was sent ahead never moves her mouth again
    player.dispose();
    this.ports.setSpeaking(false);
  }
}

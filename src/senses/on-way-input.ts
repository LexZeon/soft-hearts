/**
 * Between the microphone (MediaInput.ts) and the words the user had begun when her reply's voice began (src/voice/voice-call/on-the-way.ts,
 * docs/claude/2026-12-26-call-onset.md): tells the host there may be some, whose they were, and hands their sound over. Her voice, the call's
 * lights and her stage hear nothing of it. The clip goes only when the host says it takes it as such (a real call): never as an ordinary clip.
 */
import type { OnWaySaid, VoiceCaptureBinding } from '../../shared/voice';
import { OnTheWay } from '../voice';
import { loudness } from './voice-pcm';

export interface OnWayPorts {
  /** One word to the host about this capture; false: not taken. */
  tell(value: boolean | 'sure' | 'unsure', binding: VoiceCaptureBinding): Promise<boolean>;
  /** Their sound, to recognition, with what is known of it: that goes with the clip itself. */
  send(clip: Float32Array, sampleRate: number, binding: VoiceCaptureBinding, said: OnWaySaid): void;
  /** Words begun before her voice are over: an ordinary utterance (null: too little), the host knows of them. */
  cut(clip: Float32Array | null, sampleRate: number, binding: VoiceCaptureBinding): void;
}
/** What one chunk came to: not these words' (false), theirs alone (true), they are over ('cut'), or she fell silent and they go on as an ordinary sentence. */
export type OnWayChunk = boolean | 'cut' | 'go-on';

export class OnWayInput {
  readonly words = new OnTheWay();
  /** The barge-in gate fired while a word or two were being collected. */
  private fired = false;
  /** The one of its two gates that stops her did (barge-in.ts BargeInGates). */
  private stops = false;
  /** Headphones: her voice is not in the microphone. */
  alone = false;
  constructor(private readonly ports: OnWayPorts) {}

  /** One chunk of the call's microphone. `overHer`: what is said over her is listened to already. */
  chunk(samples: Float32Array, sampleRate: number, speech: boolean | undefined, room: number, her: boolean, overHer: boolean, binding: VoiceCaptureBinding, /** The user's face is turned from the screen: what they say is not talking over her. */ aside: () => boolean = () => false): OnWayChunk {
    const was = this.words.open, early = this.words.early;
    if (!was && (!her || overHer)) return false;
    const step = this.words.push(samples, sampleRate, loudness(samples), speech, room, her);
    if (step === 'cut') {
      const turned = !early && aside(), verdict = this.words.verdict(), sure = verdict === 'sure' && !turned, clip = this.words.take();
      // The barge-in gate would have had this heard over her: it still is, whoever it sounds like.
      const over = this.stops && !turned && (sure || this.words.mayStop());
      this.fired = this.stops = false;
      const clear = !sure && this.words.clearly;
      if (early) this.ports.cut(clip, sampleRate, binding);
      else if (verdict === 'hers' && !over) void this.tell(false, binding);
      else void this.tell(sure ? 'sure' : 'unsure', binding).then(taken => { if (taken) this.ports.send(clip, sampleRate, binding, { sure, ...(clear ? { clear: true } : {}), ...(this.alone && sure ? { alone: true } : {}), ...(over ? { over: true } : {}), ...(turned ? { aside: true } : {}) }); });
      return 'cut';
    }
    if (early && step === 'over') { this.ports.cut(null, sampleRate, binding); return 'cut'; }
    if (step === 'words') void this.tell(true, binding);
    else if (step === 'over') void this.tell(false, binding);
    if (!was || her || overHer) return false;
    return this.words.open && this.words.goesOn ? 'go-on' : true;
  }

  /** The barge-in gate for this chunk (`fired`: it says somebody talks over her). A word or two begun as her voice began wait for their end; a sentence is let through. */
  gate(fired: boolean, stops: boolean): boolean {
    if (fired && !this.words.open) this.words.notHers();
    this.fired ||= fired; this.stops ||= stops && fired; // it stays so when she pauses and goes on meanwhile
    if (this.words.holds) return false;
    const now = this.fired || this.words.early || this.words.sentence;
    this.fired = this.stops = false;
    return now;
  }

  /**
   * They turned out to be a sentence: all of its sound (`otherwise`: there was none here), for what listens to sentences: the barge-in gate over her voice,
   * ordinary listening once she is silent. From here it is judged as before.
   */
  handOver(otherwise: Float32Array[], binding: VoiceCaptureBinding): Float32Array[] {
    if (!this.words.open) return otherwise;
    if (!this.words.early) void this.tell(false, binding);
    return this.words.handOver();
  }

  private tell(value: boolean | 'sure' | 'unsure', binding: VoiceCaptureBinding): Promise<boolean> { return this.ports.tell(value, binding).then(taken => taken === true, () => false); }
}

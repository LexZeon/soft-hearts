/**
 * Hold T to talk (src/voice/push-to-talk.ts; moved from MediaInput.ts on 2026-12-26, its 40 KB limit): the microphone's sound counts
 * only while T is down, no pause ends it, and it is sent when T comes up. MediaInput gives it the capture it may use; it keeps no sound of its own.
 */
import type { OnWaySaid, VoiceCaptureBinding } from '../../shared/voice';
import type { TalkYield } from '../voice';
import type { VoiceSegmenter } from './voice-pcm';

/** Held this long before her side is told that someone talks: a tap is not. */
const HOLD_TO_TALK_START_MS = 250;
/**
 * T went down with her voice still in the room: what is loud is the user only once this much of it (about one spoken syllable) came after her last sound
 * and its usual moment after; many a slow speaker does not say how slow it is. One that says so: a voice (`VOICE_MS`) after that delay too. Less is not
 * sure, and the host compares it with what she was saying (shared/behaviors/interrupt/judge.ts judgeTalk).
 */
export const SURELY_YOURS_MS = 240;
/** Loud for this long without a break it is somebody's voice, and not a key or a chair. */
const VOICE_MS = 100;
/** A quiet this long, and what comes next begins anew. */
const BREAK_MS = 50;
/**
 * A first sound with less than this in it, and then nothing for `STILL_MS`: a cough, a chair, keys (or one short word); who it was made to decides nothing,
 * and the next one is asked anew. A short word and its sentence have a shorter pause between them, and stay together.
 */
const SHORT_MS = 400;
const STILL_MS = 500;
/** Loudness is asked for pieces of this length: a key is 10 ms of noise, and in a whole block of a headset (up to 256 ms) it would be all of it. */
const PIECE_MS = 10;

export interface HoldToTalkPorts {
  segmenter: VoiceSegmenter;
  rate(): number;
  /** Someone talks (the window's own state), or not any more. */
  speaking(on: boolean): void;
  /** What was said, to recognition. */
  send(clip: Float32Array, sampleRate: number, said?: OnWaySaid): void;
  /** The capture in use now, while voice input is on. */
  binding(): VoiceCaptureBinding | null;
  /** Every accepted clip was handed to the host. */
  drained(): Promise<void>;
  signal(binding: VoiceCaptureBinding, signal: 'speech-start' | 'endpoint' | { voiced: true }): Promise<boolean>;
  /** This capture failed (null: the host does not know it any more). */
  failed(binding: VoiceCaptureBinding, error: unknown): void;
  line(held: boolean): void;
  /** She falls silent while T is down (src/voice/talk-yield.ts). */
  yields(): Pick<TalkYield, 'holding' | 'delayMs' | 'begin' | 'listening' | 'sent' | 'end' | 'drop'> | undefined;
  /** Until when her voice was on, the moment after included (performance.now() time); Infinity while it is. The device's own delay is not in it. */
  hersUntil(): number;
  /** Loud enough to be somebody speaking. */
  loud(samples: Float32Array): boolean;
}

interface Held {
  since: number; told: boolean;
  /** How much later than she stops her sound stops in the room. */ delayMs: number;
  /** Loud since her voice was over (ms), and since the device's own delay was over too. */ after: number; late: number;
  /** Somebody spoke after her voice was gone: it is the user. */ mine: boolean;
  /** How much was said since that voice began, its pauses not counted. */ said: number;
  /** The voice heard now: how long it lasts, the quiet since, and whether the host was told of its beginning. */ run: number; quiet: number; begun: boolean;
}

export class HoldToTalk {
  /** T is down (since), and whether her side was told someone started talking. */
  private talk: Held | null = null;
  constructor(private readonly ports: HoldToTalkPorts) {}
  get held(): boolean { return this.talk !== null; }
  clear(): void { this.talk = null; this.ports.yields()?.drop(); }

  /** T went down (at `at`; a busy window hears of it late): from then on the microphone's sound counts. */
  down(at: number): void {
    this.talk = { since: at, told: false, delayMs: this.ports.yields()?.delayMs ?? 0, after: 0, late: 0, mine: false, said: 0, run: 0, quiet: 0, begun: false };
    this.ports.yields()?.begin();
    this.ports.segmenter.reset(); this.ports.speaking(false);
    this.ports.line(true);
  }

  /** T came up: what was said is sent now (send false: a tap, thrown away). */
  up(send: boolean): void {
    const talk = this.talk, { segmenter } = this.ports, binding = this.ports.binding(); this.talk = null;
    if (!talk) return;
    this.ports.speaking(false);
    if (!binding) { segmenter.reset(); this.ports.yields()?.drop(); return; }
    const rate = this.ports.rate(), utterance = send && talk.told ? segmenter.flush(rate) : (segmenter.reset(), null);
    if (utterance) this.send(utterance, rate, talk.mine);
    this.ports.yields()?.end();
    if (talk.told) void this.ports.drained().then(async () => { if (this.ports.binding() === binding && !this.talk) await this.ports.signal(binding, 'endpoint'); }).catch(error => this.ports.failed(binding, error));
    this.ports.line(false);
  }

  /** One chunk of the microphone's sound. Without T held it is thrown away (false). */
  chunk(samples: Float32Array, sampleRate: number, binding: VoiceCaptureBinding): boolean {
    if (!this.talk) { this.ports.segmenter.reset(); this.ports.line(false); return false; }
    if (!this.talk.told && performance.now() - this.talk.since >= HOLD_TO_TALK_START_MS) {
      this.talk.told = true; this.ports.speaking(true); this.ports.yields()?.listening();
      void this.ports.signal(binding, 'speech-start').then(ok => { if (!ok) this.ports.failed(binding, null); }).catch(error => this.ports.failed(binding, error));
    }
    // Everything said while T is held counts (level 0): no pause ends it; a very long hold is cut into 15-second pieces.
    const size = Math.max(1, Math.round(sampleRate * PIECE_MS / 1000));
    for (let from = 0; from < samples.length; from += size) { const piece = samples.subarray(from, from + size);
      this.voice(this.talk, piece.length / sampleRate * 1000, performance.now() - (samples.length - from - piece.length) / sampleRate * 1000, this.ports.loud(piece), binding); }
    const piece = this.ports.segmenter.push(samples, sampleRate, 0);
    if (piece) this.send(piece, sampleRate, this.talk.mine);
    this.ports.line(true);
    return true;
  }

  /**
   * Whose voice it is, and when it began. The host is told as a voice begins (`voiced`): the sentence is for the one it is said to then, whoever is
   * clicked before T comes up. Until it is surely the user's, a voice that begins anew counts instead: the one before can have been her last words.
   */
  private voice(talk: Held, ms: number, now: number, loud: boolean, binding: VoiceCaptureBinding): void {
    const hers = this.ports.hersUntil(), since = (at: number) => Math.min(ms, Math.max(0, now - at));
    if (loud) { talk.quiet = 0; talk.run += ms; talk.said += ms; talk.after += since(hers); talk.late += since(hers + talk.delayMs); }
    else if ((talk.quiet += ms) >= BREAK_MS && !(talk.mine && talk.begun) || (talk.quiet >= STILL_MS && talk.said < SHORT_MS)) { talk.run = talk.said = 0; talk.begun = false; }
    if (loud && !talk.mine) talk.mine = hers + Math.max(talk.delayMs, SURELY_YOURS_MS) <= talk.since || (talk.after >= SURELY_YOURS_MS && talk.late >= VOICE_MS);
    if (talk.told && !talk.begun && talk.run >= VOICE_MS) { talk.begun = true; void this.ports.signal(binding, { voiced: true }).catch(() => { /* it is for the one clicked as it is sent */ }); }
  }

  /** Said while she holds for T: the host judges it as said over her, and knows whether it can be the last of her own voice. */
  private send(clip: Float32Array, sampleRate: number, mine: boolean): void {
    const holds = this.ports.yields()?.holding === true;
    if (holds) this.ports.yields()!.sent();
    this.ports.send(clip, sampleRate, holds ? { sure: false, beside: true, talk: mine ? 'user' : 'unclear' } : undefined);
  }
}

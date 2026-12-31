/**
 * I-091 step 1: while she reads aloud during a call, is the user starting to talk over her? Pure (no DOM): MediaInput feeds
 * it the microphone's chunks while her "speaking" flag is up.
 *
 * Her own voice comes back through the speakers into the microphone. Echo cancellation removes most of it; what is left must
 * not count. So the gate is the largest of: a fixed floor, a few times the room's speech gate, and a few times the echo level
 * learnt while she speaks (a slow follower that rises slowly, so a burst of the user's voice barely lifts it). The user is
 * talking when enough of the last short window was above that gate. True once per speaking episode.
 */
import { VOICE_CALL_KNOBS, type VoiceCallKnobs } from '../../../shared/behaviors/voice-call/knobs';
import { chunkRms } from '../voice-level';

/** How far above what is known of her echo in this call one sentence of hers can teach it. */
const ECHO_ROOM = 1.5;

/** A user's voice goes down to about this share of its louder moments within a sentence. */
const USER_ROOM = 0.5;

export class BargeInDetector {
  private echo = 0;
  /** As high as the echo can be learnt here (somebody's quiet voice under the gate is no echo). */
  private most = Infinity;
  private heardMs = 0;
  private fired = false;
  private recent: { ms: number; voiced: boolean; strong: boolean; soft: boolean }[] = [];
  private readonly rejected = new WeakSet<Float32Array>();
  private preroll: Float32Array[] = [];
  private prerollSamples = 0;

  constructor(private knobs: VoiceCallKnobs['bargeIn'] = VOICE_CALL_KNOBS.bargeIn, private readonly wider = false) {}

  /** I-177 batch 2: this call's gate (with headphones lower: src/voice/voice-call/call-duck.ts callKnobsFor); none = the defaults. */
  use(knobs: VoiceCallKnobs['bargeIn'] | null | undefined): void { this.knobs = knobs ?? VOICE_CALL_KNOBS.bargeIn; }

  /**
   * A new speaking episode (her reading started again): forget the echo and the window. `echo`: her echo in this microphone, known from before in this call
   * (null: not known): then it is not learnt from the first moment, which may be the user's own voice (docs/claude/2026-12-26-call-onset.md). `keepSound`: she
   * was silent for a moment only, the sound of it may be the first of the user's words.
   */
  reset(echo: number | null = null, keepSound = false, /** It was listened to for long enough. */ sure = true): void {
    this.echo = echo ?? 0; this.most = echo === null || !sure ? Infinity : Math.max(echo, this.knobs.floor / this.knobs.echoFactor) * ECHO_ROOM;
    this.heardMs = echo === null ? 0 : this.knobs.learnMs; this.fired = false;
    if (!keepSound) { this.recent = []; this.takePreroll(); }
  }

  /** The same episode, judged anew: what is known of her echo stays. */
  again(): void { this.fired = false; this.recent = []; this.takePreroll(); }

  /** The user is speaking, this loud: the gate is not above their voice, whatever was taken for her echo. */
  under(level: number): void { this.echo = Math.min(this.echo, level * USER_ROOM / this.knobs.echoFactor); }
  /** Sound from just before she spoke on. */
  lead(chunks: readonly Float32Array[], sampleRate: number): void { if (sampleRate > 0) for (const chunk of chunks) this.keep(chunk, sampleRate); }

  /** She fell silent while somebody spoke over her. Keep context separate from the vote. */
  takeOngoing(room: number, known: number | null, speaking: boolean) {
    if (!this.preroll.length) return;
    const first = this.ongoing(room), sound = this.takePreroll();
    this.recent = [];
    if (first < 0) {
      // The last sound of the tail may itself be a soft onset. Attach it only
      // to confirmed speech immediately following it, without giving it a vote.
      const last = sound[sound.length - 1];
      if (!speaking || chunkRms(last) < Math.max(room, (known ?? 0) * this.knobs.echoFactor)) return;
      return { lead: this.prefix(sound, sound.length, room, known), sound: [] };
    }
    return { lead: this.prefix(sound, first, room, known), sound: sound.slice(first) };
  }
  /** Somebody may be speaking over her at this moment: from which chunk of the sound kept; -1: nobody. */
  ongoing(roomThreshold: number): number {
    const gate = this.gate(roomThreshold), loud = this.preroll.map(chunk => this.allows(chunk) && chunkRms(chunk) >= gate);
    return loud.slice(-2).includes(true) ? loud.indexOf(true) : -1;
  }

  /** Context never counts as voiced time. Only the adjacent syllable, back to one block before its ordinary onset. */
  prefix(chunks: Float32Array[], first: number, room: number, known: number | null): Float32Array[] {
    if (first <= 0) return [];
    const floor = Math.max(room, (known ?? 0) * this.knobs.echoFactor);
    let i = first;
    while (i && chunkRms(chunks[i - 1]) >= floor) i--;
    return chunks.slice(Math.max(0, i - 1), first);
  }

  /** A rejected block is context, never evidence of speech on replay. */
  allows(chunk: Float32Array): boolean { return !this.rejected.has(chunk); }

  /** The gate a chunk must reach now. */
  gate(roomThreshold: number): number {
    return Math.max(this.knobs.floor, roomThreshold * this.knobs.gateFactor, this.echo * this.knobs.echoFactor);
  }

  /**
   * One microphone chunk while she speaks. True exactly once, when the user is talking over her.
   * `speech` (I-099, the call's VAD): whether the chunk is a person speaking. Given, a chunk must pass the echo gate AND be
   * speech (a cough or a knock over the gate is not); undefined (no VAD answer), the gate alone decides, as before.
   * `between` (I-250, only with 「打电话时更会听」): she is in the breath between two sentences: the chunk counts, and fires only once she speaks on.
   */
  push(samples: Float32Array, sampleRate: number, roomThreshold: number, speech?: boolean, between = false): boolean {
    if (this.fired || !(sampleRate > 0) || !samples.length) return false;
    const ms = samples.length / sampleRate * 1000, level = chunkRms(samples);
    this.keep(samples, sampleRate);
    if (speech === false) this.rejected.add(this.preroll[this.preroll.length - 1]);
    const learning = this.heardMs < this.knobs.learnMs;
    const gate = this.gate(roomThreshold), overGate = !learning && level >= gate, voiced = overGate && speech !== false;
    // Judge before adapting: a quiet syllable must not raise its own threshold.
    const soft = !learning && speech !== false && level >= Math.max(roomThreshold, this.echo * this.knobs.echoFactor);
    // The echo follower: up slowly, down a little faster; a chunk over the gate is not learnt as echo.
    if (!overGate) this.echo = level > this.echo ? this.echo + (level - this.echo) * (learning ? 0.5 : 0.08) : this.echo + (level - this.echo) * 0.15;
    this.echo = Math.min(this.echo, this.most); this.heardMs += ms;
    this.recent.push({ ms, voiced, strong: voiced && level >= 2 * gate, soft });
    // A soft syllable between two loud ones can split the evidence across two windows.
    // Only the recognition gate may join them. Never relax the gate that can stop her.
    const limit = this.knobs.windowMs * (this.wider ? 2 : 1);
    let span = 0, loud = 0, total = 0, strong = false, bridge = 0, longEnough = false, joinedByVoice = false;
    let i = this.recent.length;
    while (i && span < limit) {
      const item = this.recent[--i];
      if (item.voiced) {
        joinedByVoice ||= longEnough;
        bridge = 0; longEnough = false;
        if (span < this.knobs.windowMs) loud += item.ms;
        total += item.ms; strong ||= item.strong;
      } else if (total) {
        bridge = item.soft ? bridge + item.ms : 0;
        longEnough ||= bridge >= this.knobs.minVoicedMs / 2;
      }
      span += item.ms;
    }
    if (i) this.recent.splice(0, i);
    const joined = this.wider && voiced && strong && joinedByVoice && total >= this.knobs.minVoicedMs;
    if (between || (!joined && loud < this.knobs.minVoicedMs)) return false;
    this.fired = true;
    return true;
  }

  /** The last prerollMs of microphone audio (so the first words of the interruption reach recognition). */
  takePreroll(): Float32Array[] { const value = this.preroll; this.preroll = []; this.prerollSamples = 0; return value; }

  private keep(samples: Float32Array, sampleRate: number): void {
    this.preroll.push(samples.slice()); this.prerollSamples += samples.length;
    const limit = sampleRate * (this.knobs.prerollMs + (this.wider ? this.knobs.windowMs : 0)) / 1000;
    while (this.preroll.length > 1 && this.prerollSamples - this.preroll[0].length >= limit) this.prerollSamples -= this.preroll.shift()!.length;
  }
}

/**
 * Two gates on the same sound (docs/claude/2026-12-26-call-onset.md). `strict` learns her echo from the first moment of every sentence of hers: a sound it
 * lets through stops her. `wide` goes by what the call knows of her echo, so a sentence begun together with her voice is not taken for it; but a canceller
 * that lets her first words through now and then looks the same to it. What only that one hears is recognized and never stops her: the help card reads it.
 */
export class BargeInGates {
  private readonly strict = new BargeInDetector();
  readonly wide = new BargeInDetector(undefined, true);
  /** The strict gate let something through since the last `settled`. */
  stops = false;
  use(knobs: VoiceCallKnobs['bargeIn'] | null | undefined): void { this.strict.use(knobs); this.wide.use(knobs); }
  /** Another stretch of her voice. */
  anew(): void { this.strict.reset(); this.stops = false; }
  settled(): void { this.stops = false; }
  gate(room: number, block?: Float32Array): number {
    if (block && !this.wide.allows(block)) return Infinity;
    return (this.stops ? this.strict : this.wide).gate(room);
  }
  /** Split off the soft first syllable before replaying the strong sound through listen(). */
  lead(sound: Float32Array[], room: number, known: number | null): Float32Array[] {
    const first = sound.findIndex(chunk => chunkRms(chunk) >= this.gate(room, chunk));
    const head = this.wide.prefix(sound, first, room, known);
    if (first > 0) sound.splice(0, first);
    return head;
  }
  /** A word straddling the end of her voice: from its first loud block on it counts as speech (a short word ends softly), but for what the VAD said is none. */
  resume(clip: {
    lead(context: readonly Float32Array[]): void;
    push(samples: Float32Array, sampleRate: number, level: number, silence: undefined, speech: boolean): void;
  }, rate: number, room: number, known: number | null,
    speaking: boolean, rising?: (chunk: Float32Array) => void): void {
    const start = this.wide.takeOngoing(room, known, speaking || !!rising);
    if (!start) return;
    if (!start.sound.length && !speaking) {
      // No confirmed speech yet. Let the normal VAD preroll expire this context.
      if (rising) start.lead.forEach(rising);
      return;
    }
    clip.lead(start.lead);
    for (const chunk of start.sound) clip.push(chunk, rate, room, undefined, this.wide.allows(chunk));
  }

  /** `only`: the wide gate has nothing to say to this chunk. */
  push(samples: Float32Array, rate: number, room: number, speech: boolean | undefined, between: boolean, only: boolean): boolean {
    const stops = this.strict.push(samples, rate, room, speech, between);
    this.stops ||= stops;
    return (!only && this.wide.push(samples, rate, room, speech, between)) || stops;
  }
}

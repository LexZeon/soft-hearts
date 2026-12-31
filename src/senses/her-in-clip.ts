/**
 * Her voice comes back into the microphone later than she speaks and rings on in the room, so what is collected right after she stopped can be nothing
 * but her (docs/claude/2026-12-26-call-onset.md): it begins no more than a moment after her sound was taken to be over. Such a clip, and one with her
 * voice beside it, says so to the host, which has the words of what she just said; nothing is thrown away here. What is clearly louder than her echo was
 * says that too (`clear`): the user's, unless it is word for word hers (the volume was turned up). Pure but for the sound it is given.
 */
import type { OnWaySaid } from '../../shared/voice';
import { loudness } from './voice-pcm';

/** A person who answers her end needs longer than this after it (her tail, ./her-sound.ts, and a voice detector's delay are before it). */
const EDGE_MS = 200;

export class HerInClip {
  private from: number | null = null;
  /** `echo`: what is clearly louder than her voice in this microphone; null: not known. */
  constructor(private readonly echo: () => number | null) {}
  /** After each chunk: whether a sentence is being collected (or was just cut). */
  follow(collecting: boolean, at: number): void { if (!collecting) this.from = null; else this.from ??= at; }
  /** What is being collected was taken over from while she spoke. */
  began(): void { if (this.from !== null) this.from = -Infinity; }
  /** What is being collected began in the last of her sound (`until`: when that was taken to be over), as loud as her echo can be. */
  tail(until: number, sound: readonly Float32Array[], rate: number): boolean { return this.from !== null && this.from <= until + EDGE_MS && !this.louder(sound, rate); }
  /** What the host is told of a clip. `beside`: she spoke while it was collected; `during`: and goes on speaking after it. */
  said(clip: Float32Array, rate: number, beside: boolean, until: number, during = false): OnWaySaid | undefined {
    return beside || (this.from !== null && this.from <= until + EDGE_MS) ? { sure: false, beside: true, ...(during ? { during: true as const } : {}), ...(this.louder([clip], rate) ? { clear: true as const } : {}) } : undefined;
  }
  private louder(sound: readonly Float32Array[], rate: number): boolean {
    const least = this.echo(), step = Math.max(1, Math.round(rate / 50)), levels: number[] = [];
    if (least === null) return false;
    for (const chunk of sound) for (let at = 0; at < chunk.length; at += step) levels.push(loudness(chunk.subarray(at, at + step)));
    levels.sort((a, b) => b - a);
    return (levels[Math.floor(levels.length * 0.25)] ?? 0) >= least;
  }
}

/**
 * I-286 step 4: where the shadow's vowel frames (shared/voice/system-shadow/) fall on the window's clock while the browser speaks. Pure.
 *
 * The browser plays the very same voice at the very same pace, so the shadow's sound and hers differ only by where each starts. That gap
 * (`base`: the wall time of the shadow's 0 ms) is first taken from the browser's "started" and then from every word boundary: the browser
 * says "word at char c now", the shadow knows where word c starts in its own sound, and wall − that is one reading of the gap. The browser
 * reports boundaries late by up to its polling step (about 50 ms, measured on 12-08) and never early, so the gap is the smallest of the
 * last few readings (`anchorWords`): one late report never drags the vowels late, and a real change (the engine slipped) wins within a few
 * words. A feed pause holds everything; the native resume shifts the gap by the pause, and the words after it correct it again.
 *
 * Frames go out a little at a time (`horizonMs` ahead of the sound), so a new reading of the gap only re-times what is still to come; the
 * mouth keeps the newest copy of a moment (src/unbound/voice-mouth/vowels.ts finds the newest frame), so a re-sent stretch replaces the old.
 */
import type { ShadowResult } from '../../../shared/voice/system-shadow';
import { SYSTEM_SHADOW, type SystemShadowKnobs } from './knobs';

/** A run of frames for the mouth: the first sounds `aheadMs` from now. `levels` (I-286 step 5): the same frames' loudness, one each (empty: none). */
export interface ShadowRun { aheadMs: number; stepMs: number; frames: number[]; levels: number[] }

const STRIDE = 7;

export class ShadowAligner {
  private shadow: ShadowResult | null = null;
  private textLength = 0;
  private started = false;
  private held = false;
  private heldAt = 0;
  /** Wall time (ms) of the shadow's 0 ms; NaN until the browser said "started". */
  private base = Number.NaN;
  /** The last few word readings of `base` since the start or the last resume. */
  private readings: number[] = [];
  /** The base the frames out there were timed with, and how far (shadow ms) they reach. */
  private sentBase = Number.NaN;
  private sentUntil = 0;

  constructor(private readonly knobs: SystemShadowKnobs = SYSTEM_SHADOW) {}

  /** The shadow arrived (for a text of `textLength` UTF-16 units). */
  setShadow(shadow: ShadowResult, textLength: number): void { this.shadow = shadow; this.textLength = textLength; }
  get ready(): boolean { return this.shadow !== null && this.started; }
  /** Wall time of the shadow's 0 ms (NaN before the start). */
  get offset(): number { return this.base; }
  /** The voice is held (a feed pause): nothing is due until the resume. */
  get holding(): boolean { return this.held; }

  /** The browser started this utterance at `wall`. */
  start(wall: number): void {
    if (this.started || !Number.isFinite(wall)) return;
    this.started = true; this.base = wall + this.knobs.startLagMs; this.readings = [];
  }

  /** The browser reached the word starting at `charIndex` at `wall`. */
  word(wall: number, charIndex: number): void {
    if (!this.started || this.held || !this.shadow || !Number.isInteger(charIndex) || !Number.isFinite(wall)) return;
    const ms = this.wordMs(charIndex);
    if (ms === null) return;
    this.readings.push(wall - ms);
    if (this.readings.length > this.knobs.anchorWords) this.readings.shift();
    this.base = Math.min(...this.readings);
  }

  /** Held (a snack at her mouth): nothing more goes out until `resume`. */
  hold(wall: number): void { if (!this.held && Number.isFinite(wall)) { this.held = true; this.heldAt = wall; } }

  /** The engine continued where it stopped: the sound left is that much later. */
  resume(wall: number): void {
    if (!this.held || !Number.isFinite(wall)) return;
    this.held = false;
    if (this.started) { this.base += Math.max(0, wall - this.heldAt); this.readings = []; }
  }

  /** The frames to send at `now`: what is newly within `horizonMs` of the sound, or, when the gap moved, everything from just behind now. */
  due(now: number): ShadowRun[] {
    const shadow = this.shadow;
    if (!shadow || !this.started || this.held || !Number.isFinite(this.base)) return [];
    const step = shadow.stepMs, count = shadow.frames.length / STRIDE, at = now - this.base;
    const moved = !Number.isFinite(this.sentBase) || Math.abs(this.base - this.sentBase) > this.knobs.reanchorMs;
    const from = Math.max(0, Math.floor((moved ? at - this.knobs.backMs : Math.max(this.sentUntil, at - this.knobs.backMs)) / step));
    const to = Math.min(count, Math.ceil((at + this.knobs.horizonMs) / step));
    if (to <= from) { if (moved) this.sentBase = this.base; return []; }
    this.sentBase = this.base; this.sentUntil = to * step;
    return [{ aheadMs: this.base + from * step - now, stepMs: step, frames: shadow.frames.slice(from * STRIDE, to * STRIDE), levels: shadow.levels.slice(from, to) }];
  }

  /** Where the word starting at `charIndex` starts in the shadow (ms), or null. Without word marks (macOS): by the share of characters said. */
  private wordMs(charIndex: number): number | null {
    const shadow = this.shadow!, words = shadow.words;
    if (words.length > 0) {
      for (let n = 0; n < words.length; n += 3) if (words[n] === charIndex) return words[n + 2];
      return null;
    }
    if (this.textLength <= 0 || charIndex < 0 || charIndex >= this.textLength) return null;
    const count = shadow.frames.length / STRIDE;
    let first = -1, last = -1;
    for (let f = 0; f < count; f++) if (shadow.frames[f * STRIDE + 5] < 0.5) { if (first < 0) first = f; last = f; }
    if (first < 0) return null;
    return (first + ((last + 1 - first) * charIndex) / this.textLength) * shadow.stepMs;
  }
}

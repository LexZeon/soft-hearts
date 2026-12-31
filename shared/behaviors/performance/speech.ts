/**
 * 表演层 (I-290 step 1): her mouth belongs to speech. An expression's open mouth and closed-mouth shapes (a laugh's open mouth, a puffed
 * cheek) give way to lip-sync; the mouth shape itself (a smile, a pout) stays as the base the flap opens on (I-175, part-mix/mouth.ts).
 * What this adds is *when* they give way:
 *  - the voice knows when its sound starts (every voice sends its loudness ahead of the sound: `aheadMs` on the face cues; her
 *    instrument voice and the cloud voices alike): the shapes stay until `releaseS` before it, then give way, so they are gone as she
 *    starts, not while she is still thinking; a sound whose time came but is not heard yet (the device a little late) keeps them given way
 *    for at most `lateS`;
 *  - it does not know yet (only "about to speak"): they stay `unknownHoldS`, then give way (before, at once);
 *  - she speaks: they give way now; a gap shorter than `joinS` between two of her sounds is one stretch of speech (they stay given way).
 * The answer is the goal of the stage's own mouth ease (window-expression.ts SHOW_MOUTH_OMEGA): 1 free for the expression, 0 given way.
 * DeepSeek C-578 item 2 (12-14): a due sound counted as unknown, her voice sounding forgot the next sound already announced, a keyed stop
 * forgot every sound, a hold was ignored and a malformed cue still counted; the cues now pass the face stage's own check and are kept per
 * sound (shared/voice/speech-face-cue.ts).
 * Pure.
 */
import { PERFORMANCE_KNOBS } from './knobs';
import { sanitizeSpeechFaceCue } from '../../voice';

export interface SpeechMouthState {
  /** Her voice sounds now (or the held "she is speaking"). */
  speaking: boolean;
  /** Seconds since "about to speak" began; null: not about to speak. */
  preparingFor: number | null;
  /** Seconds until her next sound starts, when a voice said so (0: its time came, not heard yet); null: not known. */
  startsIn: number | null;
  /** Seconds since her voice last sounded; null or absent: not known. */
  sinceSpoken?: number | null;
}

export function speechMouthGoal(state: SpeechMouthState): 0 | 1 {
  const k = PERFORMANCE_KNOBS.speech;
  if (state.speaking) return 0;
  if (state.startsIn !== null && Number.isFinite(state.startsIn)) {
    const since = state.sinceSpoken;
    if (since !== null && since !== undefined && Number.isFinite(since) && since >= 0 && since + state.startsIn < k.joinS) return 0; // one stretch of speech
    return state.startsIn > k.releaseS ? 1 : 0;
  }
  if (state.preparingFor !== null && Number.isFinite(state.preparingFor)) return state.preparingFor < k.unknownHoldS ? 1 : 0;
  return 1;
}

/** Sounds known ahead at most (a stream's keys are spent, stopped or let go; a bound all the same). */
const MAX_KNOWN = 64;

/** When the next sound starts, from the face cues (a levels or vowels cue: its first sample is heard `aheadMs` after it arrived). Pure state. */
export class SpeechAhead {
  /** Each sound's (cue key's) earliest start not yet heard (s, the stage's clock). */
  private readonly starts = new Map<string, number>();
  private spokeAt: number | null = null;

  /** A face cue at time `now` (s, the stage's clock). Checked as the face stage checks it: a malformed one changes nothing. */
  cue(value: unknown, now: number): void {
    const cue = sanitizeSpeechFaceCue(value);
    if (!cue || !Number.isFinite(now)) return;
    if (cue.kind === 'stop') { if (cue.key === undefined) this.starts.clear(); else this.starts.delete(cue.key); return; }
    if (cue.kind === 'hold') { // held from then on: what would start at or after it is not coming then (the voice sends it again when it goes on)
      const from = now + Math.max(0, cue.aheadMs) / 1000;
      for (const [key, at] of this.starts) if (at >= from - 1e-9) this.starts.delete(key);
      return;
    }
    if (cue.kind !== 'levels' && cue.kind !== 'vowels') return;
    const at = now + Math.max(0, Math.min(60_000, cue.aheadMs)) / 1000, was = this.starts.get(cue.key);
    if (was === undefined || at < was) this.starts.set(cue.key, at);
    while (this.starts.size > MAX_KNOWN) this.starts.delete(this.starts.keys().next().value as string);
  }
  /** Seconds until the next known sound; 0 while one is due but not heard (at most `lateS`); null: none known. */
  startsIn(now: number): number | null {
    let next = Infinity;
    for (const [key, at] of this.starts) {
      if (at < now - PERFORMANCE_KNOBS.speech.lateS) { this.starts.delete(key); continue; }
      next = Math.min(next, at);
    }
    return next === Infinity ? null : Math.max(0, next - now);
  }
  /** Her voice is sounding at `now`: the sounds whose time has come are spent; one announced for later stays. */
  spoken(now: number): void {
    this.spokeAt = now;
    for (const [key, at] of this.starts) if (at <= now + 0.05) this.starts.delete(key);
  }
  /** Seconds since her voice last sounded (null: not since the last reset). */
  sinceSpoken(now: number): number | null { return this.spokeAt === null ? null : Math.max(0, now - this.spokeAt); }
  reset(): void { this.starts.clear(); this.spokeAt = null; }
}

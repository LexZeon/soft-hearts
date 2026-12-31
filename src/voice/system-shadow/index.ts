/**
 * I-286 step 4 (docs/claude/2026-12-08-i286-lipsync-plan.md, "第 4 步"): her mouth takes the vowels of what she says in the free system
 * voice too. The browser speaks as before (src/voice/speech.ts: sound, pauses, interruptions, the feed pause, re-speaking from the last word:
 * all unchanged); this only listens to its facts (SpeechOutputHooks.onTrack): for each utterance handed to the engine it asks the host for
 * the shadow (systemVoiceShadow: the same words, voice and pace said silently on this computer, read into vowel frames; numbers only come
 * back), lines the frames up with the browser's start and word boundaries (./align.ts) and hands them on a little at a time as speech-face
 * 'vowels' (the caller adds the key). Until the shadow is here (a sentence's first instants), or when there is none (a voice the host does
 * not have, too long a text, the shadow off, an engine that failed), nothing goes out: her mouth keeps today's beat, exactly as before.
 * A failing listener or a failing request never touches the speech: presentation only.
 */
import { SHADOW_LIMITS, sanitizeShadowResult, type ShadowRequest } from '../../../shared/voice/system-shadow';
import { MAX_VOWEL_FRAMES, VOWEL_STRIDE, type SpeechFaceCue } from '../../../shared/voice/speech-face-cue';
import type { SystemSpeechTrack } from '../speech';
import { defaultAudioTimers, type AudioOutputTimers } from '../audio-output';
import { ShadowAligner, type ShadowRun } from './align';
import { SYSTEM_SHADOW, type SystemShadowKnobs } from './knobs';

export { ShadowAligner, type ShadowRun } from './align';
export { SYSTEM_SHADOW, type SystemShadowKnobs } from './knobs';

/**
 * I286-S4: a reply that is about to start may warm the host's engine up, but only when the shadow is on at all (the knob) and the reading
 * uses the system voice. With the knob off nothing may start: the sole switch was checked only where a sentence asked for its shadow, not
 * on the way to the engine (src/wiring/voice-wiring.ts prewarm).
 */
export function shouldPrewarmShadow(provider: string, knobs: SystemShadowKnobs = SYSTEM_SHADOW): boolean {
  return knobs.enabled && provider === 'system';
}

/**
 * I-286 step 5: what one run becomes for her face, under the utterance's key: its vowels, and its loudness for her mouth only (`mouthOnly`:
 * the stage's accents keep the system voice's own timing). Both carry the same times, so the lips open per syllable with the shape read there.
 */
export function shadowCues(key: string, run: ShadowRun): SpeechFaceCue[] {
  const cues: SpeechFaceCue[] = [{ kind: 'vowels', key, aheadMs: run.aheadMs, stepMs: run.stepMs, frames: run.frames }];
  if (run.levels.length > 0) cues.push({ kind: 'levels', key, aheadMs: run.aheadMs, stepMs: run.stepMs, levels: run.levels, mouthOnly: true });
  return cues;
}

export interface SystemShadowPorts {
  /** The host's shadow (window.desktop.systemVoiceShadow); anything but a well-formed answer counts as none. */
  ask(request: ShadowRequest): Promise<unknown>;
  /** A run of frames for her mouth (the caller makes it a 'vowels' cue for the utterance being heard). */
  emit(run: ShadowRun): void;
  now(): number;
  timers?(): AudioOutputTimers | undefined;
  knobs?: SystemShadowKnobs;
}

export class SystemShadowMouth {
  private aligner: ShadowAligner | null = null;
  private timer: unknown = null;
  private readonly knobs: SystemShadowKnobs;

  constructor(private readonly ports: SystemShadowPorts) { this.knobs = ports.knobs ?? SYSTEM_SHADOW; }

  /** A fact from the system voice (SpeechOutputHooks.onTrack). Never throws. */
  track(fact: SystemSpeechTrack): void {
    try { this.take(fact); } catch { this.cut(); }
  }

  /** Reading ended or was cut: nothing more goes out for it, and a shadow still on its way is dropped. */
  cut(): void { this.aligner = null; this.disarm(); }

  private take(fact: SystemSpeechTrack): void {
    const now = this.ports.now();
    if (fact.type === 'part') { this.part(fact); return; }
    const aligner = this.aligner;
    if (fact.type === 'end') { this.cut(); return; }
    if (!aligner) return;
    if (fact.type === 'start') aligner.start(now);
    else if (fact.type === 'word') { if (fact.name !== 'sentence') aligner.word(now, fact.charIndex); }
    else if (fact.type === 'pause') { aligner.hold(now); this.disarm(); return; }
    else if (fact.type === 'resume') aligner.resume(now);
    this.flush();
  }

  /** A new utterance (or the rest after a pause that did not hold) goes to the engine: its own shadow. */
  private part(fact: Extract<SystemSpeechTrack, { type: 'part' }>): void {
    this.cut();
    if (!this.knobs.enabled || !fact.voice || !fact.text.trim() || fact.text.length > SHADOW_LIMITS.maxChars) return;
    const aligner = this.aligner = new ShadowAligner(this.knobs);
    const text = fact.text;
    let asked: Promise<unknown>;
    try { asked = Promise.resolve(this.ports.ask({ voice: fact.voice, lang: fact.lang, rate: fact.rate, text })); } catch { return; }
    void asked.then(value => {
      const shadow = sanitizeShadowResult(value, text.length);
      if (!shadow || this.aligner !== aligner) return;
      aligner.setShadow(shadow, text.length);
      this.flush();
    }, () => {});
  }

  private flush(): void {
    const aligner = this.aligner;
    // I-286 S5 review: a word boundary reported while the voice is held (SpeechOutput.track sends it before its own pause checks) must not
    // re-arm the pump the pause disarmed; a held run has nothing due, and the resume flushes it again.
    if (!aligner?.ready || aligner.holding) return;
    for (const run of aligner.due(this.ports.now())) {
      for (let at = 0; at < run.frames.length; at += MAX_VOWEL_FRAMES * VOWEL_STRIDE) {
        const frames = run.frames.slice(at, at + MAX_VOWEL_FRAMES * VOWEL_STRIDE), first = at / VOWEL_STRIDE;
        const levels = run.levels.slice(first, first + frames.length / VOWEL_STRIDE);
        try { this.ports.emit({ aheadMs: run.aheadMs + first * run.stepMs, stepMs: run.stepMs, frames, levels }); } catch { /* presentation only */ }
      }
    }
    this.arm();
  }

  private arm(): void {
    if (this.timer !== null) return;
    this.timer = this.timersNow.set(() => { this.timer = null; this.flush(); }, this.knobs.pumpMs);
  }

  private disarm(): void { if (this.timer !== null) { this.timersNow.clear(this.timer); this.timer = null; } }
  private get timersNow(): AudioOutputTimers { return this.ports.timers?.() ?? defaultAudioTimers; }
}

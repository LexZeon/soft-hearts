// I-286 step 1: baseline predictors. Run through tsx (node node_modules/tsx/dist/cli.mjs ...) because they import the real TypeScript:
// the same rmsLevels EmotionalVoice calls before playback (40 ms RMS windows of 960 samples at 24 kHz) and the same VoiceMouthDrive
// the Unbound mouth uses (src/unbound/voice-mouth/), so "current" is what she does today and not a copy of it.
import { rmsLevels } from '../../../src/voice/speech-face/timing';
import { VoiceMouthDrive } from '../../../src/unbound/voice-mouth';
import { FLAP_PEAK } from '../../../shared/behaviors/part-mix/mouth';

/** The opening (0..FLAP_PEAK) at or above this share of FLAP_PEAK counts as an open mouth; below it the lips are shut. */
export const DEFAULT_OPEN_SHARE = 0.15;

/**
 * Today's mouth: loudness only, always the あ shape. Levels as the voice reports them (RMS per 40 ms, rmsLevels(samples, 960)),
 * read by VoiceMouthDrive at its own clock (it looks leadS = 50 ms ahead and gates against the loudest syllable around), then eased
 * with the drive's own easing rate as mouth.ts does (`ease: false` for the raw opening). Class = OPEN above the threshold, else CLOSED.
 * The window of 960 samples is the 24 kHz value EmotionalVoice uses; other rates scale it so a window is still 40 ms.
 */
export function currentMouth({ openShare = DEFAULT_OPEN_SHARE, ease = true } = {}) {
  return (samples, sampleRate, { stepMs, frames }) => {
    const levels = rmsLevels(samples, Math.round((sampleRate * 40) / 1000));
    const drive = new VoiceMouthDrive();
    drive.cue({ kind: 'levels', key: 'eval#0', aheadMs: 0, stepMs: 40, levels }, 0);
    const out = [];
    let value = 0;
    const dt = stepMs / 1000;
    for (let f = 0; f < frames; f++) {
      const now = (f + 0.5) * dt; // the frame's centre (where the truth is judged); the drive reads leadS = 50 ms further on, as live
      const target = drive.frame(dt, now, true);
      value = ease ? value + (target - value) * (1 - Math.exp(-drive.easeRate * dt)) : target;
      out.push(value >= openShare * FLAP_PEAK ? 'OPEN' : 'CLOSED');
    }
    return out;
  };
}

/** Always says one class (the scorer picks the majority class of the truth itself; this is for tests and quick looks). */
export const constant = (cls) => (samples, sampleRate, { frames }) => new Array(frames).fill(cls);

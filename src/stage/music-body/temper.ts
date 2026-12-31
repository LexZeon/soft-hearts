/**
 * What her mood and her character make of the same song: factors, every one exactly 1 at her own baseline (shared/mood/reading.ts), times
 * what her card's tendencies say she is like. Pure.
 *   D, N  she has more in her: bigger, and N quicker on her springs
 *   E     at ease: the quiet stretch is a longer closed-eyed listen and a wider slow sway
 *   O, M  close to you, missing you: she looks at you more in the song
 *   C     uneasy: smaller, looks at you less
 *   A     sleepy: smaller and softer, her lids lower
 *   B     not read: a song is not nobody talking to her, and her wish to dance already rose with it (music-choice.ts)
 */
import { deriveDispositions, gain, herMoodNow, liftOf, sleepyOf, type DispositionCard, type HerMoodSource } from '../../../shared/mood';

/** `size`..`sleepy` are her mood's; `nature` is her character's own size, the same in every mood. */
export interface MusicTemper { nature: number; size: number; quick: number; shut: number; slow: number; look: number; smile: number; sleepy: number }
export const EVEN_TEMPER: Readonly<MusicTemper> = Object.freeze({ nature: 1, size: 1, quick: 1, shut: 1, slow: 1, look: 1, smile: 1, sleepy: 0 });

export function musicTemper(view: (HerMoodSource & { parameters: object }) | null | undefined): MusicTemper {
  const mood = herMoodNow(view);
  if (!mood || !view) return { ...EVEN_TEMPER };
  let lively = 0, restrained = 0;
  try { const d = deriveDispositions(view.parameters as unknown as DispositionCard); lively = (d.lively - 50) / 50; restrained = (d.restrained - 50) / 50; } catch { /* a card without them: even */ }
  const D = liftOf(mood, 'D'), N = liftOf(mood, 'N'), E = liftOf(mood, 'E'), O = liftOf(mood, 'O'), C = liftOf(mood, 'C'), sleepy = sleepyOf(mood), uneasy = Math.max(0, C);
  return {
    nature: gain(lively, 0.8, 0.7, 1.35) * gain(restrained, -0.8, 0.7, 1.35),
    size: gain(D, 0.4, 0.65, 1.35) * gain(N, 0.25, 0.8, 1.2) * (1 - 0.4 * uneasy) * (1 - 0.5 * sleepy),
    quick: gain(N, 0.3, 0.8, 1.25) * (1 - 0.25 * sleepy),
    shut: gain(E, 0.5, 0.5, 1.5) * (1 - 0.6 * uneasy),
    slow: gain(E, 0.35, 0.75, 1.3),
    look: gain(O, 0.5, 0.5, 1.4) * (1 - 0.6 * uneasy) * (1 + 0.25 * Math.min(1, Math.max(0, mood.M / 100))),
    smile: gain(D, 0.6, 0.35, 1.5) * (1 - 0.6 * uneasy),
    sleepy,
  };
}

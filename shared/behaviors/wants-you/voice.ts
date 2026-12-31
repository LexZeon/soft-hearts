/**
 * How it is heard (the free voices' rate and pitch, −1..1 on top of her mood's own tone): saying it straight goes up and a little quicker; not
 * admitting it, a touch quick and low; the quiet one slower and lower; curious goes up at the end of everything. No new words, tags or calls for a paid voice.
 */
import type { SpeechTone } from '../../voice';
import type { WantsView } from '../../foundation/mood-wants';
import type { WantsWay } from './knobs';
import type { WantsWeights } from './weights';

const TONES: Readonly<Record<'jealous' | 'curious' | 'eased', Readonly<Record<WantsWay, readonly [rate: number, pitch: number]>>>> = {
  jealous: { direct: [0.3, 0.45], stubborn: [0.2, -0.35], quiet: [-0.5, -0.25] },
  curious: { direct: [0.4, 0.6], stubborn: [0.15, 0.3], quiet: [-0.1, 0.35] },
  eased: { direct: [0.15, 0.4], stubborn: [0, 0.2], quiet: [-0.2, 0.2] },
};
export function wantsTone(wants: WantsView | null | undefined, weights: WantsWeights): SpeechTone | null {
  if (!wants) return null;
  const table = TONES[wants.eased !== undefined ? 'eased' : wants.kind], size = wants.eased !== undefined ? 1 : Math.min(1.2, 0.4 + wants.depth / 80);
  let rate = 0, pitch = 0;
  for (const w of ['direct', 'stubborn', 'quiet'] as const) { rate += weights[w] * table[w][0] * size; pitch += weights[w] * table[w][1] * size; }
  return { rate, pitch };
}

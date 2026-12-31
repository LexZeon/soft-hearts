/**
 * I-286 step 3: the vowel mix the lips make = the voice's vowels (VowelShaper.shares) laid over what the expression asks (I-175,
 * shared/behaviors/part-mix/mouth.ts talkThroughMouth). The voice decides the shape; the expression pulls it a little toward its own
 * (a pout toward う/お, a smile toward い/え) and discounts the opening (`scale`, kept from the expression's own result). A vowel the model
 * lacks goes back to あ, and the floor keeps the lips parting at least flapFloor of an ordinary flap (a model's い parts them by nothing).
 * With no trust in the voice's vowels the result IS the expression's: today's あ-leaning mouth.
 */
import { VOWELS, type TalkThroughMouth, type Vowel, type VowelWeights } from '../../../shared/behaviors/part-mix/interface';
import { withFloor } from '../../../shared/behaviors/part-mix/mouth';
import { PART_MIX_KNOBS, type PartMixKnobs } from '../../../shared/behaviors/part-mix/knobs';

const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/**
 * `expression`: talkThroughMouth's result for this frame (never edited). `voice`: the five vowels' mix, sum 1. `trust` 0..1: how far to follow
 * it. `pull` 0..1: how strongly the expression's lean bends the voice's shape. `has`: the model has that vowel's morph.
 */
export function mixVoiceVowels(expression: TalkThroughMouth, voice: Readonly<VowelWeights>, trust: number, pull: number,
  has: (vowel: Vowel) => boolean, openness: Readonly<Record<Vowel, number>> | null, knobs: PartMixKnobs = PART_MIX_KNOBS): TalkThroughMouth {
  const t = clamp01(trust);
  if (!(t > 0)) return expression;
  const own = expression.vowels;
  // The voice's vowels the model lacks go back to あ.
  const heard: VowelWeights = { a: 0, i: 0, u: 0, e: 0, o: 0 };
  for (const vowel of VOWELS) { const share = Math.max(0, voice[vowel] ?? 0); if (vowel === 'a' || has(vowel)) heard[vowel] += share; else heard.a += share; }
  // How far the expression leans off あ (a pout, a smile): that part of the voice's shape bends toward it.
  let lean = 0;
  for (const vowel of VOWELS) if (vowel !== 'a') lean += own[vowel];
  const bend = clamp01(lean * clamp01(pull));
  const out: VowelWeights = { a: 0, i: 0, u: 0, e: 0, o: 0 };
  let sum = 0;
  for (const vowel of VOWELS) {
    const toward = vowel === 'a' || !(lean > 0) ? 0 : own[vowel] / lean;
    out[vowel] = t * ((1 - bend) * heard[vowel] + bend * toward) + (1 - t) * own[vowel];
    sum += out[vowel];
  }
  if (sum > 1e-9) for (const vowel of VOWELS) out[vowel] /= sum; else out.a = 1;
  return withFloor(expression.scale, out, openness, knobs);
}

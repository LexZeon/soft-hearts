// I-299 (docs/claude/2026-12-15-i299-melody.md): which "melody class" a character is, read from the numbers her card really carries.
// The user's idea The class decides how her tunes are written
// (mode, register, step or leap, rhythm, motif shape: the weights are in shared/behaviors/instrument-melody/knobs.ts); the instrument only plays them.
//
// What a card carries that is a number:
//   - her mood template (card.mood.parameters): the baseline of the five channels D O E N C (50 = the middle) and the four tendency weights
//     (playful, close, comfortable, cautious; 1 = the middle);
//   - her 声音描述, read for timbre words with the same reading the system voice uses (./voice-traits.ts), not a word table of its own.
// A card with none of these (or all of them in the middle) is the neutral class. Pure and deterministic; reads nothing else, writes nothing.
import { INSTRUMENT_MELODY_KNOBS, MELODY_CLASS_IDS, type MelodyClassId, type MelodyPrototype } from '../behaviors/instrument-melody/knobs';
import { voiceTraits } from './voice-traits';

export interface MelodyCardNumbers {
  /** The baseline of her five mood channels, 0 to 100 (50 = the middle). */
  baseline?: Partial<Record<'D' | 'O' | 'E' | 'N' | 'C', number>>;
  /** Her tendency weights (1 = the middle). */
  weights?: Partial<Record<'playful' | 'close' | 'comfortable' | 'cautious', number>>;
  /** Timbre words read from her voice description (shared/voice/voice-traits.ts). */
  timbre?: readonly string[];
}

export interface MelodyClassReading { id: MelodyClassId; /** The score of every class (higher is nearer); the winner has the highest. */ scores: Readonly<Record<MelodyClassId, number>> }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** A baseline number as -1 .. 1 around the middle; anything that is not a number is the middle. */
const level = (value: unknown): number => finite(value) ? Math.max(-1, Math.min(1, (value - 50) / 50)) : 0;
/** A tendency weight as how far it is from 1 (clamped); anything that is not a number is the middle. */
const lean = (value: unknown): number => finite(value) ? Math.max(-1, Math.min(1, value - 1)) : 0;

/** The numbers of a card as the seven features a prototype is described in. */
export function melodyFeatures(numbers: MelodyCardNumbers | null | undefined): Omit<MelodyPrototype, 'timbre'> {
  const b = numbers?.baseline, w = numbers?.weights;
  return { e: (level(b?.D) + level(b?.E)) / 2, w: level(b?.O), r: level(b?.C), n: level(b?.N), p: lean(w?.playful), c: lean(w?.cautious), k: lean(w?.comfortable) };
}

/** The class these numbers are nearest to; no numbers (or all near the middle) is neutral. */
export function readMelodyClass(numbers: MelodyCardNumbers | null | undefined, knobs = INSTRUMENT_MELODY_KNOBS): MelodyClassReading {
  const f = melodyFeatures(numbers), words = new Set(numbers?.timbre ?? []);
  const scores = {} as Record<MelodyClassId, number>;
  for (const id of MELODY_CLASS_IDS) {
    const p = knobs.prototypes[id];
    const distance = (f.e - p.e) ** 2 + (f.w - p.w) ** 2 + (f.r - p.r) ** 2 + (f.n - p.n) ** 2 + (f.p - p.p) ** 2 + (f.c - p.c) ** 2 + (f.k - p.k) ** 2;
    const matches = Math.min(2, p.timbre.filter(word => words.has(word)).length);
    scores[id] = -distance + matches * knobs.timbreBonus + (id === 'neutral' ? knobs.neutralMargin : 0);
  }
  let best: MelodyClassId = 'neutral';
  for (const id of MELODY_CLASS_IDS) if (scores[id] > scores[best]) best = id;
  return { id: best, scores };
}

/** The class of a card: the numbers it carries (its mood template, its voice description) read as above. */
export function melodyNumbersOfCard(card: { mood?: { parameters?: { baseline?: unknown; weights?: unknown } }; voice?: { description?: string } } | null | undefined): MelodyCardNumbers {
  const parameters = card?.mood?.parameters;
  const numbers: MelodyCardNumbers = {};
  if (parameters?.baseline && typeof parameters.baseline === 'object') numbers.baseline = parameters.baseline as MelodyCardNumbers['baseline'];
  if (parameters?.weights && typeof parameters.weights === 'object') numbers.weights = parameters.weights as MelodyCardNumbers['weights'];
  const description = card?.voice?.description;
  if (typeof description === 'string' && description.trim()) numbers.timbre = voiceTraits(description, '').timbre;
  return numbers;
}
export const melodyClassOfCard = (card: Parameters<typeof melodyNumbersOfCard>[0]): MelodyClassId => readMelodyClass(melodyNumbersOfCard(card)).id;

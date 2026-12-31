/** I-299: how a sentence of a reply ended (so the next one can answer a question): the end of its last phrase, read with the same phrase cutter the tune uses. */
import { phrasesOf, type MelodyPhraseEnd } from './phrases';

/** A very long phrase cap and no breath: the cut in the middle of a long stretch never matters for how the sentence ended. */
export function sentenceEndOf(text: string): MelodyPhraseEnd | undefined {
  try { return phrasesOf(text, 10_000, 0).at(-1)?.end; } catch { return undefined; }
}

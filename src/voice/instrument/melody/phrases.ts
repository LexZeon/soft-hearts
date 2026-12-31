/**
 * I-299: the text's sounds gathered into phrases (the stretches between marks) and the phrases into sentences. A phrase is what one tune
 * arc is written over: it rises to a high point and comes down to a cadence the mark that ends it decides. A long stretch with no mark
 * at all is split in the middle (a singer takes a breath), the pieces about equal in length.
 */
import { tokenize, type PhraseEnd, type Token } from '../tokenize';

export interface PhraseSyllable {
  text: string;
  /** Seconds of the small gap after a word (0 inside a word). */
  gapAfter: number;
  /** How many long-vowel marks (ー) stretch it. */
  stretch: number;
}
/** How a phrase ends: by one of the marks, by being cut in the middle of a long stretch, or because the text just stops. */
export type MelodyPhraseEnd = PhraseEnd | 'split' | 'none';
export interface Phrase {
  syllables: PhraseSyllable[];
  end: MelodyPhraseEnd;
  /** Seconds of the mark's own pause at a calm pace (0 for a split or a text that just stops). */
  pause: number;
  /** This phrase ends a sentence (a full stop, a question, "!", "……", or the end of the text); a comma does not. */
  closes: boolean;
}

export function splitPhrases(tokens: readonly Token[], phraseMax: number, splitBreathS: number): Phrase[] {
  const raw: Phrase[] = [];
  let current: PhraseSyllable[] = [];
  const close = (end: MelodyPhraseEnd, pause: number) => {
    if (current.length) raw.push({ syllables: current, end, pause, closes: end !== 'comma' && end !== 'split' });
    current = [];
  };
  for (const token of tokens) {
    if (token.kind === 'syl') current.push({ text: token.text, gapAfter: 0, stretch: 0 });
    else if (token.kind === 'extend') {
      const last = current.at(-1) ?? raw.at(-1)?.syllables.at(-1);
      if (last) last.stretch++;
    } else if (token.end === 'space') { const last = current.at(-1); if (last) last.gapAfter += token.seconds; }
    else close(token.end, token.seconds);
  }
  close('none', 0);
  const out: Phrase[] = [];
  for (const phrase of raw) {
    const n = phrase.syllables.length, pieces = Math.max(1, Math.ceil(n / Math.max(3, phraseMax)));
    if (pieces === 1) { out.push(phrase); continue; }
    let from = 0;
    for (let k = 0; k < pieces; k++) {
      const to = Math.round(n * (k + 1) / pieces), last = k === pieces - 1;
      out.push({ syllables: phrase.syllables.slice(from, to), end: last ? phrase.end : 'split', pause: last ? phrase.pause : splitBreathS, closes: last ? phrase.closes : false });
      from = to;
    }
  }
  return out;
}

export const phrasesOf = (text: string, phraseMax: number, splitBreathS: number): Phrase[] => splitPhrases(tokenize(text), phraseMax, splitBreathS);

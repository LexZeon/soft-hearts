/**
 * I-288 (Codex T-678, docs/claude/2026-12-11-i288-score-mouth.md): a sentence of hundreds of sounds without a full stop is made in pieces, so
 * the first one is heard soon and no piece comes near the player's limit (2000 characters were one sound of 200-270 s, over it: the whole
 * reading failed). Cut after a comma where there is one, else between words, else between written characters; punctuation stays with what it
 * follows. Language-general (soundCount, tokenize.ts). Pure.
 */
import { soundCount } from './tokenize';

/** A sentence of up to this many sounds (about 13-17 s) is one piece: ordinary sentences are never cut. */
export const PIECE_SOUNDS = 120;

const CLAUSES = /(?<=[,，、;；:：…~～—])/u;
const WORDS = /(?<=\s)/u;

export function sentencePieces(text: string, most = PIECE_SOUNDS): string[] {
  if (soundCount(text) <= most) return [text];
  const pieces: string[] = [], graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let piece = '', sounds = 0;
  const add = (part: string, finer: ((part: string) => Iterable<string>)[]): void => {
    const count = soundCount(part);
    if (count > most && finer.length) { for (const smaller of finer[0](part)) add(smaller, finer.slice(1)); return; }
    if (sounds && sounds + count > most) { pieces.push(piece); piece = ''; sounds = 0; }
    piece += part; sounds += count;
  };
  add(text, [part => part.split(CLAUSES), part => part.split(WORDS), part => Array.from(graphemes.segment(part), item => item.segment)]);
  pieces.push(piece);
  return pieces;
}

import { stripEmphasis } from './emphasis-marks';
// What the voice reads of a sentence she shows (docs/claude/2026-11-03-draft-leak-fix.md): a stage direction in brackets or
// between single asterisks ("（把脸埋低）", "(smiles)", "*揉了揉眼睛*") and a kaomoji in brackets stay in the bubble but are
// not read aloud. Applied at the last step before a voice engine (system voice in the renderer, the cloud voice in the host
// after the segment was authorized against what the bubble shows), so the display, the archive and that check are unchanged.
//
// A direction can be long, run over a line break or hold another bracket. The sentence segmenter keeps one whole
// (reply-segments.ts, c642 16); one that still arrives in two ("（她愣了一下。" and "然后笑了）好呀。", docs/claude/
// 2026-11-03-draft-first-char.md) is caught here: a full-width bracket left open runs to the end of its sentence (or of its
// line, when no sentence ends: she may just have forgotten to close it, and the rest of the line is hers to say), and a closing
// one with no opening bracket before it ends a direction that began earlier, unless it closes a list number ("1）先吃饭").

/** A pair of brackets around up to a paragraph of text (single line breaks inside), innermost first. Any length (c642 17). */
const FULL_WIDTH = /（[^（）]*）/gu;
const HALF_WIDTH = /\([^()]*\)/gu;
// What was taken out stays marked until the stars are read: in "*（笑）*" they are a pair around it and go too, not two stars left to say.
const GONE = '\uE000';
const bracketed = (pair: string): string => /\n[ \t　]*\n/u.test(pair) ? pair : GONE;
// One pair of single asterisks around an action on one line, not "**bold**", not "2 * 3 * 4" (blanks just inside the stars)
// Stars inside Latin words on both sides ("f*ck … f*ck", "5*3*2") are no action; "Okay*smiles*" is one.
const STARS = /(?<!\*)\*(?![\s*])([^*\n]{1,600}?)(?<![\s*])\*(?!\*)/gu;
const LATIN = /^[A-Za-z0-9]$/u;
const starred = (pair: string, _inner: string, at: number, line: string): string =>
  LATIN.test(line[at - 1] ?? '') && LATIN.test(line[at + pair.length] ?? '') ? pair : ' ';
/** What may stand in front of "）" when it numbers a list item, not ends a direction: "1）", "b）", "三）", after a blank or a mark. */
const LIST_NUMBER = /(?:^|[\s\uE000，。：:；;、！？!?])(?:\d{1,2}|[A-Za-z]|[一二三四五六七八九十]{1,3})[ \t　]*$/u;

/** An opening bracket nothing closed, up to the end of its sentence. */
const LEFT_OPEN = /（[^。！？!?]*[。！？!?]*/gu;

/** A full-width bracket whose partner is in another sentence (or never came): the direction part of this line goes. */
function strayBrackets(line: string): string {
  const close = line.indexOf('）');
  if (close >= 0 && !LIST_NUMBER.test(line.slice(0, close))) line = GONE + line.slice(close + 1);
  return line.replace(LEFT_OPEN, GONE);
}

/** The text to speak; '' when nothing but stage directions and punctuation is left. */
export function speakableText(text: string): string {
  let spoken = stripEmphasis(text); // "**晶莹**": the words, not the stars (T-250; new replies already arrive without them)
  // Nested brackets go from the inside out ("（她笑了（小声））"); a few rounds are plenty for anything she writes.
  for (let round = 0; round < 4; round++) {
    const next = spoken.replace(FULL_WIDTH, bracketed).replace(HALF_WIDTH, bracketed);
    if (next === spoken) break;
    spoken = next;
  }
  spoken = spoken.split('\n').map(strayBrackets).join('\n').replace(STARS, starred)
    .replaceAll(GONE, ' ').replace(/[ \t　]{2,}/gu, ' ').replace(/^[ \t　]+|[ \t　]+$/gmu, '').trim();
  return /[\p{L}\p{N}]/u.test(spoken) ? spoken : '';
}

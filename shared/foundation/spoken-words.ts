/**
 * The words of a spoken line without what a recognizer adds by itself: case, spaces, commas, full stops. A question mark stays: "你吃了" and
 * "你吃了？" are not the same thing said. I-257 asks it whether the finished sentence is the one she has already thought about.
 */
export function spokenWords(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}?]/gu, '').replace(/\?+/g, '?');
}

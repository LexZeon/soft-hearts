/**
 * What of a recognized clip is not hers (docs/claude/2026-12-26-call-onset.md). Her voice is in the microphone beside the user's, or before it, or alone:
 * the recognizer writes down whatever it hears. `rest` finds the stretches she has just said, with a few characters misheard in them, and gives what is
 * left. Pure; it only sees characters (src and host decide by `judge.ts`).
 */
/** As many in a row as nobody says beside her by chance. */
const RUN = 3;
/** So many misheard in a row do not end a stretch of hers. */
const MISHEARD = 2;
/** What is left between two stretches of hers and shorter than this is her too, misheard. */
const LEFT = 3;

/** Which characters (or words) of the clip lie in a stretch of hers. */
export function hersIn(said: readonly string[], hers: readonly string[]): boolean[] {
  const mine = said.map(() => false);
  for (let i = 0; i < said.length; i++) for (let j = 0; j < hers.length; j++) {
    if (said[i] !== hers[j] || (i && j && said[i - 1] === hers[j - 1])) continue; // only from where a run begins
    let n = 0;
    while (i + n < said.length && j + n < hers.length && said[i + n] === hers[j + n]) n++;
    if (n < RUN) continue;
    for (const step of [1, -1]) {
      let at = step > 0 ? i + n - 1 : i, there = step > 0 ? j + n - 1 : j, missed = 0, last = at;
      while (missed <= MISHEARD && said[at + step] !== undefined && hers[there + step] !== undefined) {
        at += step; there += step;
        if (said[at] === hers[there]) { last = at; missed = 0; } else missed++;
      }
      for (let k = Math.min(i, last); k <= Math.max(i + n - 1, last); k++) mine[k] = true;
    }
  }
  return mine;
}
/** The stretches that are not hers, longest enough to be somebody's words. None of hers in it: the whole. */
export function restOf<T>(said: readonly T[], mine: readonly boolean[]): T[][] {
  const out: T[][] = [];
  let part: T[] = [];
  for (let i = 0; i <= said.length; i++) if (i < said.length && !mine[i]) part.push(said[i]!); else { if (part.length >= LEFT || part.length === said.length) out.push(part); part = []; }
  return out.filter(piece => piece.length);
}

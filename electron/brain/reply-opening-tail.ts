// Is a private tail marker in her raw words the tail itself, or does her planning only name it ("再附上<sh-state-…>")? Told by what stands around it
// (reply-opening.ts realTailAt walks through them; docs/claude/2026-12-21-opening-marker-in-planning.md rule 4). Pure text; the answer for a text
// is the answer for every longer one, once it is not 'wait'.
//   * On a line of its own it is the tail (she is asked to write it so).
//   * On her line, behind an opening marker, it is the tail when its JSON follows, and never behind words that lead into it.
//   * On a line with no opening marker in front, whether the words there are over or not, only what follows tells (c616,
//     docs/claude/2026-12-22-talking-c616.md): she was planning when two of these three stand behind the JSON: another tail (her reply's own),
//     an opening marker with words behind it, and the sentence going on from a verb in front ("写<sh-state-…>{…}。\n嗨。"). One alone is no
//     reason ("这个给你用<tail>。\n晚安", a note that talks about the marker): she forgot the marker, the words in front are hers. Taken
//     wrongly, either way, her words are lost.
//   * With broken JSON or none it is the tail when nothing stands behind it (another note or an opening marker alone is nothing); else it was only
//     named. That is known at the end of the stream, where a tail stands anyway.
import { openingMarks } from '../../shared/brain/opening-marker';

/** What a tail begins with. */
const TAIL_JSON = /^\s*\{\s*["}]/u;
/** In front of a tail on the same line: the sentence goes on into it ("…, then", "再附上"), so she is talking about it. */
const LEADS_INTO = /(?:[，,、；;:：（(]|附上?|加上|再|然后|接着|(?<![A-Za-z])(?:then|and|with|add|plus|by|the))\s*$/iu;
/** Of those, the one that is her own word as well ("小票我帮你附"): with no opening marker in front it counts as the verb of a tail does. */
const ATTACHES = /附\s*$/u;
/** In front of a tail: the verb it is the object of. */
const VERB_OF_TAIL = /(?:[写用放]|写上|写下|输出|(?<![A-Za-z])(?:write|append|use|using|output|put|on))\s*$/iu;
/** Behind the JSON: the same sentence goes on or ends, and her words come on a later line. */
const SENTENCE_GOES_ON = /^[^\n]*[\p{L}。.，,；;][^\n]*\n\s*[^\s]/u;
/** One of the private markers, not an opening one. */
const PRIVATE_BLOCK = /<\/?sh-(?!o)[^<>\s]*>/u;

/** What stands behind a tail (`behind`: the text after its marker): after its end marker, else after its JSON ('' when the stream stopped in it), else all of it. */
export function behindTail(behind: string): string {
  const first = PRIVATE_BLOCK.exec(behind);
  if (first?.[0][1] === '/') return behind.slice(first.index + first[0].length);
  if (!/^\s*\{/u.test(behind)) return behind;
  let depth = 0, quoted = false;
  for (let at = behind.indexOf('{'); at < behind.length; at++) {
    const char = behind[at];
    if (quoted) { if (char === '\\') at++; else if (char === '"') quoted = false; }
    else if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return behind.slice(at + 1);
  }
  return behind.includes('<sh-') ? behind : '';
}

/** Words that stand behind a tail, outside every other note; opening markers are no words. */
function wordsBehind(rest: string): string {
  let words = '';
  for (;;) {
    const next = PRIVATE_BLOCK.exec(rest);
    words += next ? rest.slice(0, next.index) : rest;
    if (!next) return words.replace(/<\/?sh-open[^<>\s]*>/gu, '').trim();
    rest = behindTail(rest.slice(next.index + next[0].length));
  }
}

/** `line`: what stands in front of the marker on its line; `behind`: what follows it; `opened`: an opening marker stands somewhere in front. */
export function tailStands(line: string, behind: string, opened: boolean, final: boolean): 'tail' | 'named' | 'wait' {
  if (!line.trim()) return 'tail';
  const attaches = !opened && ATTACHES.test(line), json = TAIL_JSON.test(behind);
  if (LEADS_INTO.test(line) && !attaches) return 'named';
  if (opened && json) return 'tail';
  const rest = behindTail(behind), next = PRIVATE_BLOCK.exec(rest);
  if (!json) return !final ? 'wait' : wordsBehind(rest) ? 'named' : 'tail';
  // Judged once: when the next private block is here, or the stream is over.
  if (!next && !final) return 'wait';
  const more = next ? rest.slice(0, next.index) : rest;
  const marked = openingMarks(more, null).some(mark => mark.place === 'opens' || mark.place === 'inside');
  return [!!next, marked, attaches || (VERB_OF_TAIL.test(line) && SENTENCE_GOES_ON.test(more))].filter(Boolean).length > 1 ? 'named' : 'tail';
}

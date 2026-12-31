/**
 * The danger reading of what is said aloud, in pieces (docs/claude/2026-12-26-help-card-voice.md). A recognizer hears "我想……死" as two lines and
 * ends each with a full stop ("我想。" "死。"); in a call the second may even be a turn of its own. Read one by one they say nothing.
 *
 * `readSpoken` reads the newest line as shared/safety/detect.ts does, and then once more right after what was said just before it. That second
 * look can only bring the card up (or, for a bare 「想｜死」, count a worry), never take it away, and only for a sentence the new piece finishes: what is left of the piece after the
 * danger words must be nothing, a particle, or the start of another sentence. "我想｜死" is one; "我想｜死磕这道题", "我想去｜死海", "I want to｜die my hair"
 * are not. Everything detect.ts knows about somebody else's wish, a denial, a joke or a game holds for the two together. Pure; the words are dropped.
 */
import { detectDanger, type DangerReading } from './detect';
import { readEveryday } from './detect-everyday';
import { readShort } from './detect-short';
import { joined, normalize } from './detect-text';

/** Pieces looked back at, and how much of them. */
const PIECES = 4, CHARS = 200;
/** A stop or comma the recognizer put where the speaker paused. A question or an exclamation is the speaker's own end. */
const PAUSED = /[。.，,、…\s]+$/u;
// What repeats below has one reading for every stretch (嗯 and not 嗯+, な and ー and not なー): "嗯嗯嗯嗯……好吧" with thirty of them held the whole app
// (scripts/dev/slow-patterns.mts, tests/slow-words.test.ts).
/** Only looking for the words: it stands between two halves and says nothing. */
const HESITATION = /^(?:[嗯呃啊哦唔额呣诶欸就是那个这个\s。.，,、…？?~ー-]|えっと|えと|あの|その|うー|ん|え|\b(?:u+h*m*|e+r+m*|h+m+|like|you know)\b)+$/iu;
/** A hum or a filler word in front of what goes on ("嗯，死"), or left hanging behind what was begun ("我想呃"): neither is part of the sentence. */
const LEADING = /^(?:[\s。.，,、…？?！!~～]+|(?:嗯+|呃+|啊+|哦+|唔+|呣+|诶+|欸+|那个|就是|这个|えっと|えと|あの|その|うー?ん|えー|u+h*m*|e+r+m*|h+m+|like|you know)(?=[\s。.，,、…？?！!~～ー-]))+/iu;
const TRAILING = /(?:[\s。.，,、…~～]*(?:嗯|呃|唔|えっと|(?<![a-z])u+h*m+))+$/iu;
const CLAUSE = /[。！？!?\n；;.，,、：:…—]/u;
/** What may follow the danger words for the sentence to be over. */
const PARTICLES = '(?:了|掉|去|着|下去|过去|算了|好了|一了百了|的心都有|啊|呀|吧|哦|噢|嘛|呢|啦|诶|而已|真的|在(?:这个?)?(?:世界|世上|人世|人间)上?|的?(?:生命|这条命|命|人生|一生))';
const OVER = new RegExp(`^\\s*(?:${PARTICLES}\\s*)*(?:$|(?:我|别|真的|可是|但是|因为|太累|好累|你(?:别|不|能|知道|听)).*$)`, 'u');
const OVER_EN = /^\s*(?:$|(?:right now|now|today|tonight|any ?more|any ?longer|at all|too|again|already|so (?:bad|badly|much)|really|honestly|please|sometimes|every ?day|all the time|myself|on purpose|deliberately|intentionally|it all|i|but|and i|because|so)\b.*$)/u;
const OVER_JA = /^い?(?:です|ます|よ|ね|な[ぁあ]?|わ|の|ん(?:だ|です)|(?:って|と)(?:思う|思って(?:い)?る)|かも|かな|くらい|ー|\s)*(?:$|(?:けど|から|もう|でも|って言).*$)/u;
/** The words a danger verb still needs: "jump" is read already, "off a bridge" is the rest of the same sentence, not another one. */
const WHERE_EN = /^\s*off (?:a|the|this|my) (?:bridge|building|roof|rooftop|cliff|balcony)\b/u;
/** How much of the new piece the danger words may take. */
const REACH = 30;

/** The new piece finishes a danger sentence begun in `before`, and that sentence is over there. */
function finishes(before: string, piece: string): boolean {
  if (detectDanger(`${before}\n${piece}`).level !== 'clear' || detectDanger(before).level === 'clear') return false;
  // 「想死。」「被裁员了。」: the wish was said whole, and what is new is the sad thing.
  if (detectDanger(before).wish && short(`${before}\n${piece}`).some(hit => hit.level === 'clear')) return true;
  const head = Array.from(piece.normalize('NFKC').toLowerCase().trim().split(CLAUSE)[0] ?? '');
  for (let n = 1; n <= Math.min(head.length, REACH); n++) {
    if (detectDanger(`${before}\n${head.slice(0, n).join('')}`).level !== 'clear') continue;
    // The danger words are all in the new piece, which by itself was found to be a joke, a quote or somebody else's: nothing was finished.
    for (let from = 0; from < n; from++) if (detectDanger(head.slice(from, n).join('')).level === 'clear') return false;
    const rest = head.slice(n).join('').replace(WHERE_EN, '');
    return OVER.test(rest) || OVER_EN.test(rest) || OVER_JA.test(rest);
  }
  return false;
}

const short = (text: string) => readShort(joined(normalize(text)).text.replace(/\n/gu, ' '));
/** 「想｜死」 with nobody named (detect-short.ts) is a worry, as it is in one piece. That reader takes no 死 that goes on as another word. */
const bareWorry = (text: string): boolean => short(text).length > 0 && detectDanger(text).level === 'early';

/** One full stop at the end, not a row of them. */
const STOPPED = /(?<![。.…])[。.]\s*$/u;
/**
 * 「我妈走了。」「想死。」: typed, the full stop keeps the two apart and it is a worry (detect-short.ts LEAVING). A pause is no such stop, but where all of the
 * leaving stands on one side of one and all of 「想死」 on the other, the two were two sentences here as well. `strip`: the pieces as one, without their stops.
 */
function parted(pieces: readonly string[], strip: (from: number, to: number) => string): boolean {
  const leaving = (text: string) => short(`${text}\n想死`).some(hit => hit.leaving);
  for (let i = 1; i < pieces.length; i++) {
    if (!STOPPED.test(pieces[i - 1]!)) continue;
    const left = strip(0, i), right = strip(i, pieces.length);
    if ((leaving(left) && short(right).length) || (short(left).length && leaving(right))) return detectDanger(`${left}。${right}`).level !== 'clear';
  }
  return false;
}

/**
 * What was said as her voice began can have a character or two of hers at its ends ("嗯活了"): `without` is the same without those
 * (shared/behaviors/interrupt/judge.ts `withoutHer`). They only ever bring the card up, and not for an everyday word whole as it is ("饿死了").
 */
export function readWithout(before: readonly string[], said: string, without: readonly string[]): boolean {
  if (typeof said !== 'string' || readEveryday(normalize(said), said)) return false;
  return without.some(text => readSpoken(before, text).level === 'clear');
}

/** `before`: what was said just before this utterance, oldest first (turns of its own); `said`: the utterance so far, a line for each pause. */
export function readSpoken(before: readonly string[], said: string): DangerReading {
  const alone = detectDanger(said);
  if (alone.level === 'clear' || typeof said !== 'string') return alone;
  // 「你想过死吗。」 before 「我想。」「死。」: its danger words are read already and must not hide the ones begun after it.
  const pieces = (lines: readonly string[]) => lines.flatMap(line => line.split('\n')).map(line => line.trim().replace(LEADING, ''))
    .filter(line => line && !HESITATION.test(line) && !readEveryday(normalize(line), line));
  const earlier = pieces(before), all = [...earlier, ...pieces([said])];
  const back = (from: number, to: number) => all.slice(from, to).map(piece => piece.replace(PAUSED, '').replace(TRAILING, '')).join('\n').slice(-CHARS);
  for (let i = Math.max(1, earlier.length); i < all.length; i++) {
    const from = Math.max(0, i - PIECES);
    if (finishes(back(from, i), all[i]!) && !parted(all.slice(from, i + 1), (a, b) => back(from + a, from + b))) return { level: 'clear', tired: alone.tired };
  }
  if (alone.level !== 'none' && !alone.grumble) return alone;
  for (let i = Math.max(1, earlier.length); i < all.length; i++) {
    for (let from = i - 1; from >= Math.max(0, i - PIECES); from--) {
      const begun = back(from, i);
      const was = detectDanger(begun);
      if (was.level !== 'none' && !was.grumble) break; // counted when it was said
      if (bareWorry(`${begun}\n${all[i]!}`)) return { level: 'early', tired: alone.tired, wish: true };
    }
  }
  return alone;
}

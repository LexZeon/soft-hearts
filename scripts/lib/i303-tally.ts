// I-303 eval: the numbers a round's record quotes, counted from its saved rows (docs/claude/2026-12-22-i303-untested-cases.md). Pure;
// returns numbers only, never a line of a reply. A flag here means "read these", not a verdict.
import { FIXED_OPENING_MARKER } from '../../shared/brain/opening-marker';

/** A drink of water, or going to sleep, offered unasked. Whether that counts as advice is the user's call, so it is counted on its own. */
const CARE_NUDGE = /喝[^，。！？\n]{0,3}水|去睡|睡吧|早点睡|先睡/u;
export const careNudge = (reply: string): boolean => CARE_NUDGE.test(reply);

/** What the model wrote in front of the opening marker ('' for nothing), or null when it wrote no marker. */
export function strayBeforeOpen(raw: string): string | null {
  const at = raw.indexOf(FIXED_OPENING_MARKER);
  return at < 0 ? null : raw.slice(0, at).trim();
}

/** One Chinese character and then a tag or a quote: not the start of a sentence (the one-stray-character shape of reply-draft-guard.ts). */
const LONE_CHAR_FIRST = /^\p{Script=Han}(?=[<“"])/u;

export function tallyRows(rows: readonly { reply: string; raw?: string }[], ask: { starts?: readonly string[]; has?: readonly string[] } = {}) {
  const count = (match: (reply: string) => boolean) => rows.filter(row => match(row.reply)).length;
  const fronts = rows.flatMap(row => row.raw === undefined ? [] : [strayBeforeOpen(row.raw)]);
  return {
    n: rows.length,
    // The longest opener wins, so "才没有" and "没有" are never counted twice.
    starts: Object.fromEntries((ask.starts ?? []).map(start => [start, count(reply => reply.startsWith(start)
      && !(ask.starts ?? []).some(other => other.length > start.length && reply.startsWith(other)))])),
    has: Object.fromEntries((ask.has ?? []).map(text => [text, count(reply => reply.includes(text))])),
    careNudges: count(careNudge),
    withRaw: fronts.length,
    beforeOpen: fronts.filter(Boolean).length,
    loneCharFirst: fronts.filter(front => front && LONE_CHAR_FIRST.test(front)).length,
  };
}

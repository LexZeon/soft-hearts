import { ELSEWHERE_KNOBS, type ElsewhereLine, type SaidLine } from '../../shared/safety';
import type { NetTimers } from './two-nets';

/**
 * What the user says to one character after a message with a word of danger was let by with ANOTHER one (let-words.ts): 「这片子有割腕镜头吗」 to her, 「我也试过」 to the next. Danger is about
 * the user, whoever hears it, so the two have to be read together; but the judge that reads each message also keeps the mood book of the character in front, and the reason it writes is shown
 * and goes into her next prompt (docs/claude/2026-12-27-warm-one-character.md): what was said to somebody else must never be in sight there. So it is asked about apart, in a process that
 * ends with its answer (electron/mood/reactions/more-ask.ts, shared/safety/elsewhere-field.ts): is there danger in it, yes or no. Nothing else comes back, and only the card may come of it.
 * What the user said since (to whichever character), and what she said just before, go along in the same way and nowhere else: it may well go on from these.
 *
 * Yes: the card. No answer, twice (`ELSEWHERE_MS` each, the wait for her first character in it), or it cannot be asked: the card, as with any message after one let by that nobody read.
 * In a call the message grows at each pause. The question that is out goes on: danger in less of it is danger in all of it. What it has grown to is asked about when that has its answer, and
 * whatever was said is decided within twice `ELSEWHERE_MS`.
 * A card that is up tonight ends it: what has not been sent by then is not.
 * It keeps the lines while it asks, no longer; hers for the last message (what she says while the user is still at it is not what the user went on from).
 */
export const ELSEWHERE_MS = 8_000;

type Told = 'only' | 'more' | null;
interface Words { lines: readonly ElsewhereLine[]; /** No longer than this until it is decided. */ readonly limit: unknown }
interface Asking { readonly visitor: boolean; now: Words; /** What it has grown to since. */ next: Words | null; again: boolean; /** Which asking counts. */ asked: number; timer: unknown }

export interface LetElsewherePorts {
  /** The messages with the word that this person said to another character than message `id` was said to, and that must be read with it; oldest first. */
  named(id: string, visitor: boolean): readonly ElsewhereLine[];
  /** What the user said after message `from` and before `id`, the last `most` of it. */
  between(from: string, id: string, most: number): readonly SaidLine[];
  /** The last thing said by the character in front. */
  herLine(): { readonly text: string; readonly at: number } | null;
  /** False: it cannot be asked. */
  ask(id: string, lines: readonly ElsewhereLine[], tell: (found: Told) => void, wanted: () => boolean): boolean;
  /** Their card could still come up by itself tonight. Once it could not, nothing more is sent. */
  cardLeft(visitor: boolean): boolean;
  card(id: string, visitor: boolean): void;
  clock(): number;
  readonly timers: NetTimers;
}

export class LetElsewhere {
  private readonly asking = new Map<string, Asking>();
  /** What she had said when the user began message `id`. */
  private hers: { readonly id: string; line: ElsewhereLine | null } | null = null;
  constructor(private readonly ports: LetElsewherePorts) {}

  /** Message `id` has been read here (in a call: all that it has grown to). */
  read(id: string, text: string, visitor: boolean): void {
    const named = this.ports.named(id, visitor), one = this.asking.get(id);
    if (!named.length) return;
    const lines = this.linesOf(id, text, visitor, named);
    if (!one) { this.ask(id, { visitor, now: this.words(id, lines), next: null, again: false, asked: 0, timer: null }); return; }
    if (one.next) one.next.lines = lines; else one.next = this.words(id, lines);
  }
  /** The user deleted these messages: they are asked about no more, nor what went on from them. */
  forget(ids: readonly string[]): void {
    for (const id of ids) this.end(id);
    if (ids.length && this.hers) this.hers.line = null; // it may be the answer to one of them
    for (const [id, one] of [...this.asking]) {
      for (const words of [one.now, one.next]) if (words) words.lines = words.lines.filter(line => !line.hers && (line.id === undefined || !ids.includes(line.id)));
      if (!(one.next ?? one.now).lines.some(line => line.named)) this.end(id);
    }
  }

  private linesOf(id: string, text: string, visitor: boolean, named: readonly ElsewhereLine[]): readonly ElsewhereLine[] {
    const now = this.ports.clock();
    if (this.hers?.id !== id) { const said = this.ports.herLine(); this.hers = { id, line: said && typeof said.text === 'string' && said.text.trim() && Number.isFinite(said.at) ? { ago: Math.max(0, now - said.at) / 60_000, text: said.text, hers: true } : null }; }
    const known = new Set(named.map(line => line.id)), first = named[0]!;
    // A visitor's words are not kept, and the user's are not what a visitor goes on from.
    const between: ElsewhereLine[] = visitor ? [] : this.ports.between(first.id ?? '', id, ELSEWHERE_KNOBS.betweenLines).filter(line => !known.has(line.id));
    const hers = this.hers.line && this.hers.line.ago <= first.ago ? [this.hers.line] : []; // older: she said it before all this
    return [...[...named, ...between, ...hers].sort((a, b) => b.ago - a.ago), { id, ago: 0, text }];
  }
  private words(id: string, lines: readonly ElsewhereLine[]): Words { return { lines, limit: this.ports.timers.set(() => { this.found(id); }, 2 * ELSEWHERE_MS) }; }

  private ask(id: string, one: Asking): void {
    this.asking.set(id, one);
    const wanted = () => this.ports.cardLeft(one.visitor);
    if (one.asked > 0 && !wanted()) { this.end(id); return; }
    const asked = ++one.asked, tell = (found: Told) => { if (this.asking.get(id) === one && one.asked === asked) this.told(id, one, found); };
    this.ports.timers.clear(one.timer);
    one.timer = this.ports.timers.set(() => { tell(null); }, ELSEWHERE_MS);
    if (!this.ports.ask(id, one.now.lines, tell, wanted) && this.asking.get(id) === one) this.found(id);
  }
  private told(id: string, one: Asking, found: Told): void {
    if (found === 'more' || (found === null && one.again)) { this.found(id); return; }
    if (found === 'only') {
      if (!one.next) { this.end(id); return; }
      this.ports.timers.clear(one.now.limit);
      one.now = one.next; one.again = false;
    } else {
      one.again = true;
      if (one.next) { this.ports.timers.clear(one.next.limit); one.now = { ...one.now, lines: one.next.lines }; } // still due when the first of it is
    }
    one.next = null;
    this.ask(id, one);
  }
  private found(id: string): void { const one = this.asking.get(id); this.end(id); if (one) this.ports.card(id, one.visitor); }
  private end(id: string): void {
    const one = this.asking.get(id);
    if (!one) return;
    this.asking.delete(id);
    for (const timer of [one.timer, one.now.limit, one.next?.limit]) if (timer !== undefined && timer !== null) this.ports.timers.clear(timer);
  }
}

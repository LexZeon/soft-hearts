// One reply that Claude Code had to ask for twice (docs/claude/2026-12-23-refusal.md; docs/claude/brain-interface.md lists the stream facts).
//
// When a safety classifier stops a reply, Claude Code 2.1.316 itself asks once more inside the same turn: message_delta `refusal`, a notice
// (system/informational), a synthetic user line that carries `refused_message_id`, then a second message_start. Until 2026-12-23 the reader
// kept one "refused" flag for the whole turn, so a turn whose second message was a whole good answer still ended as a refusal, and the second
// answer was glued to the word the first one broke off at ("别人家的再懂真的吗").
// Now each message stands for itself. What the app makes of the two:
//   * her words were already on screen (her opening marker, and words behind it): they stay. She trails off ("……") and goes on in a new
//     line, in the same bubble, voice and archive row (APP_CONTINUES_MARKER, as after a closer look);
//   * nothing of hers was out yet (a scrap in front of the marker, or nothing): the reply starts over (APP_AGAIN_MARKER: what stands in
//     front does not count, and the second answer is judged like any reply);
//   * a mark of hers or the app's that is only half written ("<sh-st", "⟦no") waits for its end, so a stop never leaves half of one out;
//   * the first message had reached its private tail: her words were all said. The second answer is not shown behind them;
//   * the last message was refused too: the turn is a refusal, as before; words already out end in "……", never in the middle of a word.
// Nothing is asked again from here: Claude Code already did.
import type { StreamEvent } from '../../shared/brain/stream-event';
import { APP_AGAIN_MARKER, APP_CONTINUES_MARKER, APP_OPENING_MARKER, FIXED_OPENING_MARKER, opensStream, sinceAgain, streamsAfter } from '../../shared/brain/opening-marker';
import { streamKindName } from '../../shared/brain/stream-kind';

const PRIVATE_TAIL = /<sh-(?:state|memorial|setting|file)-/u;
/** Her hidden marks (a beat, a closer look) say nothing about how the sentence ends. */
const HIDDEN_MARK = /⟦[^⟧]*⟧|⟪[^⟫]*⟫/gu;
const ENDED = /(?:[。！？!?….~～♪♡♥]|[。！？!?….~～][”’」』》）)"'*`\]】]+)\s*$/u;
export const TRAILS_OFF = '……';
/** The end of a chunk that may be the first half of a mark nobody is to see (a private marker, a beat, a note of her own), with the line break in front of it (her tail's own line). */
const HALF_MARK = /(?:\r?\n)?(?:<\/?(?:s(?:h(?:-[a-z0-9-]*)?)?)?|⟦[^⟦⟧\n]{0,40}|⟪[^⟪⟫\n]{0,80})$/u;
/** Half a mark of the private tail's kind (not the opening marker's). */
const HALF_TAIL = /^(?:\r?\n)?<\/?sh-(?!o)/u;

/** One turn in which the model stopped a reply itself, as the journal sees it: closed words only, never one of the reply's. */
export interface RefusedTurn {
  /** answered: Claude Code asked again and she answered; refused: it stayed refused. */
  outcome: 'answered' | 'refused';
  /** Words of hers were out before the first stop. */
  shown: boolean;
  /** The classifier's own category, when the stream named one (identifier-shaped, or "odd"). */
  category?: string;
}

let observer: ((turn: RefusedTurn) => void) | null = null;
/** The app's journal hook (electron/wiring/brain-wiring.ts); null removes it. */
export function observeRefusedTurns(next: ((turn: RefusedTurn) => void) | null): void { observer = next; }

/** Events that only tell about a stop this module reads (claude-stream-kinds.ts does not journal them as unknown). */
export function tellsOfRefusal(event: unknown): boolean {
  if (!event || typeof event !== 'object') return false;
  const { type, subtype, refused_message_id: id } = event as Record<string, unknown>;
  return (type === 'user' && typeof id === 'string') || (type === 'system' && (subtype === 'model_refusal_no_fallback' || subtype === 'model_refusal_fallback'));
}

/** The messages of one turn, one after the other. The reader (claude.ts) tells it what came; it says what goes out. */
export class RefusedLegs {
  /** The message now arriving (or the last one) was refused. */
  refused = false;
  /** Messages of this turn that were stopped and asked for again. */
  private again = 0;
  private id: string | null = null;
  /** The text of the message now arriving, as it went out. */
  private text = '';
  /** The app opened this message's text itself, so words count without her marker. */
  private opened = false;
  /** A second answer began and none of its text went out yet. */
  private due = false;
  /** The end of what came, kept back while it may be half a mark. */
  private half = '';
  /** The first message was complete up to its private tail: nothing more is shown. */
  private over = false;
  private shown = false;
  private category: string | undefined;
  private told = false;

  /**
   * A message of hers begins (never one of Claude Code's own notices). `start`: its message_start; else a complete one, which only counts
   * with an id of its own. True: it answers again after a stop.
   */
  begin(id: unknown, start: boolean): boolean {
    const next = typeof id === 'string' ? id : null, second = this.refused && (next === null ? start : next !== this.id);
    if (next !== null) this.id = next;
    if (!second) return false;
    this.noteShown();
    this.refused = false;
    this.again++;
    this.due = true;
    // Her tail had begun behind words of hers: she had said it all. (A tail only named in a plan says nothing.)
    if ((PRIVATE_TAIL.test(this.text) || HALF_TAIL.test(this.half)) && this.wordsOut()) this.over = true;
    this.half = '';
    return true;
  }

  refuse(category?: unknown): void {
    this.refused = true;
    if (typeof category === 'string' && category) this.category = streamKindName(category);
  }

  /** What goes out for `text` of the message now arriving. */
  words(text: string): string {
    if (this.over || !text) return '';
    let front = '';
    if (this.due) {
      const dots = this.wordsOut() ? this.trailing() : ''; // dots behind a line break end their own line
      front = this.wordsOut() ? `${dots}${!dots && this.text.endsWith('\n') ? '' : '\n'}${APP_CONTINUES_MARKER}` : APP_AGAIN_MARKER;
      // Behind words of hers the app opens what follows; started over, it has to open itself like any reply.
      this.due = false; this.opened = front !== APP_AGAIN_MARKER; this.text = '';
    }
    const all = this.half + text, at = all.search(HALF_MARK), out = at < 0 ? all : all.slice(0, at);
    this.half = all.slice(out.length);
    this.text += out;
    return front + out;
  }

  /** The turn ended. What still goes out (""), and the one report. */
  end(): string {
    this.noteShown();
    if (!this.told && (this.refused || this.again)) {
      this.told = true;
      const turn: RefusedTurn = { outcome: this.refused ? 'refused' : 'answered', shown: this.shown, ...(this.category ? { category: this.category } : {}) };
      try { observer?.(turn); } catch { /* A journal row never affects the stream. */ }
    }
    const half = this.half;
    this.half = '';
    if (!this.refused) return half; // she finished: a "<" or an unclosed bracket at the end is hers
    if (this.over || !this.wordsOut() || PRIVATE_TAIL.test(this.text)) return '';
    return this.trailing();
  }

  private noteShown(): void { if (!this.again && this.wordsOut()) this.shown = true; }
  private trailing(): string { return ENDED.test(this.text.replace(HIDDEN_MARK, '')) ? '' : TRAILS_OFF; }
  /** Words of hers went out: behind her marker where the reply streams from it (reply-opening.ts opensAtOnce), or behind the app's. */
  private wordsOut(): boolean {
    const text = this.text;
    for (let at = text.indexOf(FIXED_OPENING_MARKER); at >= 0; at = text.indexOf(FIXED_OPENING_MARKER, at + 1))
      if (streamsAfter(text.slice(0, at))) return this.said(text.slice(at + FIXED_OPENING_MARKER.length));
    return this.opened && this.said(text);
  }
  private said(text: string): boolean { const tail = text.search(PRIVATE_TAIL); return !opensStream((tail < 0 ? text : text.slice(0, tail)).replace(HIDDEN_MARK, '')); }
}

type Emit = (type: StreamEvent['type'], text: string) => void;
/** The last answer in one turn's text: what a caller that wants one whole answer (a note, a JSON line) keeps of it. */
export function lastAnswer(text: string): string {
  const from = sinceAgain(text), at = Math.max(from.lastIndexOf(APP_OPENING_MARKER), from.lastIndexOf(APP_CONTINUES_MARKER));
  return at < 0 ? from : from.slice(at + APP_OPENING_MARKER.length);
}
/** For such a caller: its text in one piece once the call is over, the last answer only (nobody shows these word by word). */
export async function wholeAnswer<T>(run: (emit: Emit) => Promise<T>, emit: Emit): Promise<T> {
  let text = '';
  const result = await run((type, value) => { if (type === 'delta') text += value; else emit(type, value); });
  text = lastAnswer(text);
  if (text) emit('delta', text);
  return result;
}

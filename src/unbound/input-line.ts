/**
 * What stands in her full-screen box when it opens (src/unbound/input.ts; 2026-12-23, docs/claude/2026-12-23-two-lines-one-lost.md).
 *
 * A half line stays until it is sent or deleted: Esc only closes the box (2026-12-30, docs/claude/2026-12-30-kept-words.md). One for each she it
 * was written to (by character id), never in another's box. A line that did not go out stays in the box until the user sends it again or
 * closes it with Esc, and goes in front of what is being typed there. It is in memory only: not written, logged or told to her. The host hears what is held so that
 * it can go to the small window when she leaves the full screen (electron/unbound/draft-home.ts).
 */
import { cutPasted, joinMarked, trimMarked, type MarkedText, type PastedMarks } from '../../shared/foundation/pasted-marks';

import type { HalfLine } from '../../shared/unbound/typing';

export interface ReturnedLine { text: string; hint: string; /** I-316: what of it was pasted. */ pasted?: PastedMarks; keep?: true; moved?: true }

export class BoxLine {
  /** What of the text the last `opened` gave was pasted. */
  pasted: PastedMarks | undefined;
  private returned = false;
  /** The line that came back, as it stands at the front of the field: what Esc lets go. */
  private given = '';
  /** How many times the box opened: an answer to a line sent before the last one no longer touches the field. */
  opens = 0;

  /** Whom the box is for now, and whom the line that came back was written to (names, as the host gives them with several on stage). */
  private to: string | undefined;
  private meant: string | undefined;

  /** Whose half line the field holds (character id), the others' half lines, the line handed on and not answered yet, the first one's id. */
  private key: string | undefined;
  private readonly drafts = new Map<string, MarkedText>();
  private flight = '';
  private main: string | undefined;

  /** The box opened (`to`: whom it is for, `who`: her id), `current` still in its field (`marks`: what of it was pasted): what the field holds now. */
  opened(current: string, refill?: ReturnedLine, to?: string, who?: string, marks?: PastedMarks): string {
    const now = this.fieldAt({ text: current, pasted: marks }, refill, to, who);
    this.pasted = now.pasted;
    return now.text;
  }
  private fieldAt(current: MarkedText, refill?: ReturnedLine, to?: string, who?: string): MarkedText {
    this.opens++;
    const key = who ?? to ?? '';
    if (refill?.moved) { // what stands in the field stays; it was written to the one the box was for
      if (!this.returned) this.meant = this.to;
      this.to = to; this.key = key; this.returned = true;
      const stands = current.text ? current : refill;
      this.given = stands.text;
      return stands;
    }
    let field = current;
    if (!this.returned) { // the field is a half line: put it by, and take out the one of her the box is for now
      const typed = this.remaining(current);
      this.settled();
      if (typed.text && this.key !== undefined) this.drafts.set(this.key, joinMarked([this.drafts.get(this.key) ?? { text: '' }, typed], ''));
      field = this.drafts.get(key) ?? (this.key === undefined ? current : { text: '' });
      this.drafts.delete(key);
    }
    this.key = key; this.to = to;
    if (!refill) return field;
    const kept = trimMarked(field.text, field.pasted);
    if (!(this.returned && kept.text)) this.meant = to; // an earlier one still in the field keeps its own
    this.given = this.returned && this.given && kept.text.startsWith(this.given) ? refill.text + ' ' + this.given : refill.text;
    this.returned = true;
    return kept.text ? joinMarked([refill, kept], ' ') : refill;
  }
  /**
   * Who there is (character ids). Another character in the first place: no half line is kept; a deleted one's goes with her. true: the field
   * held such a one, empty it. A line that came back stays as it did.
   */
  cast(main: string, ids: readonly string[]): boolean {
    const changed = this.main !== undefined && this.main !== main;
    this.main = main;
    const gone = (key: string) => changed || (key !== '' && !ids.includes(key));
    for (const key of [...this.drafts.keys()]) if (gone(key)) this.drafts.delete(key);
    if (this.returned || this.key === undefined || !gone(this.key)) return false;
    this.key = undefined; this.settled();
    return true;
  }
  /** Every half line the box holds, each with whom it was for (this box's own first). */
  halfLines(current: MarkedText): HalfLine[] {
    const meant = this.meantFor(this.to); // a line that came back says by name whom it was written to
    return [{ whom: meant ? { meant } : { who: this.key }, line: this.remaining(current) }, ...[...this.drafts].map(([who, line]) => ({ whom: { who }, line }))]
      .flatMap(({ whom, line }) => line.text.trim() ? [{ ...line, ...('meant' in whom ? whom : whom.who ? { who: whom.who } : {}) }] : []);
  }
  /** A line that came back is in the field (its hint stays with it). */
  get holds(): boolean { return this.returned; }
  /** The line in the field came back and was written to someone else than the box is for now: that one's name. */
  meantFor(to: string | undefined): string | undefined { return this.returned && this.meant !== to ? this.meant : undefined; }
  /** Enter: the host has the line now (`text`); `settled`: it answered. */
  handed(text: string): number { this.returned = false; this.flight = text; return this.opens; }
  /** Once erased or replaced, even the same prefix belongs to the new draft. */
  edited(current: string): void { if (!current.startsWith(this.flight)) this.settled(); }
  remaining(current: MarkedText): MarkedText {
    const from = current.text.startsWith(this.flight) ? this.flight.length : 0;
    if (!from) return current;
    return { text: current.text.slice(from), pasted: cutPasted(current.pasted, from, current.text.length) };
  }
  settled(): void { this.flight = ''; }
  /** The host said it did not go out, and the field still shows it. */
  dropped(): void { this.returned = true; this.meant = this.to; this.given = this.flight; }
  /**
   * Esc closes the box, and what the user was typing stays for the next open. A line that came back is let go with it, as before; typed after
   * it, those words stay. One rewritten in place stays too, unless it was written to someone else than the box is for.
   */
  escape(current: MarkedText): MarkedText {
    let stays = this.remaining(current);
    if (this.returned) {
      if (this.given && stays.text.startsWith(this.given))
        stays = trimMarked(stays.text.slice(this.given.length), cutPasted(stays.pasted, this.given.length, stays.text.length));
      else if (this.meant !== this.to) stays = { text: '' }; // edited, but written to someone else: it does not stay for this one
    }
    this.letGo();
    return stays;
  }
  /** The user let the line that came back go (they deleted it, or Esc). */
  letGo(): void { this.returned = false; this.settled(); }
}
/**
 * What the hint line says after an open. `shown`: what it says now; `before`: the whom-it-was-for line of the last open. That one goes once
 * the box is for the same one again; a returned line's own hint stays with it.
 */
export function openedHint(shown: string, before: string, forWhom: string, refillHint: string, holds: boolean): string {
  return forWhom || refillHint || (holds && !(before && shown === before) ? shown : '');
}

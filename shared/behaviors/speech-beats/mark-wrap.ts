/**
 * Markdown emphasis round a mark of hers (**⟪quiet|on⟫**): the mark leaves her words, so the stars round it go too; left alone they were a reply of
 * "****". A run of * _ or ` is held until the next character says what it is round; round anything else it goes out as written. Pure.
 */
const EMPHASIS = new Set(['*', '_', '`']);

export class MarkWrap {
  /** Before what may be a mark. */
  private before = '';
  /** Round a mark that was one: the closing run still to come, and how much of it is in. */
  private after = '';
  private seen = 0;

  /** One character outside any bracket. `opens`: it may open a mark. `out`: what goes out now; `taken`: the character is dealt with. */
  char(char: string, opens: boolean): { readonly out: string; readonly taken: boolean } {
    let out = '';
    if (this.after) {
      if (char === this.after[0]) { if (++this.seen >= this.after.length) this.clear(); return { out, taken: true }; }
      if (opens && !this.seen) { this.before = this.after; this.after = ''; return { out, taken: false }; } // two marks in one pair of stars
      out = this.after + this.after.slice(0, this.seen); this.clear();
    }
    if (EMPHASIS.has(char)) {
      if (this.before && this.before[0] !== char) { out += this.before; this.before = ''; }
      this.before += char;
      return { out, taken: true };
    }
    if (!opens) { out += this.before; this.before = ''; }
    return { out, taken: false };
  }
  /** What was held is no mark: the run before it goes out as written. */
  plain(): string { const out = this.before; this.before = ''; return out; }
  /** It was one, and it left her words. */
  gone(): void { this.after = this.before; this.before = ''; this.seen = 0; }
  /** Her reply ends: a run nothing closed. Round a mark it goes with it. */
  end(): string { const out = this.before; this.clear(); this.before = ''; return out; }
  private clear(): void { this.after = ''; this.seen = 0; }
}

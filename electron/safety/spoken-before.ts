import { Elapsed } from '../../shared/safety/elapsed';

/**
 * The last words said in a call, for one thing: reading a sentence that was said in two turns ("我真的不想" … "活了") as one (shared/safety/spoken.ts;
 * docs/claude/2026-12-26-help-card-voice.md). THE USER'S WORDS, so: in memory only, the end of two lines at most, each let go
 * `SPOKEN_NEAR_MS` after it was said whether or not anybody asks, never written, logged, sent or put into anything she is told.
 *
 * Why 20 s: "我想……", she asks "想什么？", "死". Thinking and saying a short answer takes her 5 to 12 s, the user a few more. Longer than that it is
 * another subject, and two lines that have nothing to do with each other must not be read as one. Why two: "我真的" "不想" "活了"; a longer chain
 * than that inside 20 s is not how anybody talks.
 */
export const SPOKEN_NEAR_MS = 20_000, SPOKEN_TURNS = 2;
const KEPT_CHARS = 200;

export interface SpokenBeforePorts { clock(): number; later?(run: () => void, ms: number): void }

export class SpokenBefore {
  private lines: { id: string; text: string; at: number; visitor: boolean; hers: boolean }[] = [];
  private readonly time = new Elapsed();
  constructor(private readonly ports: SpokenBeforePorts) {}

  /** What was said just before utterance `id`, oldest first. Somebody else's words (I-135) are not continued by the user, nor theirs by somebody else. */
  before(id: string, visitor = false): string[] { return this.earlier(id, visitor).map(line => line.text); }
  /** The same without what may have been her own voice; null when there is no such line. */
  beforeSure(id: string, visitor = false): string[] | null {
    const lines = this.earlier(id, visitor);
    return lines.some(line => line.hers) ? lines.filter(line => !line.hers).map(line => line.text) : null;
  }
  private earlier(id: string, visitor: boolean) {
    this.letGo();
    return this.lines.some(line => line.visitor !== visitor) ? [] : this.lines.filter(line => line.id !== id);
  }
  /** Utterance `id` so far (it may grow: each pause says all of it again). `hers`: it may have been her own voice: it takes no other line's place. */
  keep(id: string, text: string, visitor = false, hers = false): void {
    if (this.lines.some(line => line.visitor !== visitor)) this.lines = [];
    this.lines = [...this.lines.filter(line => line.id !== id), { id, text: text.slice(-KEPT_CHARS), at: this.now(), visitor, hers }];
    for (const kind of [false, true]) while (this.lines.filter(line => line.hers === kind).length > SPOKEN_TURNS) this.lines.splice(this.lines.findIndex(line => line.hers === kind), 1);
    (this.ports.later ?? ((run, ms) => { setTimeout(run, ms).unref?.(); }))(() => this.letGo(), SPOKEN_NEAR_MS + 1);
  }
  forget(): void { this.lines = []; }
  /** Only these: what they said was danger after all, or has been read as danger and answered (「我现在安全」). A sentence begun and not finished stays. */
  drop(read: (id: string) => boolean): void { this.lines = this.lines.filter(line => !read(line.id)); }
  get size(): number { return this.lines.length; }
  private now(): number { return this.time.at(this.ports.clock()); }
  private letGo(): void { const now = this.now(); this.lines = this.lines.filter(line => now - line.at <= SPOKEN_NEAR_MS); }
}

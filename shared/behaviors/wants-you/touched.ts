/**
 * 三人同框里，你碰了另一位 (I-312): one plain fact for whoever stands beside her: who, what, how long ago. What she makes of it is hers. Until now nobody
 * told her; what the user says to someone on stage she already hears. One hand on someone, however long, is one fact (a burst of strokes is
 * not told stroke by stroke), told once to each. Pure; memory only.
 */
export type TouchedHow = 'pat' | 'pinch' | 'hair' | 'hug' | 'kiss';
export interface Touched { readonly who: string; readonly how: TouchedHow; readonly at: number }

export const TOUCHED_KNOBS = Object.freeze({
  /** Strokes with less than this between them are the same hand. */
  sameMs: 30_000,
  /** Older than this it is not told any more. */
  keptMs: 5 * 60_000,
});
const WORDS: Readonly<Record<TouchedHow, (name: string) => string>> = {
  pat: name => `用户摸了${name}的头`, pinch: name => `用户捏了${name}的脸`, hair: name => `用户捏了${name}的头发`, hug: name => `用户和${name}抱了一下`, kiss: name => `${name}亲了用户一下`,
};
const ago = (ms: number) => ms < 60_000 ? '刚才' : `大约 ${Math.floor(ms / 60_000)} 分钟前`;

/** Her facts with it; with a guest at the computer (no word of the user's is told then, stage-chat/chime-in.ts) without. `line` is asked only when it is told. */
export function withTouchedFact<F extends { sinceUserMs: number | null }>(facts: F, line: () => string): F & { touched?: string } {
  const touched = facts.sinceUserMs === null ? '' : line();
  return touched ? { ...facts, touched } : facts;
}

export class TouchedLog {
  private last: Touched | null = null;
  private readonly told = new Map<string, number>();
  private begun = 0;
  note(who: string, how: TouchedHow, at: number): void {
    const same = this.last?.who === who && this.last.how === how && at - this.last.at < TOUCHED_KNOBS.sameMs;
    if (!same) this.begun++;
    this.last = { who, how, at };
  }
  /** The line for `id` ('' : nothing new, her own, or long ago). `beside`: who is on stage with her. `take`: it counts as told. */
  line(id: string, beside: readonly string[], name: (id: string) => string, now: number, take = true): string {
    const t = this.last;
    if (!t || t.who === id || !beside.includes(id) || !beside.includes(t.who) || now - t.at > TOUCHED_KNOBS.keptMs || now < t.at || this.told.get(id) === this.begun) return '';
    const who = name(t.who).trim();
    if (!who) return '';
    if (take) this.told.set(id, this.begun);
    return `${ago(now - t.at)}，${WORDS[t.how](who)}。`;
  }
  /** Full screen ended: nothing of it is told the next time. */
  clear(): void { this.last = null; this.told.clear(); this.begun = 0; }
}

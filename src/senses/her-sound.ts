/** Her sound rings on in the room for this long after it ended. */
export const HER_TAIL_MS = 200;

/**
 * When her sound was on: the one record of it (docs/claude/2026-12-24-review-c632-mic.md). Whoever plays a sound of hers says when it begins and ends; whoever
 * hears the room asks here, and never writes. Every end leaves the moment after it. `Kind`: the sounds that can be on at the same time.
 */
export class HerSound<Kind extends string> {
  private readonly on = new Map<Kind, boolean>();
  private readonly over = new Map<Kind, number>();
  begin(kind: Kind): void { this.on.set(kind, true); }
  /** `at`: when it was last known to be on. Not on: nothing changes (its end was said before). */
  end(kind: Kind, at = performance.now()): void { if (this.isOn(kind)) { this.on.set(kind, false); this.over.set(kind, at + HER_TAIL_MS); } }
  isOn(kind: Kind): boolean { return this.on.get(kind) === true; }
  /** Until when this sound was on, the moment after included (performance.now() time); Infinity while it is on, -Infinity when it never was. */
  untilOf(kind: Kind): number { return this.isOn(kind) ? Infinity : this.over.get(kind) ?? -Infinity; }
  /** The same of all her sounds. */
  get until(): number { return Math.max(-Infinity, ...[...this.on.keys()].map(kind => this.untilOf(kind))); }
}

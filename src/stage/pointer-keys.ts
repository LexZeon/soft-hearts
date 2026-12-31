/**
 * R29f: the cursor as keyframes. The host reads the screen cursor about every 100 ms (src/main.ts pointerTimer),
 * so the gaze target used to be a 10 Hz staircase: at each reading the eyes (first-order follow) jumped to full
 * speed and slowed down again, ten times a second, while the cursor itself moved steadily. Each reading is a key
 * here; the target the gaze follows goes in a straight line from where it is shown now to the newest key, over
 * the time the previous reading took (stage clock, bounded). A steadily moving cursor gives a steady speed, at
 * the cost of one reading of lag (~0.1 s; the head already lags 0.2 s).
 *
 * The first reading is taken at once (nothing was following yet). Pure, allocation-free.
 */
export const POINTER_KEY_SPAN_S = Object.freeze({ min: 0.05, max: 0.25, first: 0.1 });

export class PointerKeys {
  // T-711 (Codex C-520): the window's cursor is polled over IPC. A reply that was asked before a hide (or after which a newer one came) must not
  // become the target, and after a hide the old cursor is not remembered: until a fresh reply is accepted the target is neutral (her eyes' own
  // origin, so nothing snaps). Other users of PointerKeys (hand, gaze sensing) never call request() and are not affected.
  private serial = 0;
  private accepted = 0;
  private stale = false;
  private fromOrigin = false;

  /** Read after frame(). A gesture must not mistake the eye-origin fallback for a cursor sample.
   * During the blend out of that fallback only the actual destination is evidence. */
  get observedX(): number | null { return this.stale ? null : this.fromOrigin ? this.to.x : this.shown.x; }

  /** Call before the IPC request; call the returned function with the reply: true = take it, false = it is obsolete (drop it). */
  request(): () => boolean {
    const id = ++this.serial;
    return () => {
      if (id <= this.accepted) return false;
      this.accepted = id; this.stale = false;
      return true;
    };
  }

  /** The target shown this frame. */
  readonly shown = { x: 0, y: 0 };
  private readonly from = { x: 0, y: 0 };
  private readonly to = { x: 0, y: 0 };
  private started = false;
  private elapsed = 0;
  private span: number = POINTER_KEY_SPAN_S.first;
  /** Stage time since the previous reading. */
  private sinceKey = 0;

  /** One display frame: `x`, `y` is the latest reading (the same values until the next one arrives). */
  frame(delta: number, x: number, y: number, origin?: { x: number; y: number } | null): Readonly<{ x: number; y: number }> {
    const dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0;
    if (this.stale) { x = origin?.x ?? 0; y = origin?.y ?? 0; } // no fresh reading since a hide: a zero cursor contribution is relative to her eyes, not the window centre
    if (!Number.isFinite(x) || !Number.isFinite(y)) return this.shown;
    if (!this.started) {
      this.started = true; this.fromOrigin = this.stale;
      this.shown.x = this.from.x = this.to.x = x; this.shown.y = this.from.y = this.to.y = y;
      return this.shown;
    }
    this.sinceKey += dt;
    if (x !== this.to.x || y !== this.to.y) {
      this.span = Math.min(POINTER_KEY_SPAN_S.max, Math.max(POINTER_KEY_SPAN_S.min, this.sinceKey - dt || POINTER_KEY_SPAN_S.first));
      this.sinceKey = dt;
      this.from.x = this.shown.x; this.from.y = this.shown.y;
      this.to.x = x; this.to.y = y;
      this.elapsed = 0;
    }
    this.elapsed += dt;
    const k = Math.min(1, this.elapsed / this.span);
    this.fromOrigin = this.stale || (this.fromOrigin && k < 1);
    this.shown.x = this.from.x + (this.to.x - this.from.x) * k;
    this.shown.y = this.from.y + (this.to.y - this.from.y) * k;
    return this.shown;
  }

  reset(): void { this.started = false; this.elapsed = 0; this.sinceKey = 0; this.span = POINTER_KEY_SPAN_S.first; }

  /** T-711: a hide or follow-off of the polled window cursor: every reply still on its way is obsolete, and the last cursor is forgotten until a new one is accepted. */
  forget(): void { this.accepted = this.serial; this.stale = true; this.reset(); }
}

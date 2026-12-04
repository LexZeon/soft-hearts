/**
 * Where her head is, for the host, while no reply bubble is on screen (docs/claude/2026-11-30-emoji-both-places.md): the standalone emoji
 * goes beside her head in the small window. While a bubble shows, the bubble's own updates carry it. Only when it really moved, and
 * at most twice a second; the same checked point the bubble sends, nothing else (no text, no state), so it never shows or hides anything.
 */
/** Where her lips are in her window and how big her head is, as the bubble's checked point says it (shared/brain/reply-anchor.ts). */
export interface HeadPoint { x: number; y: number; visible: boolean; radius?: number }
export const HEAD_TELL_MS = 500;

export class HeadTeller {
  private said: (HeadPoint & { at: number }) | null = null;
  constructor(private readonly send: (anchor: HeadPoint) => void, private readonly now: () => number = Date.now) {}
  /** The checked face point (ten times a second); `bubbleShown`: the bubble's updates carry it now. */
  tell(point: HeadPoint, bubbleShown: boolean): void {
    if (bubbleShown) { this.said = null; return; }
    const at = this.now(), last = this.said, { x, y, visible, radius } = point;
    const next: HeadPoint = { x, y, visible, ...(radius === undefined ? {} : { radius }) };
    if (last) {
      if (at >= last.at && at - last.at < HEAD_TELL_MS) return;
      const step = Math.max(4, (next.radius ?? 0) * 0.06);
      if (last.visible === next.visible && Math.abs(last.x - next.x) < step && Math.abs(last.y - next.y) < step && Math.abs((last.radius ?? 0) - (next.radius ?? 0)) < step) return;
    }
    this.said = { ...next, at };
    this.send(next);
  }
}

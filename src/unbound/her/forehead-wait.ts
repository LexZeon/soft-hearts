/**
 * I-278 on the page: where her forehead is on the window, and the word to the host once your pointer has waited there
 * (shared/unbound/close-moments/forehead/wait.ts). She decides on the host; nothing is shown and no click is taken here.
 */
import { ForeheadWait, foreheadOn, type ForeheadPlace, type ForeheadWaitReport } from '../../../shared/unbound/close-moments';
import type { HeadSpot } from '../../../shared/unbound/typing';

/** Her forehead (window px) from where her head is: a little above its middle, under the top of her hair (where a pat goes). */
export const foreheadPlace = (head: HeadSpot | null): ForeheadPlace | null => head ? { x: head.x, y: head.y - 0.18 * head.r, r: 0.4 * head.r } : null;

/**
 * Your touch has her now: a pinch or a snack. `contact` alone says only that your hand is on her hair, also while it rests there, and that is the
 * hand that waits (her fringe comes down over her forehead: taken for a pat, she never came to a hand on the upper half of it). A pat moves, and
 * the wait counts only a hand that is still.
 */
export const touchHasHer = (touch: { feeding?: boolean; pinch?: { pinching?: boolean } | null } | null): boolean => touch?.feeding === true || touch?.pinch?.pinching === true;

export class ForeheadWaitPage {
  private readonly wait = new ForeheadWait();
  constructor(private readonly send: ((report: ForeheadWaitReport) => Promise<unknown>) | null, private readonly on: () => boolean = foreheadOn) {}

  /** You pressed a button (any, anywhere on the page) at (x, y). */
  pressed(x: number, y: number): void { this.wait.pressed(x, y); }

  /** One frame (`now` in ms). `free`: she is there, awake to you, standing and not in the middle of something. */
  frame(now: number, pointer: { x: number; y: number; buttons: number; inside: boolean }, head: () => HeadSpot | null, free: boolean, size: { width: number; height: number }): void {
    if (!this.send || !this.on()) return;
    if (!this.wait.frame(now / 1000, pointer, foreheadPlace(head()), free)) return;
    const side = (v: number) => Math.min(1, Math.max(-1, v));
    void this.send({ foreheadWait: { u: side(2 * pointer.x / size.width - 1), v: side(1 - 2 * pointer.y / size.height) } }).then(answer => { if (answer === 'later') this.wait.again(); }, () => {});
  }
}

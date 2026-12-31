/**
 * The window's cursor on its way into her liveliness frame, out of window-stage.ts so it can be imported and tested (Codex T-1019 found this hand-off
 * had no test that could fail: tests/window-stage-pointer.test.ts). The host's cursor poll goes through PointerKeys (src/stage/pointer-keys.ts):
 * `begin()` before each poll, `forget()` on a hide; `frame()` gives what `lively.frame` is handed for the pointer:
 *  - `pointer`: the target her eyes follow (the cursor blended in; after a hide her eyes' own origin until a new reply is taken);
 *  - `observedX`: what the cursor really read, or null until the first new sample after a hide (never undefined: the liveliness layer borrows
 *    `pointer.x` only for undefined, window-liveliness.ts, and the eye origin must not be taken for a cursor that came back).
 */
import { PointerKeys } from '../../stage';

export class WindowPointer {
  private readonly keys = new PointerKeys();
  /** T-711: ask before each cursor poll; the returned check says whether the reply may still be used (false after a hide or a newer reply). */
  begin(): () => boolean { return this.keys.request(); }
  forget(): void { this.keys.forget(); }
  /** `x`, `y`: the latest cursor reading; `eyes`: her eyes' origin on the window (the neutral target while no reading is trusted). */
  frame(delta: number, x: number, y: number, eyes: { x: number; y: number } | null): { pointer: Readonly<{ x: number; y: number }>; observedX: number | null } {
    const pointer = this.keys.frame(delta, x, y, eyes);
    return { pointer, observedX: this.keys.observedX };
  }
}

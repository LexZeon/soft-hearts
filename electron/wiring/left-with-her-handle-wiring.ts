// The one handle to 寄放她这 (left-with-her-wiring.ts makes the host). A leaf, so the turn's facts and the recycle bin can ask it without loading what the
// host reads (the same shape as half-gesture-handle-wiring.ts). Safe before the host exists and while the switch is off: '' and nothing.
import type { LeftTurn, LeftWithHerHost } from '../initiative/left-with-her/host';

let host: LeftWithHerHost | null = null;
let refresh: (() => Promise<void> | undefined) | undefined;
export function setLeftWithHer(next: LeftWithHerHost | null, changed?: typeof refresh): void { host = next; refresh = changed; }

export const leftWithHer = {
  recipientChanged: () => refresh?.(),
  /** What she reads in the turn she is about to answer, and `done` for when that reply finished. `visitor`: someone other than the user is talking. */
  async turn(owner: string | null, visitor: boolean): Promise<LeftTurn> {
    try { return await host?.turn(owner, visitor) ?? { line: '', done: () => undefined }; } catch { return { line: '', done: () => undefined }; }
  },
  /** For the recycle bin: deleting her with her memories, finding her or one letter again (null while it is not running: the file is changed directly). */
  held() { return host?.store.recyclable ?? null; },
};

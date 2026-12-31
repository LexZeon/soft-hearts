// Where the shared screen's pictures come from now (I-221: another source throws away what she was shown from the last one). The window or
// screen the user chose (electron/senses/screen-source.ts), else the display her window is on. electron/wiring/senses-look-wiring.ts reads it
// into the vision context's identity on every refresh, so a source that moved by any way (a menu, the window that was closed, a screen that
// was unplugged, her own window on another display) ends that context the same way a sense going off does.
//
// `moved`: what else was read off the old source's pictures and lives outside that context (the word of a rough look, "is this a good time",
// the timeline of 「和她一起看」). Told once per move, and once as sharing goes off: the timeline and the verdict only look once a second, so
// off and on again within that second would otherwise keep what the old opening showed (and the source picked in between).
// Memory only; no clock, no Electron.
export interface ScreenFromPorts {
  sharing(): boolean;
  /** The source the user chose, or null: the display her window is on. */
  choice(): string | null;
  moved(): void;
}

/** `display`: the display her window is on (null: not known now; then nothing is said to have moved). */
export function createScreenFrom(ports: ScreenFromPorts): (display: number | null) => string | number | null {
  let last: string | number | null = null;
  return display => {
    const from = ports.choice() ?? display;
    const tell = () => { try { ports.moved(); } catch { /* the context itself is still cleared by the caller */ } };
    if (!ports.sharing()) { if (last !== null) { last = null; tell(); } return from; }
    if (from === null || from === last) return from;
    const moved = last !== null;
    last = from;
    if (moved) tell();
    return from;
  };
}

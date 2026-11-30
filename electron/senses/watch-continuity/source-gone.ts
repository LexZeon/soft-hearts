// I-252 (decisions 2-20): the screen sharing's chosen window can no longer be found (closed, or not listed by the system). The share is
// turned off, as if the user had switched it off (nothing is read of a window that is not there, and the switch must not stay on
// saying it is). It only ever turns the sense OFF: no dialog, nothing is opened. Her one turn is told first, while the share still
// counts as watching, so the facts say the share was closed by the app. A chosen screen that went away is not this: the read falls back
// to the default screen and the share stays as it was.
// Pure: the ports are the continuity (electron/senses/watch-continuity/continuity.ts) and the media switch's two ends.

export interface SourceGonePorts {
  /** The chosen source that went away was a window (not a screen). */
  window: boolean;
  continuity: { sourceGone(shareClosed?: boolean): void } | null;
  share: { on(): boolean; close(): void };
}

/** True when the screen share was turned off here (the picker's note and the toast beside her say so). */
export function handleSourceGone(ports: SourceGonePorts): boolean {
  let closing = false;
  try { closing = ports.window && ports.share.on(); } catch { closing = false; }
  try { ports.continuity?.sourceGone(closing); } catch { /* the facts never change what happens to the share */ }
  if (!closing) return false;
  try { ports.share.close(); } catch { return false; }
  return true;
}

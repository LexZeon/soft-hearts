import { PET_TOPMOST_LEVEL as LEVEL, type TopmostWindow } from './pet-topmost'; // no-pet-ok: the existing file and name

/**
 * The user asked for her: in front of the ordinary windows, without taking the focus. With "保持置顶" off, measured on Windows (2026-12-22,
 * docs/claude/2026-12-22-tray-when-covered.md):
 *  - moveTop alone leaves her just under the window the user is in, also from the shortcut: Windows lets no program in the background
 *    raise a window above that one. Into the top-most band and out again puts her above it; the focus stays where it was.
 *  - No change of the order is news to Chromium: a page that took itself for covered (`asleep`) goes on standing still, and stays silent when
 *    it is covered again. Windows announces that a window was disabled and enabled, and Chromium looks again. Not by a move: at a fractional
 *    screen scale setting back the bounds just read makes her larger every time.
 */
export function bringForward(win: TopmostWindow & { setEnabled(enabled: boolean): void }, state: { onTop: boolean; asleep: boolean }, platform: string = process.platform): void {
  if (state.onTop || platform !== 'win32') { win.moveTop(); return; }
  if (state.asleep) { win.setEnabled(false); win.setEnabled(true); }
  win.setAlwaysOnTop(true, LEVEL);
  win.setAlwaysOnTop(false, LEVEL);
}

/**
 * Windows' own word that it rescaled a window for a DPI change (DeepSeek c595): WM_DPICHANGED. Windows sends it to a window whose DPI changes
 * (moved onto a display with another scale, the display's scale changed, its display removed), and the window is resized right after, in the
 * same message. Measured with Electron 45 on two displays at 250% and 300% (docs/claude/2026-12-14-deepseek-c595-drag.md): the hook runs inside
 * the setBounds that crosses, before the rescale, and nothing else can run in between. The companion window's WM_DPICHANGED is hooked only
 * here: Electron keeps one hook per message and window. Windows only; elsewhere nothing rescales a window for its display's scale.
 */
export const WM_DPICHANGED = 0x02e0;
const BASE_DPI = 96;

/** The new DPI is the low word of wParam (the high word is the same for Windows' square pixels), as a scale factor: 240 is 2.5. */
export function dpiScaleOf(wParam: Buffer): number | null {
  if (wParam.length < 2) return null;
  const dpi = wParam.readUInt16LE(0);
  return dpi > 0 ? dpi / BASE_DPI : null;
}

export interface DpiHookWindow { hookWindowMessage?(message: number, callback: (wParam: Buffer, lParam: Buffer) => void): void }

/**
 * Calls `listener` with the new scale each time Windows tells the window its DPI changed; null when the wParam could not be read (the message
 * still came: the drag then falls back to judging the size alone, DeepSeek c597). False where there is nothing to hook.
 */
export function watchWindowDpi(win: DpiHookWindow, listener: (scale: number | null) => void, platform: string = process.platform): boolean {
  if (platform !== 'win32' || typeof win.hookWindowMessage !== 'function') return false;
  win.hookWindowMessage(WM_DPICHANGED, wParam => listener(Buffer.isBuffer(wParam) ? dpiScaleOf(wParam) : null));
  return true;
}

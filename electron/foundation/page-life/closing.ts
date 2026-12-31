// The app has asked every window to close, and a window whose page does not answer never does (docs/claude/2026-12-21-page-comes-back.md): with
// a stuck page 退出 left the whole app running. Whatever is still open a moment later is closed without asking its page.
// Pure: electron/wiring/quit-wiring.ts hands it Electron's windows once nothing holds the quit any more (everything of the user's is written then).

/** A page that answers is gone well before this; one that is only busy has nothing left to write. */
export const CLOSE_SILENT_AFTER_MS = 3_000;
export interface ClosingWindow { isDestroyed(): boolean; destroy(): void }

export function closeSilentWindows(windows: () => readonly ClosingWindow[], later: (run: () => void, ms: number) => unknown = setTimeout): void {
  later(() => { for (const win of windows()) { try { if (!win.isDestroyed()) win.destroy(); } catch { /* already going */ } } }, CLOSE_SILENT_AFTER_MS);
}

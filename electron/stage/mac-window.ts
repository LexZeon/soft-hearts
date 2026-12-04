/**
 * I-272 (Mac step 1, docs/claude/2026-12-03-mac-plan.md): how her floating windows live on macOS. Off macOS every function here is
 * a no-op and every option set is empty, so Windows and Linux keep exactly what they had.
 *
 * On macOS an ordinary always-on-top window stays on the Space it was opened on and goes under a full-screen app (since 10.14 a
 * plain NSWindow may not float over another app's full-screen Space). Electron's way round it, setVisibleOnAllWorkspaces with
 * visibleOnFullScreen, also hides the Dock icon and the app menu (it turns the app into an accessory), which would take the
 * control window's menu and its copy and paste keys away. So her windows are made as panels instead (`type: 'panel'`: a
 * non-activating NSPanel that floats over full-screen apps and joins every Space), and the Space flags are set without touching
 * the app's Dock state (skipTransformProcessType).
 *
 * Kept free of Electron at import time so the node tests can load it.
 */
import type { BrowserWindowConstructorOptions } from 'electron';

/** The constructor options a floating window of hers adds on this platform: `{ type: 'panel' }` on macOS, nothing elsewhere. */
export function floatingWindowOptions(platform: NodeJS.Platform = process.platform): Pick<BrowserWindowConstructorOptions, 'type'> {
  return platform === 'darwin' ? { type: 'panel' } : {};
}

export interface SpacesWindow {
  isDestroyed(): boolean;
  setVisibleOnAllWorkspaces(visible: boolean, options?: { visibleOnFullScreen?: boolean; skipTransformProcessType?: boolean }): void;
}

/** macOS: show this window on every Space, over full-screen apps too, without hiding the Dock icon. Elsewhere: nothing. */
export function joinEverySpace(win: SpacesWindow, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== 'darwin' || win.isDestroyed()) return false;
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  return true;
}

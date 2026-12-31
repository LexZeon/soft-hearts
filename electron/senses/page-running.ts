/**
 * A window whose page is dead can open no microphone, camera or sound, however plainly the window is on the screen (2026-12-26, trial of
 * f25fe70bf D3, docs/claude/2026-12-26-night-mic.md): what is handed to it waits for an answer that never comes.
 * A page that did not load is as dead for this (no process ends, so `isCrashed` says nothing: the page watch knows).
 */
import { pageStands } from '../foundation/page-life/host';

interface PageWindow { isDestroyed(): boolean; readonly webContents: { isCrashed(): boolean } }

export function pageRunning(win: PageWindow | null | undefined): boolean {
  return !!win && !win.isDestroyed() && !win.webContents.isCrashed() && pageStands(win.webContents);
}
/** May this window be handed a capture now: on the screen as her senses count it, and its page alive. */
export function canHoldCapture<W extends PageWindow>(win: W | null | undefined, onScreen: (win: W) => boolean): boolean {
  return !!win && onScreen(win) && pageRunning(win);
}

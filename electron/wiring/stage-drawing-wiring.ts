// 舞台's wiring, her windows go on being drawn under a see-through window (docs/claude/2026-12-23-late-showing.md): her small window, her
// bubble and the full screen, through electron/stage/keep-drawing.ts. Nothing runs on import: made at the first window.
import { powerMonitor, type BrowserWindow } from 'electron';
import { createKeepDrawing, type KeepDrawing } from '../stage';
import { needs, type ReplyWindowPort } from './stage-wiring';

let keep: KeepDrawing | null = null;
const drawing = () => keep ??= createKeepDrawing({ power: { on: (event, listener) => powerMonitor?.on(event as 'suspend', listener) } });
const wantedOnTop = () => needs.store.current.pet.alwaysOnTop; // no-pet-ok: the settings field name

/** Once, from startStageWindows: her small window, and her bubble's window each time it is made (it goes where she goes). */
export function startKeepDrawing(companion: BrowserWindow, reply: ReplyWindowPort): void {
  drawing().add(companion, wantedOnTop);
  reply.setWindowListener(win => drawing().add(win, wantedOnTop));
}
/** Her full-screen window, when it is made: always on top. */
export function keepFullScreenDrawn(win: BrowserWindow): void { drawing().add(win, () => true); }
/** The settings changed ("保持置顶"). */
export function refreshKeepDrawing(): void { keep?.refresh(); }

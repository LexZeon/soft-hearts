/**
 * "看"是真的看 (I-107): the host side joined up (electron/stage/real-looking.ts says what may be told, electron/mood/real-looking.ts what
 * comes back). Her companion window asks every 100 ms while the feature is on ('sights'); out in full screen her page asks through the sense
 * bridge. Read when called; nothing runs by itself.
 */
import { BrowserWindow, screen } from 'electron';
import { SightHost, usableWindows } from '../stage';
import { realLookFact } from '../mood';
import type { SightsReading } from '../../shared/stage';
import type { PartIpc } from './ipc-wiring';
import { otherWindowsNow } from './window-places-wiring';

interface Needs { her(): BrowserWindow | null | undefined; followsMouse(): boolean; note(kind: Parameters<Parameters<typeof realLookFact>[2]>[0]): boolean }
let needs: Needs | null = null;
let made: SightHost | null = null;
const sights = (): SightHost => made ??= new SightHost({
  now: () => performance.now(), followsMouse: () => needs?.followsMouse() === true, cursor: () => screen.getCursorScreenPoint(),
  ownWindows: () => usableWindows(BrowserWindow.getAllWindows().filter(w => !w.isDestroyed())
    .map(w => ({ id: w.id, focusable: w.isFocusable(), visible: w.isVisible(), minimized: w.isMinimized(), focused: w.isFocused(), bounds: () => w.getBounds() })), needs?.her()?.id ?? null),
  display: rect => screen.getDisplayMatching(rect).bounds,
  otherWindows: () => otherWindowsNow(), screens: () => screen.getAllDisplays().map(d => d.bounds), // 2026-12-24: null while the owner's switch is off
});

export function registerRealLooking(scopedHost: PartIpc['scopedHost'], given: Needs): void {
  needs = given;
  scopedHost('sights', sender => {
    const win = given.her();
    return sights().answer(sender, win && !win.isDestroyed() ? { page: win.webContents.id, bounds: () => win.getBounds() } : null);
  }, false);
}
/** Your line to her, once accepted: a place named in it (electron/wiring/brain-chat-wiring.ts). The words are not kept. */
export function realLookHeard(text: string): void { try { sights().heard(text); } catch { /* her looking never holds up a reply */ } }
/** Her reply, once it is whole: a window she speaks of (only with that switch on). The words are not kept. */
export function realLookSpoke(text: string): void { try { sights().spoke(text); } catch { /* as above */ } }
/** For her full-screen page (the sense bridge checked the window). */
export const sightsAt = (rect: { x: number; y: number; width: number; height: number } | null): SightsReading | null => { try { return sights().read(rect); } catch { return null; } };
export const realLookTold = (value: unknown, fromHer: boolean): boolean => { try { return realLookFact(value, fromHer, kind => needs?.note(kind) ?? false); } catch { return false; } };

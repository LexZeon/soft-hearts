/**
 * 知道你别的程序的窗口在哪: Electron's side of electron/senses/window-places/. One of the ready chain's steps makes it (the
 * saved switch, off unless the user turned it on); the 1-second clock looks whether the helper should run; a locked screen or a sleeping
 * computer stops it at once. The one reader of the places is her looking (electron/wiring/real-looking-wiring.ts): they are not provided to
 * any other part. A system without a reader (not Windows): the switch says so.
 */
import { powerMonitor, screen } from 'electron';
import { WindowPlaces, WindowsPlacesReader, screenAway, windowPlacesUse } from '../senses';
import { spawnOffMain } from '../unbound';
import { realLookingOn } from '../../shared/stage';
import type { WindowPlacesReading } from '../../shared/senses';
import type { PartIpc } from './ipc-wiring';
import { broadcast } from './shell-wiring';
import { windowPlacesHandle } from './window-places-handle-wiring';

let host: WindowPlaces | null = null; // the clock and the quit step reach it through windowPlacesHandle

export async function startWindowPlaces(given: { directory(): string | null; shown(): boolean; asleep(): boolean; userAway(): boolean }): Promise<void> {
  const known = <T>(read: () => T, otherwise: T): T => { try { return read(); } catch { return otherwise; } };
  const away = screenAway({ on: (event, then) => { powerMonitor?.on(event as 'suspend', then); }, state: seconds => powerMonitor.getSystemIdleState(seconds) }, () => { host?.tick(); });
  host = new WindowPlaces({
    directory: given.directory,
    reader: process.platform === 'win32' ? new WindowsPlacesReader(spawnOffMain, rect => screen.screenToDipRect(null, rect)) : null,
    use: () => windowPlacesUse({ looking: realLookingOn(), locked: away(), shown: known(given.shown, false), asleep: known(given.asleep, true), userAway: known(given.userAway, true) }),
    broadcast: view => broadcast('desk:window-places', view),
  });
  windowPlacesHandle.host = host;
  await host.load();
}
export function registerWindowPlaces(scopedHost: PartIpc['scopedHost']): void { host?.register(scopedHost); }
/** For her looking only. null: off, or not known now. */
export function otherWindowsNow(): WindowPlacesReading | null { return host?.read() ?? null; }

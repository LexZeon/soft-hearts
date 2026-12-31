// Renderer wiring, I-308 她有分量 (off by default: shared/behaviors/window-inertia/, docs/claude/2026-12-23-window-inertia.md). The companion
// window only: her stage is told where this window is on the desktop (the browser's own screenX / screenY, nothing new from the host) and
// whether you are dragging it by its move handle. While the switch is off nothing is handed over and nothing of it runs.
// With the stage diagnostics flag (the smokes' and the capture tools' URL flag) a small handle is put on the page for an isolated capture
// (`__windowInertiaTrial`): on or off in memory, a place given by the capture instead of the window's, and the numbers she sways by.
import { readStageFlags, type StageSurface } from '../stage';
import { windowInertiaOn, windowPlace, type WindowPlaceNow } from '../../shared/behaviors/window-inertia';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing name of the companion window flag
import { petUI } from './pet-window-wiring'; // no-pet-ok: the existing name of the companion page's own object

interface InertiaStage { setWindowPlace?(source: (() => WindowPlaceNow | null) | null): void; windowRideReadout?(): unknown }

export function wireWindowInertia(stage: () => StageSurface | null | undefined): void {
  if (!isPet) return; // no-pet-ok: the companion window flag
  const now = () => stage() as (StageSurface & InertiaStage) | null | undefined;
  let play: (() => WindowPlaceNow | null) | null = null;
  const source = () => play ? play() : windowPlace(window, petUI?.windowCarried === true); // no-pet-ok: the companion page's own object
  const set = (on: boolean) => { now()?.setWindowPlace?.(on ? source : null); };
  if (windowInertiaOn()) set(true);
  if (!readStageFlags(typeof location === 'undefined' ? '' : location.search).diagnostics) return;
  Object.defineProperty(window, '__windowInertiaTrial', { configurable: true, value: Object.freeze({ set: (on: unknown) => set(on === true),
    play: (next: unknown) => { play = typeof next === 'function' ? next as () => WindowPlaceNow | null : null; }, readout: () => now()?.windowRideReadout?.() ?? null }) });
}

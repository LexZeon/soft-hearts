// Renderer wiring, I-292 how she stands (the setting easyStand, on by default): with the stage diagnostics flag only (the smokes' and
// the capture tools' URL flag, src/stage/stage-pace.ts) a small handle on the companion page, so an isolated run can turn it on or off in memory and
// see when she is about to change legs (scripts/dev/i292-standing/real-window.mjs). Nothing here runs on import; without the flag, nothing at all.
import { readStageFlags, type StageSurface } from '../stage';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing name of the companion window flag

interface StanceStage { stanceTrial?(on: boolean): void; stanceReadout?(): unknown }

export function wireStanceTrial(stage: () => StageSurface | null | undefined): void {
  if (!isPet || !readStageFlags(typeof location === 'undefined' ? '' : location.search).diagnostics) return; // no-pet-ok: the companion window flag
  const now = () => stage() as (StageSurface & StanceStage) | null | undefined;
  Object.defineProperty(window, '__stanceTrial', { configurable: true, value: Object.freeze({
    set: (on: unknown) => { now()?.stanceTrial?.(on === true); }, readout: () => now()?.stanceReadout?.() ?? null }) });
}

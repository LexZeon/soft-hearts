// 声音's wiring: her reading goes on when she changes between the small window and the full screen (electron/unbound/read-on.ts;
// docs/claude/2026-12-26-night-readon.md). Off unless the register opens it (shared/foundation/early-features.ts 'read-on'). voice-wiring.ts
// connects what it reads; unbound-wiring.ts asks at each change of the mode, the hide step and the small bubble when her window goes.
// No module-level side effects.
import { earlyOn } from '../../shared/foundation/early-features';
import type { UnboundState } from '../../shared/unbound/scene';
import { ReadOn, type ReadOnPorts, type ReadingToTakeOver } from '../unbound/read-on';

let readOn: ReadOn | null = null;
export function connectReadOn(ports: Omit<ReadOnPorts, 'on'>): void { readOn = new ReadOn({ on: () => earlyOn('read-on'), ...ports }); }
/** The mode changed: true when what she reads goes on (the switch then does not end it). */
export function readingGoesOn(state: UnboundState, host: { readonly bubbleHold: { takeOver(reading: ReadingToTakeOver): boolean }; speaking(on: boolean): void } | null): boolean {
  return readOn?.changed(state, host && { takeOver: reading => host.bubbleHold.takeOver(reading), speaking: on => host.speaking(on) }) ?? false;
}
/** A sentence that waited for the bubble she has left may be proven on the one she has now. */
export function readingMayMove(): boolean { return earlyOn('read-on'); }
/** Her small window is hidden because she goes out while she reads. */
export function readingLeavesHome(): boolean { return readOn?.leaving() ?? false; }

// Renderer wiring, 心情看得出来 (src/unbound/window-mode/window-mood-show.ts, off by default until the user has seen the pictures): with the stage
// diagnostics flag only, a small handle on the companion page, so an isolated run can turn it on and off in memory and take before and after
// in one session (scripts/dev/mood-see/booth.ts --show). Full screen is another page and has no handle: a build with the knob on (scripts/dev/mood-see/rough.ts).
import { readStageFlags } from '../stage';
import { moodShowOn, setMoodShowOn } from '../unbound/window-mode/window-mood-show';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing name of the companion window flag

export function wireMoodShowTrial(): void {
  if (!isPet || !readStageFlags(typeof location === 'undefined' ? '' : location.search).diagnostics) return; // no-pet-ok: the companion window flag
  Object.defineProperty(window, '__moodShowTrial', { configurable: true, value: Object.freeze({ set: (on: unknown) => setMoodShowOn(on === true), on: () => moodShowOn() }) });
}

// Where 「知道你别的程序的窗口在哪」's host is kept for the 1-second clock and the quit step (2026-12-24): a file of its own, as her-day-handle-wiring.ts
// is, so that the clock's tests and tools do not pull in the rest of the app. window-places-wiring.ts sets it when the unit starts.
import type { WindowPlaces } from '../senses/window-places/host';

export const windowPlacesHandle: { host: Pick<WindowPlaces, 'tick' | 'dispose' | 'flush'> | null } = { host: null };

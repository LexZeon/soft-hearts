/**
 * 2026-12-22 (docs/claude/2026-12-22-sound-device-wait.md): which sound outputs of this computer are slow to open, as this app measured it.
 *
 * On the user's laptop the built-in speakers need 13 s to open and 27 s to close, a monitor 0.1 s: a property of one driver, not of Windows. So the
 * app keeps its own measurement (../media-wake.ts: from asking an inaudible element to play until its clock goes) with the device's id in this
 * profile's local storage. Never by a device's name.
 *
 * One measurement can be another's doing. A slow device looks quick while another program holds it open; a quick one looks slow while a slow one opens
 * or closes, in this app (the browser has one audio thread) or in another program (measured: the monitor waited 11 s that way). So the last
 * starts are kept (RECORD). The one that was slow most often is slow until QUICK_AGAIN_TIMES in a row were quick: the user's speakers were quick for hours
 * because another program had left a silent connection open, and 13 s again after. Any other has to be slow in half of them, and twice at least. One that
 * was slow a single time (a quick one can be, once: a busy computer) is quick again after QUICK_AFTER_ONE_TIMES. Both
 * windows at one start count once, and an open right after this app had it open counts not at all (REST_MS).
 */
import { QUICK_AFTER_ONE_TIMES, QUICK_AGAIN_TIMES, SLOW_OUTPUT_MS } from './knobs';

export type Pace = 'slow' | 'quick';
/** `last`: 's' (slow) or 'q' (quick) for each of the last starts, the newest at the end; `at`: when it was last measured (wall clock, ms). */
interface Known { last: string; at: number }
export interface PaceStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export const OUTPUT_PACE_KEY = 'softhearts.outputPace.v1';
/** Ids that stand for "whatever the system uses", never for a device. */
const nameless = (id: string) => !id || id === 'default' || id === 'communications';
const MAX_OUTPUTS = 16, RECORD = 2 * QUICK_AGAIN_TIMES;
/** Longer than the browser keeps a stream after its last sound (10 s) and the slowest close measured (27 s) together. */
export const REST_MS = 60_000;
const slowTimes = (known: Known) => known.last.split('s').length - 1;
/** Of two that were slow as often, the one that has been known for it longer. */
const slowness = (known: Known) => slowTimes(known) + (known.last.length - known.last.indexOf('s')) / 100;

export class OutputPace {
  constructor(private readonly storage: PaceStorage | null, private readonly now: () => number = Date.now) {}

  of(id: string | null): Pace | null {
    const all = this.load(), known = id === null ? undefined : all.get(id);
    if (!known) return null;
    const slow = slowTimes(known), quickSince = known.last.length - 1 - known.last.lastIndexOf('s'), worst = [...all.values()].reduce((a, b) => slowness(b) > slowness(a) ? b : a) === known;
    if (!slow || quickSince >= (slow === 1 ? QUICK_AFTER_ONE_TIMES : QUICK_AGAIN_TIMES)) return 'quick';
    const lately = known.last.slice(-QUICK_AGAIN_TIMES), often = lately.split('s').length - 1;
    return worst || (often >= 2 && often * 2 >= lately.length) ? 'slow' : 'quick';
  }

  /** `id` (a real device) was asked to play and did after `ms`. `restedMs`: since this app last had it open (never: Infinity). */
  opened(id: string | null, ms: number, restedMs = Infinity): void {
    if (id === null || nameless(id) || !Number.isFinite(ms) || (ms < SLOW_OUTPUT_MS && restedMs < REST_MS)) return;
    const all = this.load(), was = all.get(id), at = this.now();
    if (was && Math.abs(at - was.at) < REST_MS) return;
    all.delete(id); all.set(id, { last: ((was?.last ?? '') + (ms >= SLOW_OUTPUT_MS ? 's' : 'q')).slice(-RECORD), at }); // newest last
    while (all.size > MAX_OUTPUTS) all.delete(all.keys().next().value as string);
    try { this.storage?.setItem(OUTPUT_PACE_KEY, JSON.stringify(Object.fromEntries(all))); } catch { /* measured again next time */ }
  }

  /** Read each time: the other window keeps its measurements in the same place. */
  private load(): Map<string, Known> {
    const map = new Map<string, Known>();
    try {
      const value = JSON.parse(this.storage?.getItem(OUTPUT_PACE_KEY) ?? 'null') as Record<string, Partial<Known>> | null;
      for (const [id, entry] of Object.entries(value ?? {}).slice(-MAX_OUTPUTS)) if (!nameless(id) && typeof entry?.last === 'string' && /^[sq]+$/.test(entry.last)) map.set(id, { last: entry.last.slice(-RECORD), at: Number.isFinite(entry.at) ? entry.at! : 0 });
    } catch { /* unreadable: measured again */ }
    return map;
  }
}

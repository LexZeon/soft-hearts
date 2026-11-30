// I-247 step 2, brain interface (docs/claude/brain-interface.md, 依赖登记): the subscription's seven-day window as Claude Code reports it.
// Every stream-json stream carries one `rate_limit_event` (docs/claude/2026-11-27-i247-step0-measure.md lists its fields); this module
// reads only two numbers of it, the seven-day window's share used (0..1, two decimals) and its reset time, and keeps the latest.
// Her own time (electron/initiative/own-time/) reads them: the week it counts in follows the subscription's week, and her own things
// stop once the share used reaches a line, so what is left stays for the chat. Never text, never any other field; a malformed event
// changes nothing. The chat never waits on this and never reads it.

export interface SubscriptionWindow {
  /** The share of the seven-day window used, 0..1. */
  readonly used: number;
  /** When the window resets (epoch milliseconds). */
  readonly resetsAt: number;
  /** When this was read (epoch milliseconds). */
  readonly seenAt: number;
}

let latest: SubscriptionWindow | null = null;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const ms = (value: number) => value < 1e12 ? value * 1000 : value;

function windowOf(raw: unknown): { used: number; resetsAt: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  if (!finite(v.utilization) || v.utilization < 0 || v.utilization > 1.5 || !finite(v.resetsAt) || v.resetsAt <= 0) return null;
  return { used: Math.min(1, v.utilization), resetsAt: ms(v.resetsAt) };
}

/** One parsed stream-json event (claude-stream-kinds.ts noteStreamKind hands every one here). Only a rate_limit_event is read. Never throws. */
export function noteRateLimitEvent(event: unknown, now = Date.now()): void {
  try {
    if (!event || typeof event !== 'object' || (event as Record<string, unknown>).type !== 'rate_limit_event') return;
    const info = (event as Record<string, unknown>).rate_limit_info as Record<string, unknown> | undefined;
    if (!info || typeof info !== 'object') return;
    const windows = info.unifiedWindows as Record<string, unknown> | undefined;
    // The seven-day window by name first; the top-level fields only when they say they are the seven-day window.
    const seven = windowOf(windows && typeof windows === 'object' ? windows.seven_day : null)
      ?? (typeof info.rateLimitType === 'string' && /seven_day/u.test(info.rateLimitType) ? windowOf(info) : null);
    if (seven) latest = Object.freeze({ ...seven, seenAt: now });
  } catch { /* Reading the window never affects a stream. */ }
}

/** The latest seven-day window, or null when none was seen or it has already reset (a stale share would stop her for nothing). */
export function subscriptionWindow(now = Date.now()): SubscriptionWindow | null {
  return latest && latest.resetsAt > now ? latest : null;
}

/** Test seam: forget what was seen. */
export function resetSubscriptionWindow(): void { latest = null; }

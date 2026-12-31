/**
 * When a key or a mouse button moved, for a page that times how long it was held: a busy page sees the event later than it happened, and a short
 * press measured then reads as a long one. What the event says; `now` (the same clock, performance.now()) when it does not say, or says something
 * that cannot be: before the page began, still to come, or more than `lateMs` ago.
 */
export function eventTime(event: { timeStamp?: number }, now: number, lateMs = 15_000): number {
  const at = event.timeStamp;
  return typeof at === 'number' && at > 0 && at < now && now - at < lateMs ? at : now;
}

/**
 * The times of one hand's events, for everything that judges a press by time (a pull, a pinch, a pat, a touch held still): eventTime, and
 * never earlier than a time already given out. A stamp that runs backwards therefore stands still instead of turning time around.
 * `seen`: the page set a time of its own on the gesture (it was taken over at `at`): events still queued from before count as then.
 */
export class EventClock {
  private last = 0;
  constructor(private readonly now: () => number) {}
  at(event: { timeStamp?: number } = {}): number { return this.last = Math.max(this.last, eventTime(event, this.now())); }
  seen(at: number): void { this.last = Math.max(this.last, at); }
}

/** A move that spans more than this (ms, about three frames) was held back by a busy page. */
const HELD_BACK_MS = 50;
/** The path inside it is read about once a frame (ms), as a page that keeps up sees it. */
const FRAME_MS = 16;

/**
 * The samples of one pointer move. A page that keeps up gets the event as it is. A page that was busy gets one event for everything the
 * mouse did meanwhile; the browser keeps the path in getCoalescedEvents(), and it is read here at about the pace a smooth page reads it, so
 * a slow stroke stays slow and a drag out and back is still seen.
 */
export function moveSamples<T extends { timeStamp?: number }>(event: T & { getCoalescedEvents?(): T[] }): T[] {
  const all = event.getCoalescedEvents?.() ?? [];
  const last = all.at(-1);
  if (!last || !((last.timeStamp ?? 0) - (all[0].timeStamp ?? 0) > HELD_BACK_MS)) return [event];
  const kept = [all[0]];
  for (const sample of all.slice(1, -1)) if ((sample.timeStamp ?? 0) - (kept.at(-1)!.timeStamp ?? 0) >= FRAME_MS && (last.timeStamp ?? 0) - (sample.timeStamp ?? 0) >= FRAME_MS) kept.push(sample);
  kept.push(last);
  return kept;
}

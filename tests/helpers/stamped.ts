/**
 * An event that happened at `at` on the test's own page clock. A browser stamps events with the clock the page reads; a test with a made-up
 * clock has to say so, or the event carries this process's real time, which the input code now reads (shared/foundation/event-time.ts).
 */
export function stamped<T extends Event>(event: T, at: number): T {
  Object.defineProperty(event, 'timeStamp', { value: at });
  return event;
}

/**
 * Her model could not be read and nobody stands in the window: the file is asked for again before that is said (docs/claude/2026-12-30-slow-speaker.md).
 * A page that came back after a crash on a busy computer could not read it for its first two seconds, and the window stayed empty until the next
 * change of a setting. Only for a file that could not be read: one that was read and is no model is broken, and is told at once, as before.
 * Not for a change of model with somebody on screen: she stays (./window-stage-model.ts).
 */
export const LOAD_AGAIN_MS: readonly number[] = Object.freeze([1_000, 3_000]);

/** The file did not come: the answer was not ok (the loader's HttpError carries it), or the request or the reading of it broke off. What a parser throws is none of these. */
export function couldNotRead(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (error as { response?: { ok?: boolean } }).response?.ok === false || error.name === 'TypeError' && /^(?:failed to fetch|fetch failed|network error)/i.test(error.message);
}

/** `current`: this load is still the one wanted (no other model, character or window end since); null when it is not. `again`: right before another try. */
export async function loadAgain<T>(load: () => Promise<T>, current: () => boolean, again: () => void): Promise<T | null> {
  for (const wait of [...LOAD_AGAIN_MS, null]) {
    try { return await load(); } catch (error) {
      if (!current()) return null;
      if (wait === null || !couldNotRead(error)) throw error;
      await new Promise<void>(resolve => { setTimeout(resolve, wait); });
      if (!current()) return null;
      again();
    }
  }
  return null;
}

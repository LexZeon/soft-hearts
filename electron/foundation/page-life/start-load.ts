// A window's page that fails its first load is tried again (docs/claude/2026-12-29-slow-quit.md): seen 2026-12-29, the control window
// answered ERR_FAILED on a computer with every core taken, and the whole start gave up for it. Only a failed load is tried again, a few
// times; a file that is not there fails at once. Later deaths of a page are electron/foundation/page-life/plan.ts's, not this.
// Fixed numbers on purpose: how long a broken start may keep the user waiting is not something for her to vary. Pure: no Electron import.

/** The wait before each further try: three tries in all. */
export const START_LOAD_WAITS_MS: readonly number[] = [1_000, 3_000];

/** Chromium's codes that another try cannot mend: replaced by another navigation, and no such file. */
const NOT_AGAIN: readonly number[] = [-3, -6];

/** The load's error code when it is a failed load worth another try, else null. */
export function loadFailureCode(error: unknown): number | null {
  const code = (error as { errno?: unknown } | null)?.errno;
  return typeof code === 'number' && code < 0 ? code : null;
}

export interface StartLoadSteps {
  load(): Promise<void>;
  /** The app is closing: nothing more is tried. */
  closing(): boolean;
  wait(ms: number): Promise<void>;
  /** After each failed try; `attempt` counts from 1. */
  failed(attempt: number, code: number, again: boolean): void;
  /** A later try worked. */
  recovered(attempt: number): void;
}

export async function loadAtStart(steps: StartLoadSteps, waits: readonly number[] = START_LOAD_WAITS_MS): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await steps.load();
      if (attempt > 1) steps.recovered(attempt);
      return;
    } catch (error) {
      const code = loadFailureCode(error);
      if (code === null) throw error;
      const again = !NOT_AGAIN.includes(code) && attempt <= waits.length && !steps.closing();
      steps.failed(attempt, code, again);
      if (!again) throw error;
      await steps.wait(waits[attempt - 1]!);
      if (steps.closing()) throw error;
    }
  }
}

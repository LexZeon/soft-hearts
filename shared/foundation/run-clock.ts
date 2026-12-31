/**
 * The clock for times that matter only while the app is running: how long since, not until, a back-off. Whole milliseconds since the
 * process (or page) started; it only goes forward, so the computer's clock being put back cannot leave something waiting for the jump.
 * Never for anything saved, shown as a time of day, or compared with a saved time: those stay on Date.now().
 */
export const runMs = (): number => Math.floor(performance.now());

/**
 * For what must also grow old while the computer sleeps: on macOS and Linux the run clock may stand still then, the wall clock does not.
 * The longer of the two, so neither a sleep nor the clock being set back keeps something fresh.
 */
export const sinceMs = (run: number, wall: number, nowRun: number, nowWall: number): number => Math.max(nowRun - run, nowWall - wall);

/** Timers a test moves by hand, for code that takes them as a port: `pass(ms)` runs what comes due, in order. */
export class ManualTimers {
  private readonly due = new Map<number, { at: number; run: () => void }>();
  private next = 1; now = 0;
  readonly set = (run: () => void, ms: number): number => { this.due.set(this.next, { at: this.now + ms, run }); return this.next++; };
  readonly clear = (handle: unknown): void => { this.due.delete(handle as number); };
  pass(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      const first = [...this.due].filter(([, task]) => task.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!first) break;
      this.due.delete(first[0]); this.now = first[1].at; first[1].run();
    }
    this.now = end;
  }
}

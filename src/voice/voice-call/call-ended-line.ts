/**
 * 2026-12-21 (docs/claude/2026-12-21-call-end-reason.md): where a window shows why a call ended by itself. The window the call lived in
 * keeps the line while the host says it is off screen (the view's `away`; a call that ended because she left the screen would otherwise
 * say so to nobody) and shows it when the host says it is back. Shown once; a new call drops a waiting line.
 */
export class CallEndedLine {
  private waiting: string | null = null;
  constructor(private readonly show: (line: string) => void) {}
  say(line: string, away: boolean): void {
    if (away) this.waiting = line;
    else this.show(line);
  }
  /** This window is on screen (again). */
  back(): void {
    if (this.waiting === null) return;
    const line = this.waiting; this.waiting = null; this.show(line);
  }
  started(): void { this.waiting = null; }
}

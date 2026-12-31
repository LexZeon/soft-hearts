// What this window's page tells the host about its own stage (docs/claude/2026-12-21-page-comes-back.md): a model is being loaded, or the stage
// is there. Loading a model keeps the page from answering for seconds, and the host ends a page that does not answer (electron/foundation/
// page-life/), so it has to know which silence is which. Both windows use it.
import type { ModelShown } from '../../shared/foundation/model-shown';

export class StageWork {
  private loads = 0;
  /** The page itself is still starting: its first settings (and with them her model) are not on the stage yet. */
  private starting = true;
  private said: boolean | null = null;
  constructor(private readonly tell: (loading: boolean, shown?: ModelShown) => unknown) {}

  /** A model is being loaded until this settles, however it ends. `seen`: who stands there then (null: this load has nothing to say). */
  during(work: Promise<unknown>, seen?: () => ModelShown | null): void {
    this.loads++; this.say();
    const done = () => { this.loads--; this.say(seen?.() ?? undefined); };
    work.then(done, done);
  }
  /** The first settings are on the stage, or there will be none (the page could not start). */
  stageReady(): void { this.starting = false; this.say(); }

  private say(shown?: ModelShown): void {
    const loading = this.starting || this.loads > 0;
    if (loading === this.said && !shown) return;
    this.said = loading;
    try { void Promise.resolve(shown ? this.tell(loading, shown) : this.tell(loading)).catch(() => undefined); } catch { /* the host's own limit ends the wait */ }
  }
}

/** This page's (one per window). */
export const stageWork = new StageWork((loading, shown) => shown ? window.desktop.noteStageWork(loading, shown) : window.desktop.noteStageWork(loading));

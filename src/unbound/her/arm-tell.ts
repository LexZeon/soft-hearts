/**
 * 2026-12-15 (docs/claude/2026-12-15-company-arm-hints.md; Codex T-1244, T-1253): her page tells the host what her arms can do on the model it
 * built (shared/unbound/arm-ability.ts), and tells it again until the host took it.
 *
 * The page builds her figure before the host shows her window, and the host takes her facts only from the window she is shown in, so the
 * first telling is refused. For the first one the companion window tells the same model; someone else on stage has only her own page. So the
 * page keeps the report of the figure it built (`attach`) and `tell` sends it again (the stage page calls it on each stage view while she is
 * someone else on stage) until one telling was taken. A new figure starts again; an answer for an earlier figure changes nothing.
 * One telling in flight at a time. Never more than the one report of the figure shown.
 *
 * c600 (docs/claude/2026-12-15-deepseek-c600-fixes.md): only the first telling (`attach`) can be refused for being too early. A telling
 * made on a stage view (`tell`) happens while she is shown, so a refusal of it is not a matter of time (the host keeps an earlier,
 * different report for this entry): the page stops until a new figure (`attach`), which gets one try again. Before this, 40 stage views sent 41 times.
 */
import type { ArmAbilityReport } from '../../../shared/unbound/arm-ability';

export class ArmTell {
  private report: ArmAbilityReport | null = null;
  private taken = false;
  private sending = false;
  private figure = 0;
  private refusedShown = false;
  constructor(private readonly send: ((report: ArmAbilityReport) => Promise<boolean> | undefined) | null) {}

  /** A new figure was built: its report (null: none), told once now. */
  attach(report: ArmAbilityReport | null): void {
    this.figure++; this.report = report; this.taken = false; this.sending = false; this.refusedShown = false;
    this.fire(false);
  }

  /** Tells the report again unless it was taken (or a telling is still out). */
  tell(): void { this.fire(true); }

  private fire(shown: boolean): void {
    if (!this.report || this.taken || this.sending || !this.send || (shown && this.refusedShown)) return;
    const figure = this.figure;
    this.sending = true;
    let sent: Promise<boolean> | undefined;
    try { sent = this.send(this.report); } catch { sent = undefined; }
    if (!sent) { this.sending = false; return; }
    sent.then(ok => { if (figure === this.figure) { this.sending = false; if (ok === true) this.taken = true; else if (shown) this.refusedShown = true; } },
      () => { if (figure === this.figure) this.sending = false; });
  }

  /** Whether the host took the report of the figure shown (tests). */
  get told(): boolean { return this.taken; }
}

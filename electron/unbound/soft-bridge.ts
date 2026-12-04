/**
 * The soft layer's settings page and full-screen Unbound, the host's side (docs/claude/2026-12-01-deform-page.md; electron/stage/soft-link.ts is
 * the part that decides). Two things only: the page's 「试一下」 goes to the window she is shown in (nothing is sent while she is not out), and
 * that window's report (which tool can be used on this model, what a frame costs; shared/stage/deform-page.ts SoftReport) comes back, taken
 * only from the shown window and handed on as it is: the receiving side checks it whole.
 */
import { UNBOUND_EVENTS, UNBOUND_REQUESTS } from '../../shared/unbound/scene';
import type { SoftTry } from '../../shared/stage';

export interface SoftBridgeHost<W> {
  /** The window she is shown in now (null while entering, leaving or at home). */
  shown(): W | null;
  send(win: W, channel: string, value: unknown): void;
}
type Handle<W> = (channel: string, operation: (win: W, ...args: unknown[]) => unknown) => void;

export class UnboundSoftBridge<W> {
  /** The stage part's: takes the shown window's report, says whether a page asked lately. */
  report: ((value: unknown) => boolean) | null = null;
  constructor(private readonly host: SoftBridgeHost<W>) {}

  register(handle: Handle<W>): void {
    handle(UNBOUND_REQUESTS.softReport, (win, value) => this.host.shown() === win ? this.report?.(value) ?? false : false);
  }
  /** False while she is not out (nothing is sent). */
  send(request: SoftTry): boolean {
    const win = this.host.shown();
    if (!win) return false;
    this.host.send(win, UNBOUND_EVENTS.softTry, request);
    return true;
  }
}

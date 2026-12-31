/**
 * The wait for one Unbound window to report her on screen (moved out of host.ts, unchanged), one at a time: a new one takes the place of
 * the last, and only the window it is for may answer it. Progress-aware (shared/unbound/entry-wait.ts): 45 s for the page to start, then
 * 20 s without a forward step, 90 s in all.
 */
import { startEntryWait } from '../../shared/unbound/entry-wait';
import type { UnboundHostPorts, UnboundWindowLike } from './host-ports';

export interface ReadyReport { ok: boolean; error?: string }
export interface Waiting { win: UnboundWindowLike; progress(value: unknown): boolean; resolve(report: ReadyReport): void }

export class ReadyWait {
  private waiting: Waiting | null = null;
  /** The wait for this window's report; null: it is not being waited for. */
  of(win: UnboundWindowLike): Waiting | null { return this.waiting?.win === win ? this.waiting : null; }
  begin(win: UnboundWindowLike, ports: Pick<UnboundHostPorts, 'readyFirstMs' | 'readyTimeoutMs' | 'readyCapMs'>): Promise<ReadyReport> {
    return new Promise(resolve => {
      const wait = startEntryWait(error => resolve({ ok: false, error }), { firstMs: ports.readyFirstMs, quietMs: ports.readyTimeoutMs, capMs: ports.readyCapMs });
      this.waiting = { win, progress: value => wait.report(value), resolve: value => { wait.stop(); if (this.waiting?.win === win) this.waiting = null; resolve(value); } };
    });
  }
  /** Whatever is waited for ends now with this reason (she is called off, or the app is quitting). */
  cancel(error: string): void { this.waiting?.resolve({ ok: false, error }); }
}

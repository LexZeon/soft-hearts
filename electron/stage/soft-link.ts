/**
 * The soft layer's settings page and the stage that shows her (docs/claude/2026-12-01-deform-page.md), the host's side. Two small things cross:
 *  - what the stage tells the page (`SoftReport`: which tool can be used on this model and why not, what a frame costs now): taken only from
 *    the window she is shown in (the small window at home, full-screen Unbound while she is out), checked whole, kept as the last one, and
 *    handed to the control window when it changed;
 *  - 「试一下」 from the page to that stage (`SoftTry`: a tool's name and a side) and the stage's answer back, in its next report. Nothing else
 *    crosses: no event, no reward, no touch row, no memory. She hidden is answered at once, no answer in time is "not ready".
 * A late, foreign or unknown answer is ignored. The settings themselves do not come through here (deform-settings.json, the physics broadcast).
 */
import { NO_SOFT_REPORT, isSoftTryId, parseSoftReport, parseSoftTryRequest, type SoftReport, type SoftTry, type SoftTryResult } from '../../shared/stage/deform-page';

export type SoftStage = 'window' | 'unbound';
/** Only the companion window's own page may report as the small window (the wiring hands over the sender's id and the companion window's). */
export const isSoftWindowSender = (sender: unknown, companion: number | null): boolean => companion !== null && typeof sender === 'number' && sender === companion;
export interface SoftLinkPorts {
  /** Where she is shown now: the small window, full-screen, or nowhere (hidden). */
  shownIn(): SoftStage | null;
  /** Sends one try to that stage; false when it cannot be reached now. */
  send(stage: SoftStage, request: SoftTry): boolean;
  /** The control window gets the report that is in force now. */
  push(report: SoftReport): void;
  id(): string;
  timeoutMs?: number;
  now?(): number;
}
/** The page asks again every few seconds while it is on screen; a stage looks at its model (a small cost, once per model) only while one asked this recently. */
export const SOFT_WATCH_MS = 9_000;

export class SoftLink {
  private readonly last: Record<SoftStage, SoftReport | null> = { window: null, unbound: null };
  private readonly waiting = new Map<string, { stage: SoftStage; resolve(result: SoftTryResult): void; timer: ReturnType<typeof setTimeout> }>();
  private pushed = '';
  private watchedAt = -Infinity;

  constructor(private readonly ports: SoftLinkPorts) {}

  /** The page asked what the stage can do: someone is looking now. Returns the report in force. */
  watch(): SoftReport {
    this.watchedAt = (this.ports.now ?? Date.now)();
    return this.current();
  }
  /** Whether a page asked lately (a stage's report is answered with this). */
  get watching(): boolean { return (this.ports.now ?? Date.now)() - this.watchedAt < SOFT_WATCH_MS; }

  /** The report in force: the one of the stage she is shown in, else the small window's (she is hidden; the model is still there). */
  current(): SoftReport {
    const shown = this.ports.shownIn();
    return this.last[shown ?? 'window'] ?? (shown === 'unbound' ? this.last.window : null) ?? NO_SOFT_REPORT;
  }

  /** `from` is which stage's window the report came through (the wiring checked the sender); another stage's report is kept but not shown. */
  report(from: SoftStage, value: unknown): boolean {
    const report = parseSoftReport(value);
    if (!report || report.where !== from) throw new Error('软层的报告不正确。');
    const { answer, ...plain } = report;
    this.last[from] = plain;
    if (answer) {
      const entry = this.waiting.get(answer.id);
      if (entry && entry.stage === from) { this.waiting.delete(answer.id); clearTimeout(entry.timer); entry.resolve(answer.ok ? 'shown' : 'cannot'); }
    }
    this.publish();
    return this.watching;
  }

  /** 「试一下」: forwards it to the stage she is shown in. */
  request(tool: unknown, side?: unknown): Promise<SoftTryResult> {
    const asked = parseSoftTryRequest(tool, side);
    if (!asked) return Promise.reject(new Error('软层的工具名不正确。'));
    const stage = this.ports.shownIn();
    if (!stage) return Promise.resolve('hidden');
    const id = this.ports.id();
    if (!isSoftTryId(id)) return Promise.reject(new Error('试一下的编号不正确。'));
    return new Promise<SoftTryResult>(resolve => {
      const timer = setTimeout(() => { if (this.waiting.delete(id)) resolve('not-ready'); }, this.ports.timeoutMs ?? 3_000);
      (timer as { unref?: () => void }).unref?.();
      this.waiting.set(id, { stage, resolve, timer });
      let sent = false;
      try { sent = this.ports.send(stage, { id, ...asked }); } catch { sent = false; }
      if (!sent) { clearTimeout(timer); this.waiting.delete(id); resolve('hidden'); }
    });
  }

  /** The report in force may have changed (a report came, or she went out or came home): the control window gets it once. */
  publish(): void {
    const now = this.current(), key = JSON.stringify(now);
    if (key === this.pushed) return;
    this.pushed = key;
    try { this.ports.push(now); } catch { /* the page is told again with the next change */ }
  }

  dispose(): void { for (const { timer } of this.waiting.values()) clearTimeout(timer); this.waiting.clear(); }
}

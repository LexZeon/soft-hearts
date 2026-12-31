/**
 * What her stage tells the soft layer's settings page, and 「试一下」 back (docs/claude/2026-12-01-deform-page.md; shared/stage/deform-page.ts
 * says what crosses). One small object per stage (the small window's, full-screen's), asked once per frame and doing nothing most of them.
 *  - It reports when what it says changed, and once in a while when it did not (the page may have come and gone). The host answers each report
 *    with whether a page asked lately; only then does it ask the figure to look at its model for the soft layer (a small cost, once per model),
 *    so a model nobody asks about costs nothing, and it reports faster while somebody looks.
 *  - A 「试一下」 is done by the figure (`trySoft`), and the answer goes back at once, in a report. It touches nothing else: no event, no reward,
 *    no touch row, no memory; the figure's own tryOut is the lab's demo mouth too (a spring of its own, no hand).
 *  - Every number it sends is rounded, so a frame's own noise is not a change.
 */
import type { DeformToolStatus } from '../../../shared/stage/deform-settings';
import type { SoftReport, SoftTry, SoftTryTool } from '../../../shared/stage/deform-page';

/** What a figure says of its soft layer. */
export interface SoftSnapshot { readonly looked: boolean; readonly supported: boolean; readonly status: readonly DeformToolStatus[] }
export interface SoftReportFigure {
  /** Looks at the model once for the soft layer (nothing is attached or drawn); asking again costs nothing. */
  lookSoft(): void;
  softReport(): SoftSnapshot;
  trySoft(tool: SoftTryTool, side: 1 | -1): boolean;
}

/** Between two looks: nobody asks, and somebody does (ms); and the longest a same report is not repeated. */
export const SOFT_REPORT_MS = Object.freeze({ idle: 3_000, watched: 1_000, repeat: 20_000 });
/** A frame's cost is told in steps of this (ms): below it is noise. */
const MS_STEP = 0.05;
const quantize = (ms: number): number => Math.round(Math.round(ms / MS_STEP) * MS_STEP * 100) / 100;

export class SoftReporter {
  private send: ((report: SoftReport) => Promise<boolean>) | null = null;
  private watched = false;
  private lastKey = '';
  private lastAt = -Infinity;
  private lastSent = -Infinity;
  /** The scene counter (SoftReport.scene) and what it was counted from: the figure that is drawn and who she is. */
  private scene = 0;
  private seenFigure: SoftReportFigure | null = null;
  private seenWho = '';
  constructor(private readonly where: 'window' | 'unbound', private readonly now: () => number = () => performance.now()) {}

  /** The way to the host; without one (the control window's preview, a test) nothing is ever sent. */
  connect(send: ((report: SoftReport) => Promise<boolean>) | null): void { this.send = send; }
  /** The host's last word: a page asked lately. */
  get watching(): boolean { return this.watched; }

  /** A scene is another figure, or the same figure under another character (two characters can share a model). A new scene is told at once, not at the next look. */
  private sceneOf(figure: SoftReportFigure | null, who: string): number {
    if (figure !== this.seenFigure || who !== this.seenWho) { this.seenFigure = figure; this.seenWho = who; this.scene++; this.lastAt = -Infinity; }
    return this.scene;
  }

  /** Once per frame, with the figure that is drawn (null: none) and who she is now (only compared here, never sent). */
  tick(figure: SoftReportFigure | null, who = ''): void {
    if (!this.send) return;
    const at = this.now(), scene = this.sceneOf(figure, who);
    if (at - this.lastAt < (this.watched ? SOFT_REPORT_MS.watched : SOFT_REPORT_MS.idle)) return;
    this.lastAt = at;
    this.push(figure, at, scene);
  }

  /** 「试一下」: the figure does it by itself once and the answer goes back at once. */
  answer(request: SoftTry, figure: SoftReportFigure | null, who = ''): void {
    let ok = false;
    try { ok = !!figure && figure.trySoft(request.tool, request.side === -1 ? -1 : 1); } catch { ok = false; }
    if (!this.send) return;
    this.push(figure, this.now(), this.sceneOf(figure, who), { id: request.id, ok });
  }

  private push(figure: SoftReportFigure | null, at: number, scene: number, answer?: { id: string; ok: boolean }): void {
    if (!this.send) return;
    if (figure && this.watched) { try { figure.lookSoft(); } catch { /* the page says "checking" until it works */ } }
    let snapshot: SoftSnapshot | null = null;
    try { snapshot = figure ? figure.softReport() : null; } catch { snapshot = null; }
    const looked = snapshot?.looked === true;
    const report: SoftReport = { model: !!figure, looked, supported: looked && snapshot!.supported, where: this.where, scene,
      status: looked ? snapshot!.status.map(entry => ({ tool: entry.tool, usable: entry.usable, reason: entry.reason, ms: quantize(entry.ms) })) : [],
      ...(answer ? { answer } : {}) };
    const key = JSON.stringify({ ...report, answer: undefined });
    if (!answer && key === this.lastKey && at - this.lastSent < SOFT_REPORT_MS.repeat) return;
    this.lastKey = key; this.lastSent = at;
    // A frame never fails because of this: a port that throws, or a host that is not there now, is the same as no answer (the next report tries again).
    try { Promise.resolve(this.send(report)).then(watching => { this.watched = watching === true; }, () => { this.watched = false; }); } catch { this.watched = false; }
  }
}

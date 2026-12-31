/**
 * Whose click was the last one, over every page on stage (C-763/T-2023). Each one's page sees only the clicks on her: going 1 → 2 → 1 quickly,
 * the first page takes the third click for the second half of a double click, and the box stayed with 2. So a page says "again" instead of
 * swallowing it, and here, where all clicks arrive in their order, it is dropped only when nobody else was clicked in between.
 */
import type { UnboundTouchReport } from '../../../shared/unbound/typing';

export class LastClicked {
  private who: string | null = null;
  /** True when this report counts as a click (a press, a right click) on `who`. */
  counts(who: string, report: Pick<UnboundTouchReport, 'again'>): boolean {
    const same = this.who === who;
    this.who = who;
    return report.again !== true || !same;
  }
}

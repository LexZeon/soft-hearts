// no-pet-ok-file: names the existing element ids of the small window (pet-screen-sharing, ub-more, ...), which keep their old names
/**
 * I-259 step 6 (docs/claude/2026-11-28-i259-round2.md; plan section 2 moment 7 and 9.2 option A, chosen by the owner): when the senses
 * strip cannot fit its keys in the window's width, the less important ones fold into 「更多」, by the registry's `order` (a bigger number
 * is less important: the microphone-less strip is camera 1, screen 2, watch together 3, listen together 4). Rules:
 *   - a sense that is on never folds away (I-161: what is on stays where it can be seen);
 *   - 「更多」 itself never folds: it is where they go;
 *   - the keys are the same buttons, moved: ids, switches and tooltips travel with them; the ▾ beside the screen key travels with it;
 *   - the numbers are measured from the stylesheet's key sizes, not guessed per window: the 380 px breakpoint of pet.css makes the keys smaller
 *     (27 instead of 29), and that is where the sums change.
 * The decisions are pure (chooseFolded, stripNeeds); the DOM part (NarrowFold) only moves the buttons and never switches anything.
 */
import { uiText } from '../../foundation/ui-language';
import { CONTROLS, controlsIn, type ControlEntry } from './registry';

/** The pet.css breakpoint the strip's key sizes follow. */
export const NARROW_BREAKPOINT = 380;
/** Left and right room the strip keeps from the window's edges (the toolbar's right inset 8 and a left margin of 12, as the talk bar's). */
export const STRIP_MARGIN = 20;

export interface Metrics { key: number; gap: number; caret: number; pad: number }
export function metricsFor(viewport: number): Metrics {
  return viewport <= NARROW_BREAKPOINT ? { key: 27, gap: 2, caret: 13, pad: 10 } : { key: 29, gap: 4, caret: 13, pad: 10 };
}

export interface StripKey { id: string; /** Registry order: bigger folds first. */ importance: number; on: boolean; hasCaret: boolean }

/** The width the strip needs with these keys and 「更多」. */
export function stripNeeds(keys: readonly Pick<StripKey, 'hasCaret'>[], metrics: Metrics): number {
  const items = keys.length + 1 + keys.filter(key => key.hasCaret).length; // the keys, their ▾, and 「更多」
  return metrics.pad + (keys.length + 1) * metrics.key + keys.filter(key => key.hasCaret).length * metrics.caret + Math.max(0, items - 1) * metrics.gap;
}

/** The ids to fold into 「更多」 so the rest fits `available`: the least important sense that is off first, never one that is on. */
export function chooseFolded(keys: readonly StripKey[], available: number, metrics: Metrics): string[] {
  const kept = [...keys];
  const folded: string[] = [];
  const order = [...keys].filter(key => !key.on).sort((a, b) => b.importance - a.importance);
  for (const key of order) {
    if (stripNeeds(kept, metrics) <= available) break;
    kept.splice(kept.indexOf(key), 1); folded.push(key.id);
  }
  return folded;
}

/** The buttons of the strip that may fold: the senses (each ▾ goes with its control), without 「更多」. */
export const FOLDABLE: readonly ControlEntry[] = Object.freeze(controlsIn('senses').filter(entry => !entry.attachedTo && entry.id !== 'ub-more'));

export interface NarrowFoldPorts {
  doc: Pick<Document, 'getElementById' | 'createElement'>;
  /** The window's width (CSS px). */
  viewport(): number;
  /** While the 「更多」 panel is open the keys stay where they are (they would jump under the pointer); they settle when it closes. */
  moreOpen(): boolean;
  /** Called at the end of every layout that ran (not while 「更多」 is open): the talk bar's own layout and its placeholder. */
  after?(): void;
}

export class NarrowFold {
  private foldedNow: string[] = [];
  private pending = false;
  constructor(private readonly ports: NarrowFoldPorts) {}
  get folded(): readonly string[] { return this.foldedNow; }

  /** Looks at the width and at which senses are on, and moves buttons if the answer changed. Returns the folded ids. */
  layout(): readonly string[] {
    if (this.ports.moreOpen()) { this.pending = true; return this.foldedNow; }
    this.pending = false;
    const result = this.layoutStrip();
    this.ports.after?.(); // round 3: the talk bar (narrow-bar.ts) settles in the same pass, with the same rule about the panel being open
    return result;
  }

  private layoutStrip(): readonly string[] {
    const doc = this.ports.doc;
    const keys: StripKey[] = FOLDABLE.map(entry => ({
      id: entry.id, importance: entry.order, on: doc.getElementById(entry.id)?.getAttribute('aria-pressed') === 'true', hasCaret: CONTROLS.some(other => other.attachedTo === entry.id),
    }));
    const viewport = this.ports.viewport();
    if (!(viewport > 0)) return this.foldedNow; // a window that cannot say how wide it is: leave the strip alone
    const next = chooseFolded(keys, viewport - STRIP_MARGIN, metricsFor(viewport));
    if (next.length === this.foldedNow.length && next.every(id => this.foldedNow.includes(id))) return this.foldedNow;
    this.apply(next);
    return this.foldedNow;
  }
  /** Call when the 「更多」 panel closes: a layout that waited for it happens now. */
  moreClosed(): void { if (this.pending) this.layout(); }

  private apply(next: string[]): void {
    const doc = this.ports.doc, strip = doc.getElementById('ub-sense-bar'), panel = doc.getElementById('ub-more-panel');
    if (!strip || !panel) return;
    this.foldedNow = next;
    // Back to the strip first, in the registry's order, then the folded ones into the panel (before 「收起这排按钮」).
    for (const entry of controlsIn('senses')) {
      const parent = entry.attachedTo ?? entry.id;
      if (next.includes(parent)) continue;
      const element = doc.getElementById(entry.id);
      if (!element) continue;
      element.querySelector('.ub-more-label')?.remove();
      strip.append(element);
    }
    for (const pair of [...panel.querySelectorAll('.ub-more-pair')]) if (!pair.firstElementChild) pair.remove();
    const anchor = doc.getElementById('ub-fold-all');
    for (const id of next) {
      const entry = FOLDABLE.find(row => row.id === id)!, button = doc.getElementById(id)!;
      if (!button.querySelector('.ub-more-label')) {
        const label = doc.createElement('span'); label.className = 'ub-more-label'; label.textContent = uiText(entry.moreLabel ?? entry.aria); button.append(label);
      }
      const carets = CONTROLS.filter(other => other.attachedTo === id).map(other => doc.getElementById(other.id)!).filter(Boolean);
      let cell: HTMLElement = button;
      if (carets.length) {
        cell = doc.createElement('span'); cell.className = 'ub-more-pair'; cell.append(button, ...carets);
      }
      if (anchor) anchor.before(cell); else panel.append(cell);
    }
  }
}

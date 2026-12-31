// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
/**
 * I-259 step 2 (docs/claude/2026-11-28-i259-round1.md): which senses are on, shown at the top right. The buttons themselves (camera,
 * screen, watching together, listening, and the microphone inside 「更多」) keep their switches and their look (companion-toolbar.ts
 * writes every button's aria-pressed from one state); this reads that, and
 *   - draws a small "on" icon for each sense that is on, in a strip that shows while the bar itself does not (not clickable: pointer
 *     events are off, so click-through passes it by), I-161: what is on stays visible;
 *     A button that is not pressed may still have part of it on (`data-live`: 一起看's dialogue without the screen): its icon stays too;
 *   - tells the 「更多」 button when a sense inside it is on (a dot on it).
 * The decisions are pure functions of the registry (registry.ts), so they are tested without a window.
 */
import { icon } from '../../foundation/icons';
import { uiMarkup, uiText } from '../../foundation/ui-language';
import { CONTROLS, SENSING_CONTROLS, type ControlEntry } from './registry';

/** Which of the registered senses are on; `read(id)` is the button's own state (true only for an explicit on). */
export type SenseStates = Readonly<Record<string, boolean>>;

export function readSenseStates(read: (id: string) => boolean): SenseStates {
  const states: Record<string, boolean> = {};
  for (const entry of SENSING_CONTROLS) states[entry.id] = read(entry.id) === true;
  return states;
}

/** The small icons to keep while the bar is not showing: every sense that is on, in the order of the bar (then the ones inside 「更多」). */
export function senseDotRows(states: SenseStates): ControlEntry[] {
  const rank = (entry: ControlEntry) => (entry.zone === 'senses' ? 0 : 1) * 1000 + entry.order;
  return SENSING_CONTROLS.filter(entry => entry.keepIcon && states[entry.id] === true).sort((a, b) => rank(a) - rank(b));
}

/** A sense that lives inside 「更多」 is on: the 「更多」 button carries a dot, so nothing on is out of sight. */
export function moreHoldsLiveSense(states: SenseStates): boolean {
  return SENSING_CONTROLS.some(entry => entry.zone === 'more' && states[entry.id] === true);
}

/** The markup of the small icons (the accessible names say what is on; the icons are not buttons). */
export function senseDotsMarkup(states: SenseStates): string {
  return senseDotRows(states).map(entry => `<span class="ub-sense-dot-icon" role="img" data-sense="${entry.id}" aria-label="${uiText('{0}：开着', uiText(entry.aria))}">${icon(entry.icon ?? 'eye')}</span>`).join('');
}

export interface SenseStripDom {
  getElementById(id: string): { getAttribute(name: string): string | null; setAttribute(name: string, value: string): void; removeAttribute(name: string): void; innerHTML: string } | null;
}

/** Writes the strip and the 「更多」 dot from the buttons' current state. Returns what it drew (for tests). */
export function refreshSenseStrip(doc: SenseStripDom): SenseStates {
  const states = readSenseStates(id => { const button = doc.getElementById(id); return button?.getAttribute('aria-pressed') === 'true' || button?.getAttribute('data-live') === 'true'; });
  const strip = doc.getElementById('ub-sense-dots');
  const markup = uiMarkup(senseDotsMarkup(states));
  if (strip && strip.innerHTML !== markup) strip.innerHTML = markup;
  const more = doc.getElementById('ub-more');
  if (more) {
    if (moreHoldsLiveSense(states)) more.setAttribute('data-live', 'true'); else more.removeAttribute('data-live');
  }
  return states;
}

/** Follows every change of a sense button (the toolbar sets aria-pressed in one place): the strip is redrawn from what they say now. */
export function followSenseButtons(doc: SenseStripDom & { querySelectorAll?(selector: string): ArrayLike<Element> }): () => void {
  refreshSenseStrip(doc);
  const ids = CONTROLS.filter(entry => entry.sensing).map(entry => entry.id);
  if (typeof MutationObserver !== 'function') return () => {};
  const observer = new MutationObserver(() => refreshSenseStrip(doc));
  for (const id of ids) {
    const element = (doc as unknown as Document).getElementById(id);
    if (element) observer.observe(element, { attributes: true, attributeFilter: ['aria-pressed', 'data-live'] });
  }
  return () => observer.disconnect();
}

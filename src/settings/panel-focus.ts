// I-264 part B: opening one section of the control window puts the rest of that old panel away (a class, never the `hidden` attribute, which the
// panels use for their own reasons), so a page shows one thing at a time. Written against a few DOM members only so it runs on a small stand-in in tests.
import type { PanelSection } from './panel-registry';

export const PANEL_OFF_CLASS = 'panel-off';

export interface FocusElement {
  readonly children: ArrayLike<FocusElement>;
  readonly parentElement: FocusElement | null;
  readonly classList: { add(name: string): void; remove(name: string): void };
}
export interface FocusWorld {
  byId(id: string): FocusElement | null;
  /** Everything currently put away, in any panel. */
  away(): Iterable<FocusElement>;
}

const contains = (outer: FocusElement, inner: FocusElement): boolean => { for (let node: FocusElement | null = inner; node; node = node.parentElement) if (node === outer) return true; return false; };

/**
 * Show only `entry` inside `panel`: its own elements, the chain of parents that lead to them, and nothing beside. An element another section
 * owns that sits inside one of this section's elements (the voice controls inside the character cards) is put away too.
 * Returns how many elements it put away; a section none of whose elements exists puts nothing away (the whole panel shows rather than nothing).
 */
export function focusSection(world: FocusWorld, panel: FocusElement, entry: PanelSection, all: readonly PanelSection[]): number {
  for (const item of [...world.away()]) item.classList.remove(PANEL_OFF_CLASS);
  if (entry.whole) return 0;
  const shown = entry.show.map(id => world.byId(id)).filter((node): node is FocusElement => !!node && contains(panel, node) && node !== panel);
  if (!shown.length) return 0;
  const keep = new Set<FocusElement>(shown);
  const chain = new Set<FocusElement>([panel]);
  for (const node of shown) for (let up = node.parentElement; up && up !== panel; up = up.parentElement) { keep.add(up); chain.add(up); }
  let away = 0;
  for (const parent of chain) {
    for (let index = 0; index < parent.children.length; index++) {
      const child = parent.children[index];
      if (keep.has(child)) continue;
      child.classList.add(PANEL_OFF_CLASS); away++;
    }
  }
  const mine = new Set(entry.show);
  for (const other of all) {
    if (other === entry) continue;
    for (const id of other.show) {
      if (mine.has(id)) continue;
      const node = world.byId(id);
      if (node && shown.some(own => own !== node && contains(own, node)) && !shown.some(own => contains(node, own))) { node.classList.add(PANEL_OFF_CLASS); away++; }
    }
  }
  return away;
}

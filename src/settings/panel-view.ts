// I-264 part B: the sidebar (home and four pages), the strip of sections under the page's name, and the one-section-at-a-time view of the old panels.
// The registry (panel-registry.ts) decides what is on each page; the old navigation (ControlNavigation) stays the address book behind it.
import { uiText } from '../foundation/ui-language';
import { icon } from '../foundation/icons';
import type { ControlNavigationLocation } from './ControlNavigation';
import {
  PANEL_PAGES, PANEL_SECTIONS, pageById, sectionById, sectionForLegacyPage, sectionForLocation, sectionsOf, ownedIds, legacyLeaves,
  type PanelPageId, type PanelSection,
} from './panel-registry';
import { focusSection, type FocusElement } from './panel-focus';

const escape = (text: string) => text.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);

/** The sidebar's five entries. Click wiring is PanelView's. */
export function renderPanelNavigation(): string {
  const items = PANEL_PAGES.map(page => `<li><button type="button" class="nav-item panel-nav-item${page.id === 'home' ? ' active' : ''}" data-panel-page="${page.id}"${page.id === 'home' ? ' aria-current="page"' : ''}>${icon(page.glyph)}<span class="panel-nav-label">${escape(uiText(page.title))}</span></button></li>`);
  return `<nav id="panel-navigation" class="panel-navigation" aria-label="${escape(uiText('主导航'))}"><ul>${items.join('')}</ul></nav>`;
}

export interface PanelViewDeps {
  /** The old navigation: opens an old (page, target) address and calls back through `onLocation`. Null when no old leaf has that address. */
  navigate(tab: PanelSection['tab'], target: string): ControlNavigationLocation | null;
  /** Shows an address the old tree does not know (a section added only to the registry). */
  show(location: ControlNavigationLocation): void;
  /** The wiring's work when the window leaves a page for the home page (unsaved notice, previews stopped), then makes the home panel the visible one. */
  enterHome(): void;
  /** A control a location points at: the header menu opens when it is inside it. */
  reveal?(target: Element | null): void;
}

/** From this many sections a page lists them down the left of its content; fewer stay a single scrolling row of chips. */
export const STRIP_LIST_FROM = 7;
/** The pages that are about her body keep the whole preview; the others give the room to the content. */
const FULL_PREVIEW_PAGES: readonly PanelPageId[] = ['her'];
export type PanelViewListener = (page: PanelPageId, section: PanelSection | null) => void;

export class PanelView {
  page: PanelPageId = 'home';
  section: PanelSection | null = null;
  private readonly remembered = new Map<PanelPageId, string>();
  private readonly listeners = new Set<PanelViewListener>();
  private readonly cleanup: (() => void)[] = [];
  /** Where the window is now, null on the home page. */
  currentLocation: ControlNavigationLocation | null = null;

  constructor(private readonly doc: Document, private readonly deps: PanelViewDeps) {
    const sidebar = doc.getElementById('panel-navigation');
    const onSidebar = (event: Event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-panel-page]');
      if (button) this.openPage(button.dataset.panelPage as PanelPageId);
    };
    sidebar?.addEventListener('click', onSidebar);
    this.cleanup.push(() => sidebar?.removeEventListener('click', onSidebar));
    const strip = doc.getElementById('panel-sections');
    const onStrip = (event: Event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-panel-section]');
      if (!button) return;
      if (button.dataset.panelSection === 'home') this.showHome(); else this.openSection(button.dataset.panelSection!);
    };
    strip?.addEventListener('click', onStrip);
    const onVisible = () => { if (!doc.hidden && this.page === 'home') this.scrollHomeToTop(); }; // the window is shown again: the home page starts at its top
    doc.addEventListener('visibilitychange', onVisible);
    this.cleanup.push(() => doc.removeEventListener('visibilitychange', onVisible));
    this.cleanup.push(() => strip?.removeEventListener('click', onStrip));
    this.render();
  }

  onChange(listener: PanelViewListener): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  dispose(): void { for (const undo of this.cleanup.splice(0)) undo(); this.listeners.clear(); }

  /** A page of the sidebar: the section you were last on there, else its first. */
  openPage(id: PanelPageId): void {
    if (id === 'home') { this.showHome(); return; }
    const wanted = sectionById(this.remembered.get(id) ?? '');
    const choice = (wanted && this.shownInStrip(wanted) ? wanted : sectionsOf(id).find(entry => this.shownInStrip(entry)));
    if (choice) this.openSection(choice.id);
  }

  /** A section by id, on its first (or the given) target. */
  openSection(id: string, target?: string): void {
    const entry = sectionById(id);
    if (!entry) return;
    // The first one on show: a line kept hidden until it has something to say (the mood that started over) is not where a person is taken.
    const owned = ownedIds(entry), wanted = target ?? owned.find(id => !this.doc.getElementById(id)?.hidden) ?? owned[0] ?? entry.show[0] ?? '';
    const leaves = legacyLeaves();
    const known = leaves.some(leaf => leaf.page === entry.tab && leaf.target === wanted);
    if (!(known && this.deps.navigate(entry.tab, wanted))) this.deps.show({ page: entry.tab, target: wanted, leafId: '' });
    this.setUnfolded(entry, true); // a person opened it here; a take-me-there place only points at the button (I-163)
  }

  /** Press the button that unfolds the section when it is not already as wanted. The button keeps its own click behaviour. */
  private setUnfolded(entry: PanelSection | null, open: boolean): void {
    const button = entry?.unfolds ? this.doc.getElementById(entry.unfolds) : null;
    if (button && (button.getAttribute('aria-expanded') === 'true') !== open) button.click();
  }

  showHome(): void {
    this.deps.enterHome();
    this.setUnfolded(this.section, false);
    this.clearFocus();
    this.page = 'home'; this.section = null; this.currentLocation = null;
    this.title(pageById('home').title);
    this.render();
    this.scrollHomeToTop();
    this.emit();
  }

  /** The window opened `location` (by the sidebar, the search, a take-me-there place, the internal channel, a button elsewhere): frame it. */
  onLocation(location: ControlNavigationLocation): void {
    const entry = sectionForLocation(location.page, location.target) ?? sectionForLegacyPage(location.page) ?? null;
    if (this.section !== entry) this.setUnfolded(this.section, false);
    this.section = entry;
    this.currentLocation = { ...location };
    if (entry) {
      this.page = entry.page;
      this.remembered.set(entry.page, entry.id);
      const panel = this.doc.getElementById(`tab-${location.page}`);
      if (panel) focusSection(this.world(), panel as unknown as FocusElement, entry, PANEL_SECTIONS);
      this.title(pageById(entry.page).title);
      const place = this.doc.getElementById(location.target);
      for (let node = place?.parentElement; node; node = node.parentElement) if (node.tagName === 'DETAILS') (node as HTMLDetailsElement).open = true; // a folded group opens for what is asked for
      this.deps.reveal?.(place);
    } else this.clearFocus();
    this.render();
    this.emit();
  }

  /** Whether the strip shows a section now: not when the edition lacks it, and not while the panel itself keeps it hidden (the moving memory). */
  shownInStrip(entry: PanelSection): boolean {
    if (!entry.hideWhenEmpty) return true;
    const nodes = entry.show.map(id => this.doc.getElementById(id)).filter((node): node is HTMLElement => !!node);
    return nodes.length === 0 || nodes.some(node => !node.hidden && !node.classList.contains('hidden'));
  }

  private world() {
    const doc = this.doc;
    return {
      byId: (id: string) => doc.getElementById(id) as unknown as FocusElement | null,
      away: () => doc.querySelectorAll('.panel-off') as unknown as Iterable<FocusElement>,
    };
  }
  /** The home page opens with its first heading in view; focus never moves it (every focus() here and in the wiring passes preventScroll). */
  scrollHomeToTop(): void { const home = this.doc.getElementById('tab-home'); if (home) home.scrollTop = 0; }
  private clearFocus(): void { for (const node of [...this.doc.querySelectorAll('.panel-off')]) node.classList.remove('panel-off'); }
  private title(text: string): void { const heading = this.doc.getElementById('page-title'); if (heading) heading.textContent = uiText(text); }
  private emit(): void { for (const listener of [...this.listeners]) listener(this.page, this.section); }

  /** Sidebar highlight and the strip. */
  render(): void {
    for (const button of this.doc.querySelectorAll<HTMLElement>('[data-panel-page]')) {
      const current = button.dataset.panelPage === this.page;
      button.classList.toggle('active', current);
      if (current) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    const strip = this.doc.getElementById('panel-sections');
    if (!strip) return;
    const inHome = this.page === 'home';
    // The home page itself has no strip; the sections that belong to it (the assistant) show one with a way back.
    const entries = sectionsOf(this.page).filter(entry => this.shownInStrip(entry) || entry === this.section);
    strip.hidden = inHome && !this.section;
    // Seven or more sections: a list down the left (the strip, then the panel beside it); fewer: one row that scrolls sideways, never wrapping.
    const asList = entries.length >= STRIP_LIST_FROM;
    strip.dataset.layout = asList ? 'list' : 'row';
    this.doc.querySelector('.content-card')?.classList.toggle('strip-side', asList && !strip.hidden);
    this.doc.querySelector('.workspace')?.setAttribute('data-preview', FULL_PREVIEW_PAGES.includes(this.page) ? 'full' : 'narrow');
    const chips = entries.map(entry => `<button type="button" class="panel-chip${entry === this.section ? ' active' : ''}" data-panel-section="${escape(entry.id)}"${entry === this.section ? ' aria-current="true"' : ''}>${escape(uiText(entry.title))}</button>`);
    if (inHome) chips.unshift(`<button type="button" class="panel-chip panel-chip-back" data-panel-section="home">${escape(uiText('首页'))}</button>`);
    const held = strip.contains?.(this.doc.activeElement) ? (this.doc.activeElement as HTMLElement).dataset.panelSection : undefined; // drawn anew below: the focus stays on its chip
    strip.innerHTML = `<div class="panel-chips" role="group" aria-label="${escape(uiText(pageById(this.page).title))}">${chips.join('')}</div>`;
    if (held) strip.querySelector<HTMLElement>(`[data-panel-section="${held}"]`)?.focus({ preventScroll: true });
  }
}

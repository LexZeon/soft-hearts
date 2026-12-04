// I-264 part B (second pass): the control window's header shows 「显示桌宠」, 「让她出来」 and a 「…」 button; the rest of what used to crowd it
// (「一键恢复桌宠」, 「下次进来时再问我」, 「用户画像」, the input-and-sharing state, the model badge) lives in this small menu. Every button keeps its id and
// its own click behaviour: nothing here handles a click for them. Keyboard: Enter/Space on the 「…」 opens, Tab walks the items, Esc closes and gives the focus back.
export class HeaderMenu {
  private readonly toggle: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly cleanup: (() => void)[] = [];

  constructor(private readonly doc: Document) {
    this.toggle = doc.getElementById('top-more-toggle')!;
    this.menu = doc.getElementById('top-more-menu')!;
    if (!this.toggle || !this.menu) return;
    const onToggle = () => { if (this.isOpen) this.close(); else this.open(); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && this.isOpen) { event.stopPropagation(); this.close(true); } };
    const onOutside = (event: Event) => { if (this.isOpen && !(event.target as Node).parentElement?.closest('.top-more')) this.close(); };
    const onItem = (event: Event) => { if ((event.target as HTMLElement).closest('button:not(#unbound-ask-again)')) this.close(); }; // an item does its own work first (it is a button of its own), then the menu goes away
    this.menu.addEventListener('click', onItem);
    this.toggle.addEventListener('click', onToggle);
    doc.addEventListener('keydown', onKey, true);
    doc.addEventListener('pointerdown', onOutside, true);
    this.cleanup.push(() => { this.menu.removeEventListener('click', onItem); this.toggle.removeEventListener('click', onToggle); doc.removeEventListener('keydown', onKey, true); doc.removeEventListener('pointerdown', onOutside, true); });
    // 「让她出来」 is made next to 「一键恢复桌宠」 by src/unbound/unbound-entry-button.ts (which needs that anchor); it belongs in the header, so it is moved there when it appears.
    const headerAnchor = doc.querySelector('.top-more');
    const settle = () => {
      const entry = doc.getElementById('unbound-entry');
      if (entry && headerAnchor && entry.parentElement === this.menu) headerAnchor.insertAdjacentElement('beforebegin', entry);
    };
    const observer = new MutationObserver(settle);
    observer.observe(this.menu, { childList: true });
    this.cleanup.push(() => observer.disconnect());
    settle();
  }

  get isOpen(): boolean { return !!this.menu && !this.menu.hidden; }

  open(): void {
    if (!this.menu) return;
    this.menu.hidden = false;
    this.toggle.setAttribute('aria-expanded', 'true');
  }

  close(returnFocus = false): void {
    if (!this.menu) return;
    this.menu.hidden = true;
    this.toggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) this.toggle.focus({ preventScroll: true });
  }

  /** Something outside the menu asks for a control inside it (a take-me-there place on 「用户画像」): open the menu so it can be shown. */
  reveal(target: Element | null): void { if (target && this.menu.contains(target)) this.open(); }

  dispose(): void { for (const undo of this.cleanup.splice(0)) undo(); }
}

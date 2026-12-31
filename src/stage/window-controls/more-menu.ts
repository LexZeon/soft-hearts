/**
 * I-259 step 3: the 「更多」 panel. The ten less-used controls (the buttons themselves, moved here: they keep their switches, their look
 * and their tooltips) plus 「收起这排按钮」, in the order of the registry (registry.ts, zone `more`). This file only opens and closes it:
 * the 「更多」 button toggles it, Esc closes it, folding the interface closes it. Closing it only draws less (I-028): nothing it holds is
 * switched. The first item, 拖动, is held down to drag the window and the panel stays open while it is held (user: "按住它拖", question 6).
 */
export interface MoreMenuDom {
  panel: { hidden: boolean };
  button: { setAttribute(name: string, value: string): void };
}

export class MoreMenu {
  private openNow = false;
  constructor(private readonly dom: MoreMenuDom, private readonly hooks: { opened?(): void; closed?(): void; /** Before it is hidden; returns what to do after. */ closing?(): () => void } = {}) {
    this.paint();
  }
  get isOpen(): boolean { return this.openNow; }
  toggle(): void { if (this.openNow) this.close(); else this.open(); }
  open(): void { if (this.openNow) return; this.openNow = true; this.paint(); this.hooks.opened?.(); }
  close(): void { if (!this.openNow) return; this.openNow = false; const after = this.hooks.closing?.(); this.paint(); after?.(); this.hooks.closed?.(); }
  /** Esc: closes the panel when it is open and says so (the caller then does nothing else with this key). */
  escape(): boolean { if (!this.openNow) return false; this.close(); return true; }
  private paint(): void {
    this.dom.panel.hidden = !this.openNow;
    this.dom.button.setAttribute('aria-expanded', String(this.openNow));
  }
}

/** An Esc keydown goes to the menu first; when it closed the panel the event is used up. */
export function escapeClosesMore(menu: Pick<MoreMenu, 'escape'>, event: Pick<KeyboardEvent, 'key' | 'preventDefault'>): boolean {
  if (event.key !== 'Escape' || !menu.escape()) return false;
  event.preventDefault();
  return true;
}

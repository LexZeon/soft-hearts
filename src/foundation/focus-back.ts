/**
 * Where the focus goes when something that held it is taken away (a card, a panel, a menu). One rule, here only:
 *   - only when the focus was inside what goes; a focus the user has elsewhere is never taken;
 *   - back to the button that opened it (`opener`); when that one is out of sight, to 「更多」, the settings section in view, or the talk box.
 * The other half, the focus a page takes when it opens, is focus-opened.ts.
 *
 * Call it before taking the thing away (hiding it, removing it, disabling what has the focus) and call what it returns afterwards.
 */
export const FOCUS_HOMES: readonly string[] = ['#ub-more', '[data-panel-section][aria-current="true"]', '#top-more-toggle', '#chat-input'];

/** Drawn, visible and able to take the focus. */
function inSight(element: HTMLElement): boolean {
  if (element.isConnected === false || (element as HTMLButtonElement).disabled) return false;
  if (typeof element.getClientRects !== 'function') return true;
  if (!element.getClientRects().length) return false;
  return element.ownerDocument?.defaultView?.getComputedStyle(element).visibility !== 'hidden';
}

export function focusBack(leaving: Node | null | undefined, opener?: HTMLElement | null): () => void {
  const doc = leaving?.ownerDocument;
  const at = doc?.activeElement;
  if (!leaving || !doc || !at || at === doc.body || typeof leaving.contains !== 'function' || !leaving.contains(at)) return () => {};
  return () => {
    const now = doc.activeElement;
    if (now && now !== doc.body && !leaving.contains(now)) return; // somebody (the user, or what opened next) has put it elsewhere
    focusBackTo(doc, opener, leaving);
  };
}

/** The first of these that can be seen takes the focus: the opener, else one of FOCUS_HOMES. For a dialog the browser has already closed. */
export function focusBackTo(doc: Document, opener?: HTMLElement | null, gone?: Node): void {
  for (const home of [opener, ...FOCUS_HOMES.map(selector => doc.querySelector?.<HTMLElement>(selector))]) {
    if (home && !gone?.contains(home) && inSight(home)) { home.focus({ preventScroll: true }); return; }
  }
}

/**
 * A window made smaller lays its page out again, and the control the keyboard is on can end up past the edge: its ring is nowhere to be seen and
 * the next Tab goes on from there (T-2060, docs/claude/2026-12-27-card-now-focus.md). After a resize that one is brought back in sight, the way
 * the browser itself does on Tab. The focus never moves, and one the mouse put there (no ring) is left alone.
 */
export function keepFocusInView(win: Window): void {
  let waiting = false;
  win.addEventListener('resize', () => {
    if (waiting) return;
    waiting = true;
    win.requestAnimationFrame(() => {
      waiting = false;
      const at = win.document.activeElement as (HTMLElement & { scrollIntoViewIfNeeded?(center?: boolean): void }) | null;
      if (!at || at === win.document.body || !at.matches(':focus-visible')) return;
      at.scrollIntoViewIfNeeded?.(true); // Chromium's own; does nothing for what is in sight already
    });
  });
}

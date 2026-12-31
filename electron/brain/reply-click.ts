/**
 * The reply bubble page's side of the click that shows the whole reply (docs/claude/2026-12-21-long-reply-pace.md). The window is
 * click-through; while there is something to show, the host forwards mouse moves, this page says when the pointer is on the bubble
 * itself (not the empty room around it), and only then does the host let a click land. No label: the hand cursor and a darker edge.
 */
interface ClickPage {
  document: Document;
  window: Window;
  /** The pointer came onto or left the bubble. */
  over(on: boolean): void;
  /** The bubble was clicked. */
  open(): void;
}

export function wireReplyClick(page: ClickPage): { set(catching: boolean): void } {
  let catching = false, over = false;
  const root = () => page.document.documentElement;
  const onBubble = (event: { clientX: number; clientY: number }) => {
    const rect = page.document.getElementById('reply-body')?.getBoundingClientRect();
    return !!rect && rect.width > 0 && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  };
  const point = (next: boolean) => {
    if (next === over) return;
    over = next; root().classList.toggle('reply-over', over); page.over(over);
  };
  page.window.addEventListener('mousemove', event => { if (catching) point(onBubble(event)); });
  page.window.addEventListener('mouseout', event => { if (!event.relatedTarget) point(false); }); // the pointer left the window
  page.window.addEventListener('click', event => { if (catching && event.button === 0 && onBubble(event)) page.open(); });
  return {
    set(next) {
      catching = next;
      page.document.documentElement?.classList.toggle('reply-catch', next);
      if (!next && over) { over = false; root().classList.remove('reply-over'); } // the host forgot it too
    },
  };
}

/**
 * I-117 in the control window (keepAboveComposer): the card never covers the chat box or the send button (docs/claude/2026-12-26-help-card-layout.md). Where the
 * composer is on screen under the card, the card ends above it (its middle scrolls, safety-card.css); on a page without one it is as tall as
 * the window. Returns the way to stop watching, for when the card goes.
 */
const GAP = 8;
/** A composer grown very tall (attachments, the call's devices) does not squeeze the card below this: the first number stays readable. */
const LEAST = 220;

/**
 * Her small window: how high the card's top is over where it begins, for the window's notices (window-panels.css, .toast), which come up over the
 * card, not behind it. Where the card itself begins is the stylesheet's: above what a call has to say (--ub-hint-h).
 */
export function tellCardHeight(doc: Document, card: HTMLElement): () => void {
  if (typeof ResizeObserver !== 'function') return () => {};
  const tell = (px: number): void => doc.body.style.setProperty('--safety-card-h', `${px}px`);
  const sizes = new ResizeObserver(() => tell(Math.ceil(card.getBoundingClientRect().height) + GAP));
  sizes.observe(card);
  return () => { sizes.disconnect(); tell(0); };
}

export function keepAboveComposer(doc: Document, card: HTMLElement): () => void {
  const composers = [...doc.querySelectorAll<HTMLElement>('.composer-wrap')], view = doc.defaultView; // the chat's, and the Claude tasks page's
  if (!composers.length || !view) return () => {};
  const fit = (): void => {
    card.style.maxHeight = '';
    const box = card.getBoundingClientRect();
    const tops = composers.map(composer => composer.getBoundingClientRect())
      .filter(under => under.height && under.right > box.left && under.left < box.right).map(under => under.top); // not another page's, not beside it
    if (tops.length) card.style.maxHeight = `${Math.max(LEAST, Math.floor(Math.min(...tops) - box.top - GAP))}px`; // the stylesheet's own limit still holds below this
  };
  const sizes = new ResizeObserver(fit); // a composer: shown, hidden, grown
  for (const composer of composers) sizes.observe(composer);
  view.addEventListener('resize', fit); // or only moved, with the window
  fit();
  return () => { sizes.disconnect(); view.removeEventListener('resize', fit); };
}

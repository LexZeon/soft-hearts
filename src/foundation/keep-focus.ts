/**
 * A panel that draws itself again after a change (or greys the control while it saves) drops the focus to the page, so a keyboard user
 * loses the switch they just pressed, and with it their place. This gives it back to the same control, brought fully into view.
 * One watcher for the whole window: it covers every panel, present and later (docs/claude/2026-12-26-small-after-package.md).
 * Only controls that change a value are followed: a button that takes the place of another (a delete, a confirm) must not be handed
 * the focus, or the next press would act on something nobody chose.
 */
const FOLLOWED = 'input[type="checkbox"], input[type="radio"], input[type="range"], select';

interface Place { element: HTMLElement; home: string; selector: string; label: string | null; index: number }

function placeOf(element: HTMLElement): Place | null {
  if (!element.matches?.(FOLLOWED)) return null;
  const home = element.parentElement?.closest<HTMLElement>('[id]');
  if (!home) return null;
  const type = element.getAttribute('type');
  const selector = element.id ? `#${element.id}` : element.tagName.toLowerCase() + (type ? `[type="${type}"]` : '');
  return { element, home: home.id, selector, label: element.getAttribute('aria-label'), index: [...home.querySelectorAll(selector)].indexOf(element) };
}

export function keepFocus(doc: Document): () => void {
  const Observer = doc.defaultView?.MutationObserver;
  if (!Observer || !doc.body) return () => {};
  let place: Place | null = null;
  const forget = () => { place = null; };
  // Focus put on anything else, by keyboard or by the program, ends it: they are somewhere else by now.
  const remember = (event: Event) => { place = placeOf(event.target as HTMLElement); };
  const restore = () => {
    if (!place) return;
    const { element, home, selector, label, index } = place;
    const lost = !element.isConnected || (element as HTMLInputElement).disabled;
    if (!lost) return;
    const same = doc.getElementById(home)?.querySelectorAll<HTMLInputElement>(selector)[index];
    if (!same || same.disabled || same.getAttribute('aria-label') !== label) return; // still saving, or not there: the next change tries again
    place = { ...place, element: same };
    same.focus({ preventScroll: true });
    same.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const observer = new Observer(restore);
  observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  doc.addEventListener('focusin', remember, true);
  doc.addEventListener('pointerdown', forget, true);
  return () => { observer.disconnect(); doc.removeEventListener('focusin', remember, true); doc.removeEventListener('pointerdown', forget, true); place = null; };
}

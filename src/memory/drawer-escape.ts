/**
 * Esc closes the open profile drawer: from inside it, and from anywhere else in the window (it is opened from a list or a toolbar,
 * and the focus stays there). Not when something else already used the key, and not under an open dialog, which Esc closes first.
 * The result takes both listeners off.
 */
export function closeDrawerOnEscape(panel: HTMLElement, opened: () => boolean, close: () => void): () => void {
  const doc = panel.ownerDocument;
  const inside = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); close(); }
  };
  const elsewhere = (event: KeyboardEvent) => {
    if (!event.defaultPrevented && opened() && !doc.querySelector?.('dialog[open]')) inside(event);
  };
  panel.addEventListener('keydown', inside);
  doc.addEventListener?.('keydown', elsewhere);
  return () => { panel.removeEventListener('keydown', inside); doc.removeEventListener?.('keydown', elsewhere); };
}

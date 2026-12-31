// Keeping what is already on screen (2026-12-26, 9-a11y): a list that is rebuilt on every change is read again from the top by a
// screen reader, and the keyboard's place goes with the old node. Here a child is made once per key and kept while what it shows is
// the same; only the ones that differ are added or taken out, and the others are never moved.

/** A child of `parent` under `key`: the one made last time when `sig` is unchanged, else a new one from `build`. */
export function keyedChildren() {
  const made = new WeakMap<HTMLElement, Map<string, { node: HTMLElement; sig: string }>>();
  return (parent: HTMLElement, key: string, sig: string, build: () => HTMLElement): HTMLElement => {
    let children = made.get(parent);
    if (!children) made.set(parent, children = new Map());
    const had = children.get(key);
    if (had && had.sig === sig) return had.node;
    const node = build();
    children.set(key, { node, sig });
    return node;
  };
}

/** Make `parent`'s element children exactly `nodes`, in that order, without detaching one that stays. */
export function placeChildren(parent: HTMLElement, nodes: readonly HTMLElement[]): void {
  const wanted = new Set<Element>(nodes);
  for (const child of Array.from(parent.children)) if (!wanted.has(child)) child.remove();
  nodes.forEach((node, index) => { if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] ?? null); });
}

/** Show `text` in a box that only this writes: words that only grew are appended, so only the new ones count as added. */
export function writeText(box: HTMLElement, text: string): void {
  const had = written.get(box) ?? '';
  if (text === had) return;
  if (text.startsWith(had)) box.append(text.slice(had.length));
  else box.textContent = text;
  written.set(box, text);
}
const written = new WeakMap<HTMLElement, string>();

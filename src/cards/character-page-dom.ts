/** The character page's small DOM parts, shared by the page (./CharacterPage) and the panels split off it. */

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export interface Tile {
  root: HTMLElement;
  status: HTMLOutputElement;
  menu: HTMLElement;
  confirm: HTMLElement;
  /** I-144: the delete question's first line (it names how many days the bin keeps it). */
  confirmText: HTMLElement;
  forget: HTMLInputElement;
  /** C3: "用角色卡文件更新" waiting for the user's OK on this tile. */
  update: HTMLElement;
  updateLines: HTMLElement;
  buttons: Map<string, HTMLButtonElement>;
}

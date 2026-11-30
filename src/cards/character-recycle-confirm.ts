// The 回收站's 「永久删除」 confirmation on the character page, split out of CharacterPage.ts (it had reached its size ceiling). 2026-11-26 sweep
// (docs/claude/2026-11-26-sweep-data-loss.md, item 3): a real second step like deleting a character: the first press opens this row below the
// entry (取消 / 确认); the pressed button stays where it was and does nothing more, so a quick double click never deletes.
import { uiText } from '../foundation/ui-language';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** The row under an entry being deleted for good: the question, 取消 and 确认永久删除. */
export function foreverConfirmRow(options: { busy: boolean; cancel(): void; confirm(): void }): HTMLElement {
  const row = element('div', 'character-tile-confirm'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', uiText('确认永久删除'));
  const cancel = element('button', 'subtle', uiText('取消')); cancel.type = 'button'; cancel.dataset.recycle = 'cancel-delete-for-good'; cancel.disabled = options.busy;
  cancel.onclick = () => options.cancel();
  const sure = element('button', 'danger', uiText('确认永久删除（不能撤回）')); sure.type = 'button'; sure.dataset.recycle = 'confirm-delete-for-good'; sure.disabled = options.busy;
  sure.onclick = () => options.confirm();
  const actions = element('div', 'character-tile-confirm-actions'); actions.append(cancel, sure);
  row.append(element('p', '', uiText('永久删除这一项？删了就再也找不回来了。')), actions);
  return row;
}

/** The recycle bin tile's button says what pressing it does now: open the bin, or close it again. */
export function recycleToggleLabel(open: boolean): string {
  return uiText(open ? '收起回收站' : '打开回收站');
}

// The 回收站's 「永久删除」 confirmation on the character page, split out of CharacterPage.ts (it had reached its size ceiling). 2026-11-26 sweep
// (docs/claude/2026-11-26-sweep-data-loss.md, item 3): a real second step like deleting a character: the first press opens this row below the
// entry (取消 / 确认); the pressed button stays where it was and does nothing more, so a quick double click never deletes.
import { uiTemplate, uiText } from '../foundation/ui-language';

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

const olderThan = (entries: readonly { id: string; deletedAt: number }[], days: number, at: number) => entries.filter(entry => entry.deletedAt + days * 86_400_000 < at).map(entry => entry.id);

/** The question still to show: null once it has nothing left to ask (the days were changed elsewhere, or nothing that old is left). */
export function stillAsking<T extends { days: number }>(asking: T | null, days: number, entries: readonly { id: string; deletedAt: number }[], at: number): T | null {
  return asking && asking.days < days && olderThan(entries, asking.days, at).length ? asking : null;
}

/**
 * The recycle bin's days (docs/claude/2026-12-25-kept-memory.md). Shortening deletes nothing: what is in the bin keeps its date. When some of it
 * is already older than the new number, the page says how many first, with a box (off) that deletes just those for good.
 */
export function retentionRows(options: {
  days: number; entries: readonly { id: string; deletedAt: number }[]; busy: boolean; at: number;
  asking: { days: number; now: boolean } | null;
  ask(next: { days: number; now: boolean } | null): void;
  apply(days: number, now: string[]): void;
}): HTMLElement[] {
  const asking = stillAsking(options.asking, options.days, options.entries, options.at);
  const older = (days: number) => olderThan(options.entries, days, options.at);
  const days = element('label', 'character-recycle-days'), input = element('input');
  input.type = 'number'; input.min = '1'; input.max = '30'; input.step = '1'; input.value = String(asking?.days ?? options.days); input.dataset.recycle = 'days';
  input.disabled = options.busy;
  input.onchange = () => {
    const value = Number(input.value);
    if (!Number.isInteger(value) || value < 1 || value > 30) options.ask(null);
    else if (value < options.days && older(value).length) options.ask({ days: value, now: false });
    else { options.ask(null); if (value !== options.days) options.apply(value, []); }
  };
  days.append(element('span', '', uiText('删掉的东西在回收站里留')), input, element('span', '', uiText('天，到期才真正删除。')));
  if (!asking) return [days];
  const ids = older(asking.days);
  const row = element('div', 'character-tile-confirm'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', uiText('改短保留天数'));
  const tick = element('label', 'character-recycle-tick'), box = element('input'); box.type = 'checkbox'; box.checked = asking.now; box.dataset.recycle = 'delete-older-now'; box.disabled = options.busy;
  box.onchange = () => options.ask({ days: asking.days, now: box.checked });
  tick.append(box, element('span', '', uiTemplate`这 ${ids.length} 项现在就永久删掉（找不回来）`));
  const cancel = element('button', 'subtle', uiText('取消')); cancel.type = 'button'; cancel.dataset.recycle = 'cancel-days'; cancel.disabled = options.busy;
  cancel.onclick = () => options.ask(null);
  const sure = element('button', asking.now ? 'danger' : 'subtle', uiTemplate`改成 ${asking.days} 天`); sure.type = 'button'; sure.dataset.recycle = 'confirm-days'; sure.disabled = options.busy;
  sure.onclick = () => { options.ask(null); options.apply(asking.days, asking.now ? ids : []); };
  const actions = element('div', 'character-tile-confirm-actions'); actions.append(cancel, sure);
  row.append(element('p', '', uiTemplate`回收站里有 ${ids.length} 项已经放了超过 ${asking.days} 天。它们照原来的日子留着，以后删的才按 ${asking.days} 天算。`), tick, actions);
  return [days, row];
}

/** The recycle bin tile's button says what pressing it does now: open the bin, or close it again. */
export function recycleToggleLabel(open: boolean): string {
  return uiText(open ? '收起回收站' : '打开回收站');
}

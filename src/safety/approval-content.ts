// What a task wants to do, as its approval card shows it (docs/claude/2026-12-25-approval-card.md): the command, or one file change with what its
// preview leaves out said above it and the whole text one press away. Shows only; the buttons that answer are CodexTasks.ts's own.
import { uiTemplate, uiText } from '../foundation/ui-language';
import { uiChangePreview, uiPreviewNote } from '../foundation/host-line';
import type { CodexTaskFileChange } from '../../shared/safety/codex-tasks';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag); made.className = className; made.textContent = text; return made;
}
/** A box that scrolls, and the line above it that says so while there is more in it than it shows. */
function scrollBox(): { note: HTMLElement; box: HTMLPreElement; show(text: string): void } {
  const note = node('p', 'codex-task-warning codex-task-more', uiText('框里还有，往下滚才看得到。')), box = node('pre');
  note.hidden = true; box.dir = 'ltr'; box.tabIndex = 0;
  const measure = () => { note.hidden = !(box.scrollHeight > box.clientHeight + 4); };
  // Its size is known once the panel is on screen; a window that changes its width changes it again.
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(box);
  return { note, box, show(text) { box.textContent = text; box.scrollTop = 0; measure(); } };
}

export function commandContent(command: string): HTMLElement[] {
  const { note, box, show } = scrollBox(), lines = command.split('\n').length;
  show(command);
  return [...(lines > 1 ? [node('p', 'hint', uiTemplate`这条命令一共 ${lines} 行。`)] : []), note, box];
}

/** What stands under a card: one paragraph a note, or a second warning runs on after the first and reads as part of it. */
export const warningLines = (warning: string): HTMLElement[] => uiChangePreview(warning).split('\n').map(line => node('p', 'codex-task-warning', line));

export function fileContent(file: CodexTaskFileChange): HTMLElement {
  const details = node('details', 'codex-task-file-diff'), name = node('summary', '', file.path), { note, box, show } = scrollBox();
  details.open = true; name.dir = 'ltr';
  details.append(name);
  const said = [file.pathCut, file.cut, file.limit].filter(value => value !== undefined).map(value => ({ value, line: node('p', 'codex-task-warning codex-task-cut', uiPreviewNote(value)) }));
  details.append(...said.map(({ line }) => line));
  const pages = file.full ?? [];
  if (pages.length) {
    let page = -1; // -1: the preview
    const row = node('div', 'codex-task-pages'), whole = node('button', 'subtle'), back = node('button', 'subtle', uiText('上一页')), on = node('button', 'subtle', uiText('下一页')), where = node('output', 'hint');
    const paint = () => {
      whole.textContent = page < 0 ? uiText('看全部内容') : uiText('只看摘要');
      back.hidden = on.hidden = where.hidden = page < 0 || pages.length < 2;
      back.disabled = page <= 0; on.disabled = page >= pages.length - 1;
      where.textContent = page < 0 ? '' : uiTemplate`第 ${page + 1} / ${pages.length} 页`;
      for (const { value, line } of said) line.hidden = page >= 0 && value === file.cut; // about the preview: with the whole text open only `limit` still holds
      box.className = page < 0 ? '' : 'codex-task-whole';
      show(uiChangePreview(page < 0 ? file.diff : pages[page]));
    };
    for (const button of [whole, back, on]) button.type = 'button';
    whole.onclick = () => { page = page < 0 ? 0 : -1; paint(); };
    back.onclick = () => { page = Math.max(0, page - 1); paint(); };
    on.onclick = () => { page = Math.min(pages.length - 1, page + 1); paint(); };
    row.append(whole, back, on, where); details.append(row);
    paint();
  } else show(uiChangePreview(file.diff));
  details.append(note, box);
  return details;
}

// 「她的世界」 on the 她的一天 page (I-287 step 1; docs/claude/2026-12-11-i287-step1-her-day-page.md): her home, the places she goes, the people and animals around her,
// what she often does and what she likes, who put each there; the user can change, delete and add; "重新写一遍" asks the world writer; and the list of what she does
// not say. This file only draws and reports what the user pressed (the panel does the asking). Every word of hers and of the user's is textContent.
import { WORLD_KINDS, type HerWorldItem, type HerWorldKind } from '../../shared/memory/her-day/types';
import type { HerDayPageLimits, HerDayPageWorld, HerDayPageWorldStatus } from '../../shared/memory/her-day/page-view';
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';
import { uiText } from '../foundation/ui-language';
import { worldByWords, worldKindWords } from './her-day-words';

/** What the user is doing on the world part, kept by the panel so a refresh of the page does not throw it away. */
export interface WorldDraft {
  /** The item being changed ('' : none; 'new': the form that adds one). */
  editing: string;
  kind: HerWorldKind;
  name: string;
  note: string;
  /** The list being typed, one expression a line (null: not being edited). */
  banned: string | null;
}
export const emptyWorldDraft = (): WorldDraft => ({ editing: '', kind: 'place', name: '', note: '', banned: null });

export interface WorldHooks {
  limits: HerDayPageLimits;
  busy: boolean;
  /** Something about the part changed in the draft (the panel keeps it); `again` asks the panel to draw once more. */
  again(): void;
  save(item: { id?: string; kind: HerWorldKind; name: string; note: string }): void;
  remove(itemId: string): void;
  saveBanned(list: string[]): void;
  regenerate(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const button = (label: string, onclick: () => void, disabled = false, className = ''): HTMLButtonElement => {
  const node = el('button', className, label); node.type = 'button'; node.disabled = disabled; node.onclick = onclick; return node;
};

/** The form for one item (a new one, or the one being changed); the fields write into the draft as they are typed. */
function itemForm(draft: WorldDraft, hooks: WorldHooks, id: string | undefined): HTMLElement {
  const form = el('div', 'her-day-world-form');
  const kind = el('select'); kind.dataset.key = 'world-kind'; kind.setAttribute('aria-label', uiText('她的世界'));
  for (const value of WORLD_KINDS) { const option = el('option', '', worldKindWords(value)); option.value = value; kind.append(option); }
  kind.value = draft.kind; kind.onchange = () => { draft.kind = kind.value as HerWorldKind; };
  const name = el('input'); name.type = 'text'; name.dataset.key = 'world-name'; name.placeholder = uiText('名字'); name.maxLength = hooks.limits.name || 40; name.value = draft.name;
  name.setAttribute('aria-label', uiText('名字')); name.oninput = () => { draft.name = name.value; };
  const note = el('input'); note.type = 'text'; note.dataset.key = 'world-note'; note.placeholder = uiText('一句话说说它'); note.maxLength = hooks.limits.note || 80; note.value = draft.note;
  note.setAttribute('aria-label', uiText('一句话说说它')); note.oninput = () => { draft.note = note.value; };
  const actions = el('div', 'her-day-actions');
  actions.append(
    button(id ? uiText('保存') : uiText('加上'), () => hooks.save({ ...(id ? { id } : {}), kind: draft.kind, name: draft.name, note: draft.note }), hooks.busy || !draft.name.trim(), 'primary'),
    button(uiText('取消'), () => { draft.editing = ''; hooks.again(); }),
  );
  form.append(kind, name, note, actions);
  return form;
}

function itemRow(item: HerWorldItem, draft: WorldDraft, hooks: WorldHooks): HTMLElement {
  if (draft.editing === item.id) return itemForm(draft, hooks, item.id);
  const row = el('div', 'her-day-world-item');
  const text = el('div', 'her-day-world-text');
  const name = el('strong', '', item.name);
  text.append(name);
  if (item.note) text.append(el('span', 'her-day-world-note', item.note));
  text.append(el('span', `her-day-badge her-day-by-${item.by}`, worldByWords(item.by)));
  const actions = el('div', 'her-day-actions');
  const edit = button(uiText('改'), () => { draft.editing = item.id; draft.kind = item.kind; draft.name = item.name; draft.note = item.note; hooks.again(); }, hooks.busy);
  const remove = button(uiText('删掉'), () => hooks.remove(item.id), hooks.busy, 'danger');
  edit.setAttribute('aria-label', uiText('{0}：{1}', uiText('改'), item.name)); remove.setAttribute('aria-label', uiText('{0}：{1}', uiText('删掉'), item.name));
  actions.append(edit, remove);
  row.append(text, actions);
  return row;
}

export function renderWorldSection(world: HerDayPageWorld | null, status: HerDayPageWorldStatus, draft: WorldDraft, hooks: WorldHooks): HTMLElement {
  const section = el('section', 'her-day-section her-day-world');
  section.append(el('h4', '', uiText('她的世界')), el('p', 'hint', uiText('她的家、常去的地方、身边的人、常做的事和喜欢的东西。她写日子时会用到。你写的、改过的，她不会改掉。')));
  if (!world) section.append(el('p', 'hint her-day-empty', uiText('她的世界还没写。她会在安静的时候照角色卡自己写；你也可以现在让她写。')));
  else {
    for (const kind of WORLD_KINDS) {
      const items = world.items.filter(item => item.kind === kind);
      if (!items.length) continue;
      const group = el('div', 'her-day-world-group');
      group.append(el('h5', '', worldKindWords(kind)), ...items.map(item => itemRow(item, draft, hooks)));
      section.append(group);
    }
  }
  // Add one (the form opens in place; the page keeps what was typed while it refreshes).
  if (draft.editing === 'new') section.append(itemForm(draft, hooks, undefined));
  else section.append(button(uiText('加一项'), () => { draft.editing = 'new'; draft.name = ''; draft.note = ''; hooks.again(); }, hooks.busy, 'her-day-add'));

  const regenerate = el('div', 'her-day-regenerate');
  const label = status.generating ? uiText('她正在写…') : world ? uiText('按角色卡重新写一遍') : uiText('先让她写一遍');
  const press = button(label, () => hooks.regenerate(), hooks.busy || status.generating, 'her-day-regenerate-button');
  regenerate.append(press, el('p', 'hint', uiText('会用掉一次你的 {2} 用量。你写的、改过的不会被换掉。今天她自己已经写了 {0}/{1} 次（你点的不算）。', status.triesToday, status.triesPerDay, ASSISTANT_NAME)));
  section.append(regenerate);

  // What she does not say.
  const banned = el('div', 'her-day-banned');
  banned.append(el('h5', '', uiText('她不说的话')), el('p', 'hint', uiText('她写日子时不会用这些说法。你改过以后，这份清单就是你自己的，重新写世界页也不会换掉它。')));
  if (world) {
    banned.append(el('p', 'hint her-day-banned-by', uiText(world.bannedBy === 'you' ? '这份清单是你自己写的。' : world.bannedBy === 'card' ? '这份清单来自角色卡。' : '还没有这份清单。')));
    if (draft.banned === null) {
      if (world.banned.length) banned.append(el('p', 'her-day-banned-list', world.banned.join(uiText('、'))));
      banned.append(button(uiText('改'), () => { draft.banned = world.banned.join('\n'); hooks.again(); }, hooks.busy));
    } else {
      const box = el('textarea', 'her-day-banned-text'); box.dataset.key = 'banned'; box.rows = 4; box.placeholder = uiText('一行一个词或一小句'); box.value = draft.banned;
      box.setAttribute('aria-label', uiText('她不说的话')); box.oninput = () => { draft.banned = box.value; };
      const actions = el('div', 'her-day-actions');
      actions.append(
        button(uiText('保存我的清单'), () => hooks.saveBanned((draft.banned ?? '').split(/\r?\n/u).map(line => line.trim()).filter(Boolean)), hooks.busy, 'primary'),
        button(uiText('取消'), () => { draft.banned = null; hooks.again(); }),
      );
      banned.append(box, actions);
    }
  } else banned.append(el('p', 'hint her-day-banned-by', uiText('还没有这份清单。')));
  section.append(banned);
  return section;
}

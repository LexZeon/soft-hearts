// 她的文件夹 (I-050, electron/initiative/her-folder/) in the control window, and the small note under her reply. All text is textContent; the
// host sends plain views (shared/initiative/her-folder.ts). The switch turns on only through the host's native folder dialog: the renderer
// never sends a path. A restore names an action id the host gave; opening only shows the folder (the host checks it is on).
import {
  HER_FOLDER_KEEP_DAYS, HER_FOLDER_REFUSALS, isHerFolderActionKind,
  type HerFolderActionKind, type HerFolderActionView, type HerFolderNoteView, type HerFolderRefusal, type HerFolderView,
} from '../../shared/initiative/her-folder';
import type { HerFolderControlRequest, HerOwnFolderView } from '../../shared/initiative/her-own-folder';
import type { LeftRequest } from '../../shared/initiative/left-with-her';
import { uiText } from '../foundation/ui-language';
import { focusBack } from '../foundation/focus-back';
import { LeftWithHerBox } from './left-with-her-box';

type Tr = (source: string, ...values: readonly unknown[]) => string;

const ACTION_WORD: Readonly<Record<HerFolderActionKind, string>> = {
  created: '新放了', changed: '改了', appended: '接着写了', trashed: '挪进她的回收站', restored: '你恢复了',
};

/** The page's status line. */
export function herFolderStatus(view: HerFolderView | null, busy = false, tr: Tr = uiText): string {
  if (busy) return tr('正在处理…');
  if (!view) return tr('正在读取…');
  if (view.using === 'own') return tr('她在用她自己的文件夹 · 用了 {0} MB，上限 {1} MB', (view.usedBytes / 1048576).toFixed(1), String(Math.round(view.limitBytes / 1048576)));
  if (!view.enabled) return view.folder ? tr('已关闭 · 她不会再往里面放东西，里面的文件都还在') : tr('已关闭 · 打开时选一个文件夹给她（推荐新建一个空的）');
  return tr('已开启 · 她用了 {0} MB，上限 {1} MB', (view.usedBytes / 1048576).toFixed(1), String(Math.round(view.limitBytes / 1048576)));
}

/** One line of "她最近做了什么": time, what, which file, its size. */
export function herFolderActionLine(action: HerFolderActionView, tr: Tr = uiText): string {
  const time = new Date(action.at), two = (n: number) => String(n).padStart(2, '0');
  const when = `${time.getMonth() + 1}/${time.getDate()} ${two(time.getHours())}:${two(time.getMinutes())}`;
  const size = action.bytes >= 1024 ? `${(action.bytes / 1024).toFixed(1)} KB` : `${action.bytes} B`;
  const user = action.userFile && action.kind !== 'restored' ? tr('（你的文件，原来的留了一份）') : '';
  return tr('{0} {1}「{2}」· {3}{4}', when, tr(ACTION_WORD[action.kind]), action.name, size, user);
}

/** I-247: the line about the current character's own folder ('' when there is nothing to say). */
export function herOwnFolderLine(own: HerOwnFolderView | undefined, tr: Tr = uiText): string {
  if (!own) return '';
  switch (own.state) {
    case 'created': return own.folder ? tr('{0}自己的文件夹：{1}', own.character, own.folder) : '';
    case 'revoked': return own.folder ? tr('已收回 · 她进不去了，文件夹和里面的文件都还在：{0}', own.folder) : '';
    case 'asked': return tr('{0}问过你要一个自己的文件夹，你还没回答', own.character);
    case 'declined': return tr('{0}问过你要一个自己的文件夹，你说了不用', own.character);
    default: return '';
  }
}

export function herFolderRestoreLabel(action: HerFolderActionView, tr: Tr = uiText): string | null {
  if (action.restore === 'version') return tr('恢复改之前的版本');
  if (action.restore === 'trash') return tr('从她的回收站拿回来');
  return null;
}

export interface HerFolderPanelPorts {
  get(): Promise<HerFolderView>;
  choose(): Promise<HerFolderView>;
  turnOff(): Promise<HerFolderView>;
  restore(actionId: string): Promise<HerFolderView>;
  open(): Promise<boolean>;
  /** I-247: the switch that lets her ask, and 收回 (the host's restore call carries them: the preload may not grow). */
  control?(request: HerFolderControlRequest | LeftRequest): Promise<HerFolderView>;
  changed(callback: (view: HerFolderView) => void): () => void;
  error(message: string): void;
}

type Doc = Pick<Document, 'createElement'>;

export class HerFolderPanel {
  private readonly toggle: HTMLInputElement;
  private readonly status: HTMLParagraphElement;
  private readonly folder: HTMLParagraphElement;
  private readonly actions: HTMLElement;
  private readonly openButton: HTMLButtonElement;
  private readonly changeButton: HTMLButtonElement;
  private readonly list: HTMLOListElement;
  private readonly askToggle: HTMLInputElement;
  private readonly ownLine: HTMLParagraphElement;
  private readonly revokeButton: HTMLButtonElement;
  /** 寄放她这 (default off): in the page only while the host sends its part of the view. */
  private readonly left: LeftWithHerBox;
  private view: HerFolderView | null = null;
  private busy = false;
  private leftShown = false;
  private recipientRevision = 0;
  private readonly unsubscribe: () => void;

  constructor(private readonly root: HTMLElement, private readonly ports: HerFolderPanelPorts, private readonly doc: Doc = document) {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
      const value = doc.createElement(tag); if (className) value.className = className; if (text) value.textContent = text; return value;
    };
    const heading = el('h3', '', uiText('她的文件夹'));
    const row = el('label', 'toggle-row');
    const copy = el('span');
    copy.append(el('strong', '', uiText('给她一个只属于她的文件夹')),
      el('small', '', uiText('她可以在里面写信、记东西、准备小礼物，不用每次问你；只写 .md 和 .txt 文字，不运行任何东西，碰不到文件夹外面。你放进去的文件她也能改，改之前先留一份原来的；她删的东西先挪进「.她的回收站」，{0} 天后才真删。默认关闭。', HER_FOLDER_KEEP_DAYS)));
    this.toggle = el('input');
    this.toggle.type = 'checkbox'; this.toggle.id = 'her-folder-enabled'; this.toggle.setAttribute('role', 'switch'); this.toggle.disabled = true;
    this.toggle.onchange = () => { void this.run(this.toggle.checked ? () => this.ports.choose() : () => this.ports.turnOff()); };
    row.append(copy, this.toggle);
    this.status = el('p', 'hint'); this.status.setAttribute('role', 'status');
    this.folder = el('p', 'hint her-folder-path');
    this.actions = el('div', 'action-line');
    this.openButton = el('button', 'subtle', uiText('打开她的文件夹'));
    this.openButton.type = 'button'; this.openButton.dataset.herFolder = 'open';
    this.openButton.onclick = () => { void this.ports.open().catch(error => this.ports.error(String(error instanceof Error ? error.message : error))); };
    this.changeButton = el('button', 'subtle', uiText('换一个文件夹'));
    this.changeButton.type = 'button'; this.changeButton.dataset.herFolder = 'change';
    this.changeButton.onclick = () => { void this.run(() => this.ports.choose()); };
    this.actions.append(this.openButton, this.changeButton);
    // I-247: she may ask for a folder of her own (default off); her own folder's place and 收回.
    const askRow = el('label', 'toggle-row');
    const askCopy = el('span');
    askCopy.append(el('strong', '', uiText('她可以开口向你要一个自己的文件夹')),
      el('small', '', uiText('认识满一天后，她会挑你闲着的时候自己问一次。你在她旁边的卡片上点了「好」，应用才在桌面上以她的名字新建一个空文件夹（卡片上可以换位置）；每个角色一个，里面归她做主，和上面的文件夹一样只放文字。点「不用」她就不再自己提。默认关闭。')));
    this.askToggle = el('input');
    this.askToggle.type = 'checkbox'; this.askToggle.id = 'her-own-folder-ask'; this.askToggle.setAttribute('role', 'switch'); this.askToggle.disabled = true;
    this.askToggle.onchange = () => { const on = this.askToggle.checked; if (this.ports.control) void this.run(() => this.ports.control!({ own: 'allow', on })); };
    askRow.append(askCopy, this.askToggle);
    this.ownLine = el('p', 'hint her-folder-path her-own-folder-line');
    this.revokeButton = el('button', 'subtle', uiText('收回她自己的文件夹'));
    this.revokeButton.type = 'button'; this.revokeButton.dataset.herFolder = 'revoke';
    this.revokeButton.onclick = () => { if (this.ports.control) void this.run(() => this.ports.control!({ own: 'revoke' })); };
    const recentHeading = el('h4', '', uiText('她最近做了什么'));
    this.list = el('ol', 'her-folder-actions');
    root.replaceChildren(heading, row, this.status, this.folder, this.actions, askRow, this.ownLine, this.revokeButton, recentHeading, this.list);
    this.left = new LeftWithHerBox(doc, async request => !!this.ports.control && await this.run(() => this.ports.control!(request)) && !!this.view?.left); // switched off meanwhile: not done, what was typed stays
    this.unsubscribe = ports.changed(view => {
      if (view.left?.who !== this.view?.left?.who) this.recipientRevision++;
      this.view = view; this.render();
    });
    this.render();
    void ports.get().then(view => { if (!this.view) { this.view = view; this.render(); } }, error => { this.ports.error(String(error)); this.render(); });
  }

  dispose(): void { this.unsubscribe(); }

  /** True when it was done. */
  private async run(operation: () => Promise<HerFolderView>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true; this.render();
    const revision = this.recipientRevision;
    try {
      const result = await operation();
      if (revision === this.recipientRevision) this.view = result;
      return true;
    }
    catch (error) { this.ports.error(String(error instanceof Error ? error.message : error)); return false; }
    finally { this.busy = false; this.render(); }
  }

  private render(): void {
    const view = this.view;
    this.toggle.checked = !!view?.enabled;
    this.toggle.disabled = !view || this.busy;
    this.status.textContent = herFolderStatus(view, this.busy);
    this.folder.textContent = view?.folder ? uiText('文件夹：{0}', view.folder) : '';
    this.openButton.disabled = !view?.enabled || this.busy;
    this.changeButton.disabled = !view?.enabled || this.busy;
    this.actions.hidden = !view?.enabled && view?.using !== 'own';
    this.openButton.disabled = !view?.using || this.busy;
    this.askToggle.checked = !!view?.own?.allowAsk;
    this.askToggle.disabled = !view?.own || !this.ports.control || this.busy;
    this.ownLine.textContent = herOwnFolderLine(view?.own);
    this.ownLine.hidden = !this.ownLine.textContent;
    this.revokeButton.hidden = view?.own?.state !== 'created';
    this.revokeButton.disabled = this.busy;
    const items = (view?.actions ?? []).map(action => {
      const item = this.doc.createElement('li');
      const line = this.doc.createElement('span'); line.textContent = herFolderActionLine(action);
      item.append(line);
      const label = herFolderRestoreLabel(action);
      if (label && (view?.enabled || view?.using === 'own')) {
        const button = this.doc.createElement('button');
        button.type = 'button'; button.className = 'subtle'; button.dataset.herFolder = 'restore'; button.textContent = label; button.disabled = this.busy;
        button.onclick = () => { void this.run(() => this.ports.restore(action.id)); };
        item.append(button);
      }
      return item;
    });
    if (!items.length) { const empty = this.doc.createElement('li'); empty.className = 'hint'; empty.textContent = uiText('还没有'); items.push(empty); }
    this.list.replaceChildren(...items);
    if (view?.left) { this.left.render(view.left, this.busy); if (!this.leftShown) this.root.append(this.left.root); } else if (this.leftShown) this.left.root.remove();
    this.leftShown = !!view?.left;
  }
}

// ------------------------------------------------------------------ the note under her reply

/** Strict shape check of host data before any DOM work; anything else is ignored. */
export function readHerFolderNote(value: unknown): HerFolderNoteView | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.kind !== 'her-folder-note' || v.version !== 1 || typeof v.noteId !== 'string' || !v.noteId || v.noteId.length > 120
    || typeof v.name !== 'string' || v.name.length > 120 || (v.state !== 'open' && v.state !== 'gone')) return null;
  const base = { kind: 'her-folder-note' as const, version: 1 as const, noteId: v.noteId, name: v.name, state: v.state as 'open' | 'gone' };
  if (v.action === 'failed') return HER_FOLDER_REFUSALS.includes(v.why as HerFolderRefusal) ? { ...base, action: 'failed', why: v.why as HerFolderRefusal, ...(v.remove === true ? { remove: true } : {}) } : null;
  return isHerFolderActionKind(v.action) && v.name ? { ...base, action: v.action } : null;
}

const NOTE_WORD: Readonly<Record<HerFolderActionKind, string>> = {
  created: '已放进她的文件夹：{0}', changed: '她改了文件夹里的：{0}', appended: '她接着写了：{0}', trashed: '已挪进她的回收站：{0}', restored: '已恢复：{0}',
};
// Why nothing was written, for the user (a reason not listed: an error).
const FAILED_WORD: Partial<Record<HerFolderRefusal, string>> = {
  partial: '原文件太长，她只看得到开头，没有整篇换掉', encoding: '原文件读不出文字，没有改它', missing: '文件夹打不开，或者要动的东西不在了', moved: '文件夹不在原来的位置了',
  stale: '文件夹已经关掉或换过', size: '超过单个文件的大小上限', total: '超过文件夹的总量上限', name: '这个文件名不能用', extension: '这个文件名不能用',
};
/** The folder itself is the trouble: a button to open it would do nothing. */
const NO_FOLDER: readonly unknown[] = ['moved', 'stale'];
export function herFolderNoteText(view: HerFolderNoteView, tr: Tr = uiText): string {
  if (view.action !== 'failed') return tr(NOTE_WORD[view.action], view.name);
  if (!view.name) return tr('她这次想放的文件没写成');
  // 'failed': the file may have changed before the error (its record is written after it), so neither way is claimed.
  if (view.why === 'failed') return tr('出了错，没能确认有没有改成：{0}', view.name);
  return tr(view.remove ? '没能挪进她的回收站：{0}（{1}）' : '没能写进她的文件夹：{0}（{1}）', view.name, tr(FAILED_WORD[view.why!] ?? '出了错'));
}

export interface HerFolderNotePorts {
  open(request: { noteId: string }): Promise<boolean>;
  container(): HTMLElement | null;
  error?(message: string): void;
  prepend?: boolean;
}

export class HerFolderNotes {
  private shown: { root: HTMLElement; noteId: string } | null = null;
  constructor(private readonly ports: HerFolderNotePorts, private readonly doc: Doc = document) {}

  present(raw: unknown): void {
    const view = readHerFolderNote(raw);
    if (!view) return;
    if (view.state === 'gone') { if (this.shown?.noteId === view.noteId) this.clear(); return; }
    this.clear();
    const container = this.ports.container();
    if (!container) return;
    const root = this.doc.createElement('section');
    root.className = 'take-me-there her-folder-note';
    root.setAttribute('role', 'group');
    const text = this.doc.createElement('span');
    text.className = 'her-folder-note__text';
    text.textContent = herFolderNoteText(view);
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.className = 'take-me-there__button';
    button.textContent = uiText('打开她的文件夹');
    button.onclick = () => {
      const back = focusBack(root, root.ownerDocument?.getElementById('chat-input')); // a disabled button loses the focus
      button.disabled = true;
      void this.ports.open({ noteId: view.noteId }).then(ok => { if (!ok) this.clear(); },
        error => this.ports.error?.(String(error instanceof Error ? error.message : error))).finally(() => {
          button.disabled = false;
          if (this.shown?.root !== root) back(); // the note is gone
          else if (root.ownerDocument?.activeElement === root.ownerDocument?.body) button.focus?.({ preventScroll: true });
        });
    };
    root.append(text, ...(NO_FOLDER.includes(view.why) ? [] : [button]));
    this.shown = { root, noteId: view.noteId };
    if (this.ports.prepend) container.prepend(root); else container.append(root);
  }

  clear(): void {
    const root = this.shown?.root, back = focusBack(root, root?.ownerDocument?.getElementById('chat-input'));
    root?.remove(); this.shown = null;
    back();
  }
}

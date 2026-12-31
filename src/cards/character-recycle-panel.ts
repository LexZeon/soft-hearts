/**
 * I-144 回收站 on the character page: the tile at the end of the wall and the panel under it (find again, delete for good with a
 * second step, how many days it keeps things). The state is the host's view; the page (./CharacterPage) owns one of these.
 */
import { uiText, uiTemplate } from '../foundation/ui-language';
import type { RecycleBinView } from '../../shared/foundation/recycle-bin';
import { recycleEntryLine, recycleHasNew, recycleRestored } from '../foundation/recently-deleted';
import { foreverConfirmRow, recycleToggleLabel, retentionRows } from './character-recycle-confirm';
import { element } from './character-page-dom';
import type { CharacterPageApi } from './CharacterPage';

const RECYCLE_DAYS_FALLBACK = 7;
type RecycleApi = Required<Pick<CharacterPageApi, 'getRecycleBin' | 'restoreRecycleEntry' | 'deleteRecycleEntryForGood' | 'setRecycleBinDays' | 'onRecycleBin'>>;
const recycleApi = (api: CharacterPageApi): RecycleApi | null =>
  api.getRecycleBin && api.restoreRecycleEntry && api.deleteRecycleEntryForGood && api.setRecycleBinDays && api.onRecycleBin ? api as RecycleApi : null;

/** What the panel needs of the page it sits on. */
export interface RecyclePage {
  disposed(): boolean;
  error(error: unknown): void;
  /** The tiles' delete questions name the days: written again when the bin says another number. */
  paintQuestions(): void;
  /** 找回: a character may be back, the wall reads again. */
  refresh(): Promise<void>;
}

export class CharacterRecyclePanel {
  /** The bin as the host last said it, the tile at the end of the wall, and the panel under it. */
  private bin: RecycleBinView | null = null;
  private binOpen = false;
  private binBusy = false;
  private binNote = '';
  private binConfirming: string | null = null;
  private binShortening: { days: number; now: boolean } | null = null;
  private binPanel!: HTMLElement;
  private binTileTitle: HTMLElement | null = null;
  private unsubscribeBin: (() => void) | null = null;

  constructor(private readonly options: { api: CharacterPageApi }, private readonly page: RecyclePage) {}

  /** How many days a deleted thing is kept. */
  get days(): number { return this.bin?.days ?? RECYCLE_DAYS_FALLBACK; }

  /** The panel's own element, made with the page. */
  render(): HTMLElement {
    this.binPanel = element('div', 'character-recycle-panel'); this.binPanel.hidden = true;
    this.binPanel.id = 'character-recycle-panel';
    return this.binPanel;
  }

  /** The host's changes; `changed` runs after each. */
  subscribe(changed: () => void): void {
    const bin = recycleApi(this.options.api);
    if (bin) this.unsubscribeBin = bin.onRecycleBin(view => { if (recycleHasNew(this.bin, view)) this.binNote = ''; this.bin = view; this.paintBin(); changed(); });
  }

  dispose(): void { this.unsubscribeBin?.(); this.unsubscribeBin = null; }

  /** Opened from somewhere else (the archive's button). */
  show(): void { this.binOpen = true; this.paintBin(); this.binPanel.scrollIntoView?.({ block: 'nearest' }); }

  async load(): Promise<void> {
    const api = recycleApi(this.options.api);
    if (!api) return;
    try { const view = await api.getRecycleBin(); if (!this.page.disposed()) { this.bin = view; this.paintBin(); } }
    catch (error) { this.page.error(error); }
  }

  /** I-144 回收站 tile: always there (empty too, so the days can be set); it opens the panel under the wall. */
  tile(): HTMLElement | null {
    if (!recycleApi(this.options.api)) { this.binTileTitle = null; return null; }
    const root = element('article', 'character-tile character-recycle-tile');
    root.id = 'character-recycle';
    this.binTileTitle = element('strong', 'character-tile-name');
    root.append(this.binTileTitle, element('p', 'character-tile-tagline', uiText('删掉的角色和记忆先放在这里，到期前都能找回。')));
    const open = element('button', 'subtle', recycleToggleLabel(this.binOpen)); open.type = 'button';
    open.dataset.characterAction = 'recycle-bin'; open.dataset.recycle = 'open';
    open.setAttribute('aria-expanded', String(this.binOpen));
    open.onclick = () => { this.binOpen = !this.binOpen; open.setAttribute('aria-expanded', String(this.binOpen)); open.textContent = recycleToggleLabel(this.binOpen); this.paintBin(); };
    root.append(open);
    this.paintBin();
    return root;
  }

  paintBin(): void {
    if (this.page.disposed()) return;
    const count = this.bin?.entries.length ?? 0;
    if (this.binTileTitle) this.binTileTitle.textContent = uiTemplate`回收站（${count}）`;
    this.page.paintQuestions();
    const open = this.binOpen && !!this.bin && !!recycleApi(this.options.api);
    this.binPanel.hidden = !open;
    if (!open) { this.binConfirming = null; this.binShortening = null; this.binPanel.replaceChildren(); return; }
    const bin = this.bin!;
    const now = Date.now();
    const days = retentionRows({ days: bin.days, entries: bin.entries, busy: this.binBusy, at: now, asking: this.binShortening,
      ask: next => { this.binShortening = next; this.paintBin(); },
      apply: (value, ids) => { void this.binAction(() => recycleApi(this.options.api)!.setRecycleBinDays(value, ids).then(view => { this.bin = view; })); } });
    const list = element('ul', 'recently-deleted-list');
    for (const entry of bin.entries) {
      const item = element('li'); item.dataset.recycleEntry = entry.id;
      const restore = element('button', 'subtle', uiText('找回')); restore.type = 'button'; restore.dataset.recycle = 'restore'; restore.disabled = this.binBusy;
      restore.onclick = () => { void this.restoreEntry(entry.id); };
      // A real second step (2026-11-26 sweep, character-recycle-confirm.ts): a double click never deletes.
      const confirming = this.binConfirming === entry.id;
      const forGood = element('button', 'danger', uiText('永久删除')); forGood.type = 'button';
      forGood.dataset.recycle = 'delete-for-good'; forGood.disabled = this.binBusy || confirming;
      forGood.setAttribute('aria-expanded', String(confirming));
      forGood.onclick = () => { if (confirming || this.binBusy) return; this.binConfirming = entry.id; this.paintBin(); };
      item.append(element('span', '', recycleEntryLine(entry, true, now)), restore, forGood);
      if (confirming) item.append(foreverConfirmRow({ busy: this.binBusy, cancel: () => { this.binConfirming = null; this.paintBin(); }, confirm: () => {
        if (this.binConfirming !== entry.id) return;
        this.binConfirming = null;
        void this.binAction(() => recycleApi(this.options.api)!.deleteRecycleEntryForGood(entry.id).then(view => { this.bin = view; }));
      } }));
      list.append(item);
    }
    const note = element('output', 'hint', this.binNote); note.setAttribute('role', 'status');
    this.binPanel.replaceChildren(...days, bin.entries.length ? list : element('p', 'hint', uiText('回收站是空的。')), note);
  }

  private async binAction(work: () => Promise<void>): Promise<void> {
    if (this.binBusy || this.page.disposed()) return;
    this.binBusy = true; this.paintBin();
    try { await work(); } catch (error) { this.page.error(error); }
    finally { this.binBusy = false; this.paintBin(); }
  }

  /** 找回: the host puts everything back where it was; the wall re-reads (a character may be back). She does not become the current one. */
  private async restoreEntry(id: string): Promise<void> {
    this.binNote = '';
    await this.binAction(async () => {
      const result = await recycleApi(this.options.api)!.restoreRecycleEntry(id);
      this.bin = result.view;
      this.binNote = recycleRestored(result);
      await this.page.refresh();
    });
  }
}

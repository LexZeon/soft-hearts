/**
 * I-117 over the full screen: the help card's real window (help-card-surface.ts decides the place, electron/wiring/safety-wiring.ts when). Frameless,
 * above everything, never takes the keyboard, made for one card and destroyed with it. Its two requests are answered only for its own top frame.
 */
import { BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import type { SafetyCardView } from '../../shared/safety';
import type { Rect } from '../../shared/unbound/world';
import { currentUiLanguage } from '../../shared/foundation/ui-language';
import { joinEverySpace } from '../stage';
import { cardRequestAllowed } from './card-surface';
import { HELP_CARD_CHANNELS } from './help-card-preload-api';
import type { HelpCardWindowPort } from './help-card-surface';
import { HELP_CARD_PAGE, HELP_CARD_PRELOAD, helpCardWindowOptions } from './window-options';
import { keepInFrontOfHer } from './in-front';
import type { UnboundPageSource } from './window';

export interface HelpCardWindowWiring {
  page(): UnboundPageSource;
  answer(value: unknown): unknown;
  drawn(windowId: number, id: string, height: number): void;
}

export class HelpCardWindow implements HelpCardWindowPort {
  private win: BrowserWindow | null = null;
  private last: { rect: Rect; view: SafetyCardView } | null = null;
  private retried = false;

  constructor(private readonly wiring: HelpCardWindowWiring) {
    keepInFrontOfHer(() => this.comeUp());
    const own = (event: Electron.IpcMainInvokeEvent) => { if (!cardRequestAllowed(this.id, event)) throw new Error('请求来源未授权。'); };
    ipcMain.handle(HELP_CARD_CHANNELS.answer, (event, value: unknown) => { own(event); return wiring.answer(value); });
    ipcMain.handle(HELP_CARD_CHANNELS.drawn, (event, value: unknown) => {
      own(event);
      const raw = value && typeof value === 'object' ? value as { id?: unknown; height?: unknown } : {};
      if (typeof raw.id === 'string' && typeof raw.height === 'number' && Number.isFinite(raw.height)) wiring.drawn(event.sender.id, raw.id, raw.height);
    });
  }

  /** Its web contents, while there is one. */
  get id(): number | null { const win = this.win; return win && !win.isDestroyed() && !win.webContents.isDestroyed() ? win.webContents.id : null; }
  get window(): BrowserWindow | null { return this.id === null ? null : this.win; }

  show(rect: Rect, view: SafetyCardView): void { this.retried = false; this.last = { rect, view }; this.put(); }
  resize(rect: Rect): void { if (this.last) this.last = { ...this.last, rect }; if (this.id !== null) this.win!.setBounds(rounded(rect)); }
  /** To the front again, without taking the keyboard: one of her windows has come up over it. */
  private comeUp(): void { if (this.id !== null && this.win!.isVisible()) this.win!.setAlwaysOnTop(true, 'screen-saver'); }
  destroy(): void {
    const win = this.win;
    this.win = null; this.last = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  private put(): void {
    const { last } = this;
    if (!last) return;
    const { page } = this.wiring, source = page();
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    const win = new BrowserWindow(helpCardWindowOptions(last.rect, path.join(source.electronDir, HELP_CARD_PRELOAD)));
    this.win = win;
    joinEverySpace(win); // I-272: macOS only
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('will-attach-webview', event => event.preventDefault());
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.webContents.on('render-process-gone', (_event, details) => { console.error(`Help card page process gone: ${details.reason}`); this.lost(win); });
    const loaded = source.devUrl ? win.loadURL(new URL(HELP_CARD_PAGE, source.devUrl.endsWith('/') ? source.devUrl : `${source.devUrl}/`).href) : win.loadFile(path.join(source.distDir, HELP_CARD_PAGE));
    void loaded.then(() => {
      if (this.win !== win || win.isDestroyed() || !this.last) return;
      win.setBounds(rounded(this.last.rect));
      win.setAlwaysOnTop(true, 'screen-saver');
      win.showInactive();
      win.webContents.send(HELP_CARD_CHANNELS.show, this.last.view, currentUiLanguage());
    }).catch(error => { console.error('Help card page did not load', error); this.lost(win); });
  }

  /** A dead page takes its window with it (an empty one would stay on top); the card is put up again once. */
  private lost(win: BrowserWindow): void {
    if (this.win !== win) return;
    this.win = null;
    if (!win.isDestroyed()) win.destroy();
    if (this.retried) return;
    this.retried = true;
    this.put();
  }
}
const rounded = (rect: Rect) => ({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });

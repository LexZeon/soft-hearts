/**
 * I-159 C: the card's real window (electron/unbound/card-surface.ts decides what it shows). A small frameless window beside her
 * head, above everything, that does NOT take focus (showInactive, focusable:false: a tap on a button must not pull the keyboard
 * from what the user is doing). Made on the first card, kept hidden after it, destroyed when she goes back or the app quits.
 * Its two requests (the tap, and what was drawn) are answered only for its own top frame; the page is a static file with its own preload.
 */
import { BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import type { Rect } from '../../shared/unbound/world';
import { currentUiLanguage } from '../../shared/foundation/ui-language';
import { joinEverySpace } from '../stage';
import { UNBOUND_CARD_CHANNELS } from './card-preload-api';
import { cardRequestAllowed, type BesideCard, type CardNear, type CardWindowPort } from './card-surface';
import { herWindowCameUp } from './in-front';
import { UNBOUND_CARD_PAGE, UNBOUND_CARD_PRELOAD, cardWindowOptions } from './window-options';
import type { UnboundPageSource } from './window';

export interface CardWindowWiring {
  page: UnboundPageSource;
  /** A tap in the card (the surface checks it names the card shown). */
  choose(request: unknown): Promise<unknown>;
  /** The boxes the page drew (the surface cuts the window to them). */
  drawn(report: unknown): void;
}

const FADE_STEP_MS = 50;

export class UnboundCardWindow implements CardWindowPort {
  private win: BrowserWindow | null = null;
  private loaded: Promise<void> = Promise.resolve();
  private wanted = false;
  /** Counts what was shown or taken back: what a loading page was to be sent holds only for its own count. */
  private turn = 0;
  /** What is shown, to put it up again when its page dies; once per card. */
  private last: { rect: Rect; card: BesideCard; near: CardNear } | null = null;
  private retried = false;

  constructor(private readonly wiring: CardWindowWiring) {
    ipcMain.handle(UNBOUND_CARD_CHANNELS.choose, (event, request: unknown) => { this.ownPage(event); return this.wiring.choose(request); });
    ipcMain.handle(UNBOUND_CARD_CHANNELS.drawn, (event, report: unknown) => { this.ownPage(event); this.wiring.drawn(report); });
  }

  private ownPage(event: Parameters<typeof cardRequestAllowed>[1]): void {
    const win = this.win;
    if (!cardRequestAllowed(win && !win.isDestroyed() && !win.webContents.isDestroyed() ? win.webContents.id : null, event)) throw new Error('请求来源未授权。');
  }

  shape(rects: Rect[]): void {
    const win = this.win;
    // Windows (and Linux) only: on a Mac a see-through pixel already passes clicks to what is under it.
    if (win && !win.isDestroyed() && process.platform !== 'darwin') win.setShape?.(rects);
  }

  show(rect: Rect, card: BesideCard, near: CardNear): void {
    this.retried = false; this.last = { rect, card, near };
    this.put(rect, card);
  }

  private put(rect: Rect, card: BesideCard): void {
    const win = this.ensure();
    this.wanted = true;
    const turn = ++this.turn;
    win.setOpacity?.(1); // a card that was still fading out
    win.setBounds({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
    this.shape([]); // whole again until the page says what it drew
    void this.loaded.then(() => {
      if (turn !== this.turn || !this.wanted || this.win !== win || win.isDestroyed()) return;
      win.setAlwaysOnTop(true, 'screen-saver');
      win.showInactive();
      herWindowCameUp(); // the help card (I-117) stays in front of this one too
      this.send(card);
    });
  }

  /** T-1991: out from under another card; what the page drew, and so the window's shape, stays. */
  move(rect: Rect): void {
    if (this.last) this.last = { ...this.last, rect };
    const win = this.win;
    if (win && !win.isDestroyed()) win.setBounds({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
  }

  push(card: BesideCard): void { if (this.last) this.last = { ...this.last, card }; const turn = this.turn; void this.loaded.then(() => { if (turn === this.turn) this.send(card); }); }

  hide(fadeMs = 0): void {
    this.wanted = false;
    const turn = ++this.turn;
    const win = this.win;
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (fadeMs <= 0 || !win.setOpacity) { win.hide(); return; }
    // T-2045: it leaves as her bubble does. Anything shown meanwhile is a new turn and stops this.
    const steps = Math.ceil(fadeMs / FADE_STEP_MS);
    const step = (done: number): void => {
      if (turn !== this.turn || win.isDestroyed()) return;
      if (done >= steps) { win.hide(); win.setOpacity(1); return; }
      win.setOpacity(1 - done / steps);
      setTimeout(() => step(done + 1), FADE_STEP_MS);
    };
    step(1);
  }

  destroy(): void {
    this.wanted = false;
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  /** The app is quitting: the window goes and the request is no longer answered. */
  dispose(): void { this.destroy(); for (const channel of [UNBOUND_CARD_CHANNELS.choose, UNBOUND_CARD_CHANNELS.drawn]) ipcMain.removeHandler(channel); }

  /**
   * 2026-12-24 (docs/claude/2026-12-24-bubble-page-comes-back.md): the window goes with its dead page (left there it stayed on top, empty, and
   * the card was never seen again). A card that was up is put up again once; after that the next card makes a new window.
   */
  private pageLost(win: BrowserWindow): void {
    if (this.win !== win) return;
    this.win = null;
    if (!win.isDestroyed()) win.destroy();
    if (!this.wanted || this.retried || !this.last) { this.wanted = false; return; }
    this.retried = true;
    this.put(this.last.rect, this.last.card);
  }

  private send(card: BesideCard): void {
    const win = this.win;
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
    try { win.webContents.send(UNBOUND_CARD_CHANNELS.show, card, currentUiLanguage(), this.last?.near); } catch { /* closing */ }
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const { page } = this.wiring;
    const win = new BrowserWindow(cardWindowOptions({ x: 0, y: 0, width: 340, height: 250 }, path.join(page.electronDir, UNBOUND_CARD_PRELOAD)));
    joinEverySpace(win); // I-272: macOS only
    this.win = win;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('will-attach-webview', event => event.preventDefault());
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.webContents.on('render-process-gone', (_event, details) => { console.error(`Unbound card page process gone: ${details.reason}`); this.pageLost(win); });
    this.loaded = (async () => {
      if (page.devUrl) await win.loadURL(new URL(UNBOUND_CARD_PAGE, page.devUrl.endsWith('/') ? page.devUrl : `${page.devUrl}/`).href);
      else await win.loadFile(path.join(page.distDir, UNBOUND_CARD_PAGE));
    })().catch(error => {
      console.error('Unbound card page did not load', error);
      this.pageLost(win);
    });
    return win;
  }
}

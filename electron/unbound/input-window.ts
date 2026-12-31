/**
 * Unbound v1 step 2: the small input box's real window (docs/claude/2026-11-15-unbound-v1-step2-typing.md).
 *
 * Why a second window: the Unbound window is click-through and not focusable on purpose (clicking her must not take focus from
 * what the user is doing, and a transparent full-screen window that grabbed the keyboard would be the worst kind of overlay). Typing
 * needs the keyboard, so it gets its own tiny focusable window, next to her head, only while the user is typing to her.
 *
 * It is made on the first open and kept hidden afterwards (so the next open is instant), and destroyed when she goes back to the
 * small window or the app quits. It closes by itself when it loses focus (the user clicked elsewhere), on Esc, and after a send.
 * Its two requests are answered only for its own top frame; the page is a static file with the two-call preload.
 */
import { BrowserWindow, ipcMain, screen } from 'electron';
import { HalfHeld, parseHalfLines } from './draft-home';
import type { HalfLine } from '../../shared/unbound/typing';
import type { ScreenSourceMenuView, ScreenSourceView } from '../../shared/senses';
import { isSenseRow } from '../../shared/unbound/sense-switches';
import type { CardRoom } from '../../shared/unbound/card-room';
import { INPUT_BOX_SIZE, INPUT_PANEL_SIZE } from '../../shared/unbound/typing';
import type { InputWatch } from './input-watch';
import type { SenseSwitches } from './sense-switches';
import path from 'node:path';
import type { Rect } from '../../shared/unbound/world';
import { currentUiLanguage } from '../../shared/foundation/ui-language';
import { UNBOUND_INPUT_CHANNELS, type BoxCast } from './input-preload-api';
import type { BoxRefill, InputBoxPort } from './typing';
import { joinMarked, readPastedMarks } from '../../shared/foundation/pasted-marks';
import { isInputWindowSender, type InputCallBridge } from './input-call';
import { herWindowCameUp } from './in-front';
import type { UnboundState } from '../../shared/unbound/scene';
import { UNBOUND_INPUT_PAGE, UNBOUND_INPUT_PRELOAD, inputWindowOptions } from './window-options';
import { joinEverySpace } from '../stage';
import type { UnboundPageSource } from './window';
import type { DefaultPlaceLook } from '../../shared/unbound/life/place-record';
import type { CompanyLook } from '../../shared/unbound/company';

export interface InputBoxWiring {
  page: UnboundPageSource;
  /** Enter in the box (electron/unbound/typing.ts submit; it waits a moment for the control window's word that the line went out). `gone`: the page that asked is not there any more. `pasted` (I-316): what of the line was pasted, as the page says. */
  submit(text: string, gone: () => boolean, pasted?: unknown): Promise<{ ok: boolean; hint?: string }> | { ok: boolean; hint?: string };
  /** Esc in the box. */
  cancel(): void;
  /** 「打电话」: the call bridge (electron/unbound/input-call.ts) and where she is (a call can start only while she is out). */
  call: InputCallBridge;
  /** 「回到小窗」 on the panel: the same way as the control window's button (electron/unbound/entry.ts toggle). */
  /** The panel's 「回到小窗」. */
  back?: () => void;
  /** Half typed lines on their way to the small window's box (./draft-home.ts). */
  home?: (lines: HalfLine[]) => void;
  state(): UnboundState;
  /** I-190: the senses panel: each sense's switch (electron/unbound/sense-switches.ts), and the app's one screen choice. */
  senses?: Pick<SenseSwitches, 'look' | 'set'>;
  screen?: InputScreenPorts;
  /** I-190: 「和她一起看」 (electron/unbound/input-watch.ts). */
  watch?: InputWatch;
  /** 2026-11-23: a key went into the box (electron/unbound/typing.ts typed). */
  typed?(emptied?: boolean): void;
  /** 2026-11-23: the panel's 「设为默认位置」 (electron/unbound/place-keeper.ts); absent: the panel shows nothing of it. */
  place?: { look(): DefaultPlaceLook; set(on: unknown): DefaultPlaceLook | Promise<DefaultPlaceLook> };
  /** I-209 step 1: the panel's 「谁在场」 row (electron/unbound/company/host.ts); absent: the panel shows nothing of it. */
  company?: { look(): Promise<CompanyLook | null>; set(id: unknown, on: unknown): Promise<CompanyLook | null> };
  /** I-271: the panel's 「镜头」 (electron/unbound/camera-view/bridge.ts click); absent (the feature is off): the panel shows nothing of it. */
  camera?(what: unknown): boolean;
  /** I-209 step 3: with several on stage, the name of the one whose box this is (the one you clicked); null alone: "对她说" as before. */
  /** `always`: her name also when she is the only one left (a line written to someone who stepped down). */
  to?(always?: boolean): string | null;
  /** 2026-12-27: her character id, and who there is (electron/unbound/box-cast.ts): the page keeps each one's half line apart by these. */
  who?(): string | null;
  cast?(): BoxCast | null;
  /** T-1991: who else stands where (the box moves out from under the help card), and where the box is now (null: put away). */
  room?: CardRoom;
  stands?(rect: Rect | null): void;
}
/** I-190: the screen choice (electron/wiring/screen-source-wiring.ts); only opaque ids cross, the titles are listed by the host. */
export interface InputScreenPorts {
  menu(): Promise<ScreenSourceMenuView>;
  choose(id: unknown): ScreenSourceView;
  subscribe(listener: (view: ScreenSourceView) => void): () => void;
}

/** A blur this soon after the box was shown is the window finishing taking focus, not the user clicking away. */
const BLUR_GRACE_MS = 250;

/** The line that just came back goes in front of the ones before it, as the page does (src/unbound/input-line.ts). */
const joined = (next: BoxRefill, before: BoxRefill | null): BoxRefill => before ? { ...next, ...joinMarked([next, before], ' ') } : next;

export class InputBoxWindow implements InputBoxPort {
  private win: BrowserWindow | null = null;
  private loaded: Promise<void> = Promise.resolve();
  private shownAt = 0;
  private wanted = false;
  private lastRect: Rect | null = null;
  private retried = false;
  private lastPanel = false;
  private refill: BoxRefill | null = null;
  /** The line that did not go out and stands in the box (src/unbound/input-line.ts keeps it in the page): a page that dies takes it along, so it is kept here too. */
  private standing: BoxRefill | null = null;
  private readonly handlers = [UNBOUND_INPUT_CHANNELS.submit, UNBOUND_INPUT_CHANNELS.cancel, UNBOUND_INPUT_CHANNELS.call,
    UNBOUND_INPUT_CHANNELS.senses, UNBOUND_INPUT_CHANNELS.setSense, UNBOUND_INPUT_CHANNELS.screenMenu, UNBOUND_INPUT_CHANNELS.chooseScreen, UNBOUND_INPUT_CHANNELS.panel,
    UNBOUND_INPUT_CHANNELS.watch, UNBOUND_INPUT_CHANNELS.toggleWatch, UNBOUND_INPUT_CHANNELS.typed, UNBOUND_INPUT_CHANNELS.place, UNBOUND_INPUT_CHANNELS.setPlace,
    UNBOUND_INPUT_CHANNELS.company, UNBOUND_INPUT_CHANNELS.setCompany, UNBOUND_INPUT_CHANNELS.camera, UNBOUND_INPUT_CHANNELS.back, UNBOUND_INPUT_CHANNELS.half];
  private readonly half = new HalfHeld();
  private unsubscribeCall: () => void = () => {};
  private unsubscribeScreen: () => void = () => {};
  /** I-190: the panel is open (the box is taller); where the box's top was before opening moved it up. */
  private panelOpen = false;
  private closedY: number | null = null;

  constructor(private readonly wiring: InputBoxWiring) {
    const owner = (event: { sender: { id: number; mainFrame?: unknown }; senderFrame?: unknown }) => {
      if (!isInputWindowSender(event, this.win)) throw new Error('请求来源未授权。');
    };
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.submit, async (event, text: unknown, marks: unknown) => {
      owner(event);
      const line = typeof text === 'string' ? text : '', pasted = readPastedMarks(marks, line.length), part = pasted ? { pasted } : {}, asked = this.win, gone = () => this.win !== asked;
      this.standing = null; // handed on: if it does not go out, it comes back through `open` or stands here again
      try {
        const result = await this.wiring.submit(line, gone, pasted);
        if (!gone() && !result.ok && result.hint) this.standing = { text: line, hint: result.hint, ...part };
        return result;
      } catch (error) { if (!gone()) this.standing = { text: line, hint: '没能发出去，再试一次。', ...part }; throw error; } // the page keeps it in its field
    });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.cancel, event => { owner(event); this.standing = null; this.wiring.cancel(); }); // Esc: the user let it go
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.typed, (event, emptied: unknown) => { owner(event); if (emptied === true) this.standing = null; this.wiring.typed?.(emptied === true); }); // 2026-11-23: only that a key went in (or left the line empty)
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.call, async (event, on: unknown) => {
      owner(event);
      const result = await this.wiring.call.request(on, () => this.wiring.state());
      if (result.ok && result.on) this.wiring.cancel(); // a call is hands-free: the box has done its job
      return result;
    });
    this.unsubscribeCall = this.wiring.call.subscribe(on => this.sendCallState(on));
    // I-190: the senses panel. Each answers only the box's own top frame; a pick is never a switch (it reaches only the screen choice).
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.senses, event => { owner(event); return this.wiring.senses?.look() ?? null; });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.setSense, async (event, row: unknown, on: unknown) => { owner(event); // 2026-12-21: the user's click in this box's own top frame, and nothing else
      if (!isSenseRow(row) || typeof on !== 'boolean') throw new Error('感知开关不正确。');
      return this.wiring.senses ? this.wiring.senses.set(row, on) : null; });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.screenMenu, async event => { owner(event); return this.wiring.screen ? this.wiring.screen.menu() : { choice: null, entries: [] }; });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.chooseScreen, (event, id: unknown) => { owner(event); if (!this.wiring.screen) throw new Error('现在选不了屏幕。'); return this.wiring.screen.choose(id); });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.panel, (event, open: unknown) => { owner(event); this.fitPanel(open === true); });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.watch, event => { owner(event); return this.wiring.watch?.look() ?? null; });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.toggleWatch, async event => { owner(event); return this.wiring.watch ? this.wiring.watch.toggle() : null; });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.place, event => { owner(event); return this.wiring.place?.look() ?? null; });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.setPlace, (event, on: unknown) => { owner(event); return this.wiring.place?.set(on) ?? null; }); // T-661: the place checks the type (place-panel.ts)
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.company, async event => { owner(event); return this.wiring.company ? this.wiring.company.look() : null; }); // I-209
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.setCompany, async (event, id: unknown, on: unknown) => { owner(event); return this.wiring.company ? this.wiring.company.set(id, on) : null; });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.back, event => { owner(event); this.wiring.back?.(); });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.half, (event, lines: unknown) => { owner(event); this.half.hear(parseHalfLines(lines)); });
    ipcMain.handle(UNBOUND_INPUT_CHANNELS.camera, (event, what: unknown) => { owner(event); return !!this.wiring.camera && (what === undefined || this.wiring.camera(what)); }); // I-271: nothing: is it there
    wiring.room?.follow('box', () => this.giveWay());
    this.unsubscribeScreen = this.wiring.screen?.subscribe(view => this.sendTo(UNBOUND_INPUT_CHANNELS.screenState, view)) ?? (() => {});
  }

  /** `panel`: a right click on her: the box opens with the senses panel open (`rect` is already the taller size). `refill`: a line that did not go out. */
  open(rect: Rect, panel = false, refill?: BoxRefill): void {
    const fresh = !this.win || this.win.isDestroyed(), unsent = this.refill; // `unsent`: given to a page that has not had it yet
    if (refill) this.standing = { ...joinMarked([refill, ...(this.standing ? [this.standing] : [])], ' '), hint: refill.hint, ...(refill.moved ? { moved: true as const } : {}) };
    if (refill) this.half.refilled();
    this.lastRect = rect; this.lastPanel = panel; this.retried = false;
    this.refill = fresh ? this.standing : refill ? joined(refill, unsent) : unsent; // a new page has nothing: all that stood in the old one, and this
    this.panelOpen = panel; this.closedY = null;
    this.openNow(rect, panel);
  }

  /**
   * 2026-12-24 (docs/claude/2026-12-24-bubble-page-comes-back.md): the window goes with its dead page (left there it stayed on top, empty).
   * A box that was open is opened again once; after that, and for a box that was away, the next open makes a new one.
   */
  private pageLost(win: BrowserWindow): void {
    if (this.win !== win) return;
    this.win = null;
    this.half.lost();
    if (!win.isDestroyed()) win.destroy();
    if (!this.wanted || this.retried || !this.lastRect) { this.wanted = false; this.wiring.stands?.(null); return; }
    this.retried = true; this.panelOpen = this.lastPanel; this.closedY = null; this.refill = this.standing;
    this.openNow(this.lastRect, this.lastPanel);
  }

  private openNow(rect: Rect, panel = false): void {
    const win = this.ensure();
    this.wanted = true;
    this.shownAt = Date.now();
    win.setBounds({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
    this.wiring.stands?.(rect);
    void this.loaded.then(() => {
      if (!this.wanted || this.win !== win || win.isDestroyed()) return;
      this.tellWhere(); // T-1991: again when the page comes up: it was not there to hear it before
      this.shownAt = Date.now();
      win.setAlwaysOnTop(true, 'screen-saver'); // above her window (companion level) and everything the user has open
      win.show();
      win.focus();
      win.webContents.focus();
      herWindowCameUp(); // the help card (I-117) stays in front of the box too
      const refill = this.refill; this.refill = null; // 2026-11-22: a line that did not go out comes back with the hint
      const to = (() => { try { return this.wiring.to?.(refill?.moved) ?? null; } catch { return null; } })(); // I-209 step 3: whose box
      const who = (() => { try { return this.wiring.who?.() ?? null; } catch { return null; } })();
      this.tellCast();
      try { win.webContents.send(UNBOUND_INPUT_CHANNELS.open, refill || to || who ? { language: currentUiLanguage(), ...(refill ? { text: refill.text, hint: refill.hint, ...(refill.pasted ? { pasted: refill.pasted } : {}), ...(refill.keep ? { keep: true } : {}), ...(refill.moved ? { moved: true } : {}) } : {}), ...(to ? { to } : {}), ...(who ? { who } : {}) } : currentUiLanguage()); } catch { /* closing */ }
      this.sendCallState(this.wiring.call.isOn());
      if (panel) this.sendTo(UNBOUND_INPUT_CHANNELS.panelOpen, true);
    });
  }

  /**
   * I-190: the panel opened (taller) or closed (back to the line). It grows downward and moves up only as far as the work area needs; closing
   * puts the line back where it was.
   */
  private fitPanel(open: boolean): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const bounds = win.getBounds(), area = screen.getDisplayMatching(bounds).workArea;
    const height = open ? Math.min(INPUT_PANEL_SIZE.height, area.height - 16) : INPUT_BOX_SIZE.height; // T-1991: never taller than the screen
    this.panelOpen = open;
    if (bounds.height === height) return;
    let y = bounds.y;
    if (open) {
      const bottom = area.y + area.height - 8;
      if (y + height > bottom) { this.closedY = y; y = Math.max(area.y + 8, bottom - height); }
    } else if (this.closedY !== null) { y = this.closedY; this.closedY = null; }
    const want = { x: bounds.x, y, width: bounds.width, height };
    this.put(win, this.wiring.room?.place('box', want, area) ?? want);
  }

  /** T-1991: the help card came up on top of the box: it steps aside, once. */
  private giveWay(): void {
    const win = this.win, room = this.wiring.room;
    if (!room || !win || win.isDestroyed() || !this.wanted) return;
    const bounds = win.getBounds();
    const next = room.place('box', bounds, screen.getDisplayMatching(bounds).workArea);
    if (next.x !== bounds.x || next.y !== bounds.y) this.put(win, next);
  }

  private put(win: BrowserWindow, rect: Rect): void {
    const at = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
    win.setBounds(at);
    if (this.lastRect) this.lastRect = at;
    this.tellWhere();
  }
  private tellWhere(): void { const win = this.win; if (win && !win.isDestroyed() && this.wanted) this.wiring.stands?.(win.getBounds()); }

  private sendTo(channel: string, value: unknown): void {
    const win = this.win;
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) { try { win.webContents.send(channel, value); } catch { /* closing */ } }
  }

  /** Who there is, to the page (also while it is hidden: a half line of one who is gone is dropped now, not at the next open). */
  tellCast(): void {
    try { const cast = this.wiring.cast?.(); if (cast) { this.half.cast(cast.main, cast.ids); this.sendTo(UNBOUND_INPUT_CHANNELS.cast, cast); } } catch { /* the cards are not ready */ }
  }

  private sendCallState(on: boolean): void {
    const win = this.win;
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) { try { win.webContents.send(UNBOUND_INPUT_CHANNELS.callState, on); } catch { /* closing */ } }
  }

  /** Step 4: the box is on screen (you are typing to her). */
  isOpen(): boolean { const win = this.win; return !!win && !win.isDestroyed() && win.isVisible(); }

  close(): void {
    this.wanted = false;
    this.wiring.stands?.(null);
    const win = this.win;
    if (win && !win.isDestroyed() && win.isVisible()) win.hide();
  }

  /** She is leaving the full screen: what stands half typed goes to the small window. true: all the box held went. */
  carry(): boolean { const took = this.half.carry(this.wiring.home); if (took) this.standing = null; return took; }

  destroy(): void {
    this.wanted = false; this.standing = null;
    this.wiring.stands?.(null);
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  /** The app is quitting: the window goes and the requests are no longer answered. */
  dispose(): void {
    this.destroy();
    this.unsubscribeCall();
    this.unsubscribeScreen();
    for (const channel of this.handlers) ipcMain.removeHandler(channel);
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const { page } = this.wiring;
    const win = new BrowserWindow(inputWindowOptions({ x: 0, y: 0, width: 320, height: 78 }, path.join(page.electronDir, UNBOUND_INPUT_PRELOAD)));
    joinEverySpace(win); // I-272: macOS only
    this.win = win;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('will-attach-webview', event => event.preventDefault());
    win.on('blur', () => {
      if (this.win !== win || !this.wanted || Date.now() - this.shownAt < BLUR_GRACE_MS) return;
      this.wanted = false;
      this.wiring.stands?.(null);
      if (!win.isDestroyed()) win.hide();
    });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => { if (isMainFrame) console.error(`Unbound input box page failed: ${code} ${description} ${url}`); });
    win.webContents.on('render-process-gone', (_event, details) => { console.error(`Unbound input box page process gone: ${details.reason}`); this.pageLost(win); });
    this.loaded = (async () => {
      if (page.devUrl) await win.loadURL(new URL(UNBOUND_INPUT_PAGE, page.devUrl.endsWith('/') ? page.devUrl : `${page.devUrl}/`).href);
      else await win.loadFile(path.join(page.distDir, UNBOUND_INPUT_PAGE));
    })().catch(error => {
      // A page that did not load is no use: drop the window; if the box was wanted, one more try with a fresh window (a load
      // that fails once, seen in the smoke under load, usually works the second time), else the next click makes a fresh one.
      console.error('Unbound input box did not load', error);
      this.pageLost(win); // already replaced when its process went first
    });
    return win;
  }
}

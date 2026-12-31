import { BrowserWindow, ipcMain, screen, type IpcMainEvent, type WebContents } from 'electron';
import path from 'node:path';
import { PET_TOPMOST_LEVEL } from './pet-topmost';
import { getEmoji, type EmojiId, type EmojiMiss, type EmojiWay } from '../../shared/stage/single-emoji';
import { runMs } from '../../shared/foundation/run-clock';
import type { EmojiHead } from '../../shared/stage/emoji-place';
import { EMOJI_SURFACE_SIZE, layoutEmoji, type EmojiPlacement, type EmojiRect } from './single-emoji-layout';
import { EMOJI_SHOW_MS, pictureInTime, type SingleEmojiCue } from './single-emoji-cues';

// Static, textContent-only surface. Its isolated preload can receive catalog IDs
// but exposes no invoke/send, desktop API, file, window, image or provider access.
const HTML = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src data:; script-src &#39;unsafe-inline&#39;; style-src &#39;unsafe-inline&#39;">'
 + '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent;pointer-events:none;user-select:none}body{display:grid;place-items:center}#glyph{font:76vmin/1 "Segoe UI Emoji",sans-serif;transition:opacity 240ms ease,scale 300ms cubic-bezier(.2,1.35,.4,1)}.off #glyph{opacity:0;scale:.55}img{width:96vmin;height:96vmin;object-fit:contain}</style><span id="glyph"></span>'
 + '<script>var current=null;window.singleEmoji.onPhase(function(p){document.body.className=p==="in"?"":"off";});window.singleEmoji.onCue(function(v){current=v?v.token:null;var root=document.getElementById("glyph");document.body.className="off";root.replaceChildren();if(!v)return;var done=function(){if(current!==v.token)return;requestAnimationFrame(function(){requestAnimationFrame(function(){if(current===v.token)window.singleEmoji.presented(v.token);});});};var plain=function(){root.textContent=v.glyph;done();};if(v.png){var im=new Image();im.onload=function(){if(current!==v.token)return;root.replaceChildren(im);done();};im.onerror=function(){if(current===v.token)plain();};im.src=v.png;}else plain();});</script>';
/**
 * At a fractional display scale the system rounds the rectangle it is given (80 x 80 asked, 80 x 81 made, beside a window whose edge falls
 * between pixels: at the right of the screen, 2026-11-30). Compared exactly, the surface was placed again for ever and the emoji never showed.
 * Two units are far inside the 14 it keeps from everything.
 */
const ROUNDING = 2;
/** How long before its end it starts to ease out (the page's own transition). */
export const EMOJI_EASE_MS = 260;
/**
 * A hidden window does not always draw (measured on Electron 45, docs/claude/2026-12-01-emoji-not-shown.md): one that was hidden before it was
 * ever shown never draws a frame, nor does one that was hidden while the graphics process went away. Waiting for its drawing before opening it
 * would then wait for ever, so after this long it is opened all the same: empty (its page is at nothing until the 'in' phase), it draws at once.
 */
export const EMOJI_OPEN_MS = 250;
/** Open and still not drawn: the window is made again, once for each emoji. */
export const EMOJI_REBUILD_MS = 900;
/** A page that has been loading for longer than this is not waited for any more: the next emoji makes a new window. */
export const EMOJI_LOAD_MS = 5_000;
/** With less time left than this it does not go to another place beside her any more: it eases out where it is. */
const LAST_MOVE_MS = 700;
const sameSpot = (a: EmojiRect, b: EmojiRect): boolean => Math.abs(a.x - b.x) <= ROUNDING && Math.abs(a.y - b.y) <= ROUNDING
  && Math.abs(a.width - b.width) <= ROUNDING && Math.abs(a.height - b.height) <= ROUNDING;
const URL = 'data:text/html;charset=utf-8,' + encodeURIComponent(HTML) + '#soft-hearts-single-emoji';

export class SingleEmojiWindow {
  private window: BrowserWindow | null = null;
  private cue: SingleEmojiCue | null = null;
  private ready = false;
  private imagePending=false;
  private png:string|null=null;
  private disposed = false;
  private kept: EmojiPlacement | null = null;
  private renderSerial = 0;
  private renderToken: string | null = null;
  private paintedToken: string | null = null;
  private sentCueId: string | null = null;
  /** The drawing the window was opened for before it was drawn. */
  private openedToken: string | null = null;
  private shownCueId: string | null = null;
  private loadingSince = 0;
  private way: EmojiWay = 'ready';
  private waits: ReturnType<typeof setTimeout>[] = [];
  private readonly presented = (event: IpcMainEvent, token: unknown) => {
    try { this.presentCurrent(event, token); } catch { this.fail('window'); }
  };
  private presentCurrent(event: IpcMainEvent, token: unknown): void {
    const win = this.window, cue = this.cue;
    if (!win || win.isDestroyed() || !this.ready || !this.valid(cue) || typeof token !== 'string'
      || !this.renderToken || token !== this.renderToken || token === this.paintedToken || this.sentCueId !== cue.id
      || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame
      || win.webContents.getURL() !== URL || event.senderFrame.url !== URL) return;
    const layout = this.layout();
    if (!layout) { this.fail('no-place'); return; }
    // She moved meanwhile: it goes there before it can be seen (its page is at nothing until the 'in' below), without drawing again: drawing
    // again for each move could go on until its time was over.
    this.kept = layout;
    if (!sameSpot(win.getBounds(), layout.bounds)) win.setBounds(layout.bounds);
    this.paintedToken = this.renderToken;
    if (!win.isVisible()) win.showInactive();
    this.phase('in'); // from nothing to whole, once the window is really on screen
    const first = this.shownCueId !== cue.id;
    if (first) { this.stopWaiting(); this.shownCueId = cue.id; cue.expiresAt = this.now() + EMOJI_SHOW_MS; } // its time starts now
    if (this.easing) clearTimeout(this.easing);
    this.easing = setTimeout(() => { if (this.cue === cue) this.phase('out'); }, Math.max(0, cue.expiresAt - this.now() - EMOJI_EASE_MS));
    this.easing.unref?.();
    if (first) this.shown?.(cue.id, this.way);
  }
  private easing: ReturnType<typeof setTimeout> | null = null;
  private phase(phase: 'in' | 'out'): void {
    const win = this.window;
    if (win && !win.isDestroyed()) win.webContents.send('desk:single-emoji-phase', phase);
  }
  private readonly move = () => this.sync();
  private readonly lost = () => this.fail('hidden');
  private readonly restored = () => {
    this.lost();
    const child = this.window;
    setImmediate(() => { if (child && this.window === child && !this.cue && !child.isDestroyed() && child.isVisible()) child.hide(); });
  };
  private readonly closed = () => this.dispose();
  // Kept from construction: during the owner's 'closed' event the owner is already
  // destroyed and reading owner.webContents throws "Object has been destroyed".
  private readonly ownerContents: WebContents;
  constructor(private readonly owner: BrowserWindow, private readonly exclusions: () => EmojiRect[],
    private readonly context: () => string, private readonly now = runMs,private readonly imageFor?:(id:EmojiId)=>Promise<string|null>,
    /** It is on screen now (a preview's answer). */
    private readonly shown?: (cueId: string, way: EmojiWay) => void,
    /** Her head on the screen, or null while it is not in sight. */
    private readonly head?: () => EmojiHead | null,
    /** Better not over these (the control window while it is open). */
    private readonly soft?: () => EmojiRect[],
    /** It will not show (or no longer does): why. */
    private readonly gone?: (cueId: string, why: EmojiMiss) => void) {
    owner.on('move', this.move); owner.on('resize', this.move);
    owner.on('hide', this.lost); owner.on('minimize', this.lost);
    owner.on('restore', this.restored); owner.on('closed', this.closed);
    this.ownerContents = owner.webContents;
    this.ownerContents.on('did-start-loading', this.lost);
    this.ownerContents.on('render-process-gone', this.lost);
    screen.on('display-metrics-changed', this.move);
    screen.on('display-added', this.move); screen.on('display-removed', this.move);
    ipcMain.on('desk:single-emoji-presented', this.presented);
  }
  show(cue: SingleEmojiCue): true | EmojiMiss {
    try { return this.showCurrent(cue); } catch { this.clear(); return 'window'; }
  }
  private showCurrent(cue: SingleEmojiCue): true | EmojiMiss {
    if (!this.valid(cue)) { const why = this.invalidBecause(cue); this.clear(); return why; }
    this.clear();
    const layout = this.layout();
    if (!layout) return 'no-place';
    const current = this.cue = { ...cue }; this.kept = layout; this.way = 'ready';
    this.ensureWindow();
    // Never hide() a window that is not on screen: hidden before it was ever shown, it never draws (EMOJI_OPEN_MS above).
    if (this.imageFor) {
      const imageFor = this.imageFor;
      this.imagePending = true;
      if (this.window?.isVisible()) this.window.hide();
      void pictureInTime(() => imageFor(cue.catalogId)).then(png => { if (this.cue !== current) return; this.png = png; this.imagePending = false; this.sync(); });
    } else this.sync();
    return this.cue ? true : 'missed';
  }
  /** Why the one on its way is not on screen yet. */
  why(): EmojiMiss { return !this.ready ? 'page' : 'paint'; }
  private invalidBecause(cue: SingleEmojiCue): EmojiMiss {
    if (this.disposed || this.owner.isDestroyed()) return 'window';
    if (cue.context !== this.context()) return 'context';
    return !this.owner.isVisible() || this.owner.isMinimized() || !(this.owner.getOpacity() > 0) ? 'hidden' : this.why();
  }
  /** The surface gives its emoji up by itself. */
  private fail(why: EmojiMiss): void {
    const cue = this.cue;
    this.clear();
    if (cue) this.gone?.(cue.id, why);
  }
  private after(milliseconds: number, cue: SingleEmojiCue, step: () => void): void {
    const timer = setTimeout(() => { if (this.cue !== cue) return; try { step(); } catch { this.fail('window'); } }, milliseconds);
    timer.unref?.();
    this.waits.push(timer);
  }
  private stopWaiting(): void { for (const timer of this.waits) clearTimeout(timer); this.waits = []; }
  /** Not drawn while hidden: opened empty, where it goes, and it draws (EMOJI_OPEN_MS). */
  private open(): void {
    const win = this.window, cue = this.cue;
    if (!win || win.isDestroyed() || !this.ready || this.imagePending || !this.renderToken || this.paintedToken === this.renderToken || win.isVisible() || !this.valid(cue)) return;
    this.openedToken = this.renderToken;
    if (this.way === 'ready') this.way = 'opened';
    win.showInactive();
  }
  /** Open and still not drawn: a new window, for the same emoji. */
  private rebuild(): void {
    this.way = 'rebuilt';
    this.renderToken = this.paintedToken = this.openedToken = this.sentCueId = null;
    this.retireWindow();
    this.ensureWindow();
  }
  private retireWindow(): void {
    const win = this.window;
    this.window = null; this.ready = false;
    if (win && !win.isDestroyed()) win.destroy();
  }
  clear(): void {
    this.stopWaiting();
    this.cue = null; this.kept = null;this.png=null;this.imagePending=false;
    this.renderToken = this.paintedToken = this.openedToken = this.sentCueId = this.shownCueId = null;
    if (this.easing) clearTimeout(this.easing);
    this.easing = null;
    try { if (this.window && !this.window.isDestroyed() && this.window.isVisible()) this.window.hide(); } catch { /* Already retired. */ }
  }
  private layout(): EmojiPlacement | null {
    const owner = this.owner.getBounds();
    return layoutEmoji(owner, screen.getDisplayMatching(owner).workArea, this.exclusions(), this.head?.() ?? null, this.kept, this.soft?.() ?? []);
  }
  private valid(cue: SingleEmojiCue | null): cue is SingleEmojiCue {
    return !this.disposed && !!cue && !!getEmoji(cue.catalogId) && cue.context === this.context()
      && Number.isFinite(cue.expiresAt) && cue.expiresAt > this.now() && cue.expiresAt <= this.now() + 5_000
      && !this.owner.isDestroyed() && this.owner.isVisible() && !this.owner.isMinimized() && this.owner.getOpacity() > 0;
  }
  sync(): void {
    try { this.syncCurrent(); } catch { this.fail('window'); }
  }
  private syncCurrent(): void {
    const cue = this.cue;
    if (!cue) return; // No per-frame native work while this optional surface is idle.
    if (!this.valid(cue)) { this.fail(this.invalidBecause(cue)); return; }
    if(this.imagePending)return;
    const on = this.window;
    if (on && !on.isDestroyed() && this.shownCueId === cue.id && this.paintedToken && on.isVisible()) {
      // (I-265): on screen, it keeps its place and size until it is gone,
      // over her (or what comes to it) rather than moving. Only her topmost style is followed (see below).
      this.level(on);
      return;
    }
    const layout = this.layout();
    if (!layout) { this.fail('no-place'); return; } // Permanently discard; no later auto-resume.
    const win = this.window;
    if (!win || win.isDestroyed() || !this.ready) return;
    if (win.webContents.getURL() !== URL || win.webContents.mainFrame.url !== URL) { this.ready = false; this.loadingSince = -Infinity; this.fail('page'); return; } // not our page any more: the next emoji makes a new window
    const follows = this.kept?.slot === layout.slot;
    // Its time is nearly over: no second easing in somewhere else for a moment.
    if (!follows && this.shownCueId === cue.id && cue.expiresAt - this.now() < LAST_MOVE_MS) { this.phase('out'); return; }
    this.kept = layout;
    const changed = !sameSpot(win.getBounds(), layout.bounds);
    // Only when it differs, with the owner's level: a z-order call on this owned window drags her (the owner) up with it, so an
    // unconditional call here lifted her over later topmost windows on every emoji layout (electron/stage/pet-topmost.ts, I-062).
    // It differs only right after her own style changed; owned windows lose and regain the style together with her (measured).
    this.level(win);
    if (!changed && this.sentCueId === cue.id) return;
    // She moved and it stays in the same place beside her: it goes along, on screen (hiding it for each move made it flash).
    if (follows && this.sentCueId === cue.id && this.paintedToken && win.isVisible()) { win.setBounds(layout.bounds); return; }
    // Not drawn yet: only its place changes. The drawing on its way is still the one waited for (asked again for each move, it never came).
    if (this.sentCueId === cue.id && !this.paintedToken) { this.window?.setBounds(layout.bounds); return; }
    // To another place (or another emoji): hidden before the native geometry update, no transient paint at old overlapping bounds; it eases in there.
    if (win.isVisible()) win.hide();
    win.setBounds(layout.bounds);
    const firstDrawing = this.sentCueId !== cue.id;
    this.sentCueId = cue.id;
    this.renderToken = 'emoji-paint-' + ++this.renderSerial;
    this.paintedToken = null;
    win.webContents.send('desk:single-emoji-render', { catalogId: cue.catalogId, token: this.renderToken, png:this.png });
    this.after(EMOJI_OPEN_MS, cue, () => this.open());
    if (firstDrawing && this.way !== 'rebuilt') this.after(EMOJI_REBUILD_MS, cue, () => this.rebuild());
  }
  /** Her topmost style, only when it differs (see syncCurrent). */
  private level(win: BrowserWindow): void {
    if (win.isAlwaysOnTop() !== this.owner.isAlwaysOnTop()) win.setAlwaysOnTop(this.owner.isAlwaysOnTop(), PET_TOPMOST_LEVEL);
  }
  private ensureWindow(): void {
    // A window whose page failed or never finished loading is made again (until 2026-12-01 it stayed useless until the app was started again).
    if (this.window && !this.window.isDestroyed()) { if (this.ready || this.now() - this.loadingSince < EMOJI_LOAD_MS) return; this.retireWindow(); }
    this.loadingSince = this.now();
    const win = this.window = new BrowserWindow({
      parent: this.owner, show: false, width: EMOJI_SURFACE_SIZE, height: EMOJI_SURFACE_SIZE,
      transparent: true, backgroundColor: '#00000000', frame: false,
      focusable: false, resizable: false, movable: false, hasShadow: false,
      skipTaskbar: true, title: 'soft hearts · 表情', paintWhenInitiallyHidden: true,
      webPreferences: { preload: path.join(__dirname, 'single-emoji-preload.cjs'),
        contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
        // Only two event-scoped rAF callbacks; no idle animation/timer. Hidden
        // reuse must paint the new glyph before show, rather than deadlock rAF.
        backgroundThrottling: false },
    });
    win.setIgnoreMouseEvents(true);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('will-attach-webview', event => event.preventDefault());
    win.on('show', () => { if (!this.valid(this.cue) || !this.renderToken || (this.paintedToken !== this.renderToken && this.openedToken !== this.renderToken)) win.hide(); });
    win.webContents.on('did-finish-load', () => {
      if (this.disposed || this.window !== win || win.webContents.getURL() !== URL) return;
      this.ready = true; this.sync();
    });
    const failed = () => { if (this.window === win) { this.ready = false; this.loadingSince = -Infinity; this.fail('page'); } };
    win.webContents.on('did-fail-load', failed); win.webContents.on('render-process-gone', failed);
    win.webContents.on('did-start-loading', () => { if (this.ready) failed(); });
    win.on('closed', () => { if (this.window === win) { this.window = null; this.ready = false; this.fail('window'); } });
    void win.loadURL(URL).catch(failed);
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.clear();
    this.owner.removeListener('move', this.move); this.owner.removeListener('resize', this.move);
    this.owner.removeListener('hide', this.lost); this.owner.removeListener('minimize', this.lost);
    this.owner.removeListener('restore', this.restored); this.owner.removeListener('closed', this.closed);
    // Plain listener removal; safe even when the owner and its contents are already destroyed.
    this.ownerContents.removeListener('did-start-loading', this.lost);
    this.ownerContents.removeListener('render-process-gone', this.lost);
    screen.removeListener('display-metrics-changed', this.move);
    screen.removeListener('display-added', this.move); screen.removeListener('display-removed', this.move);
    ipcMain.removeListener('desk:single-emoji-presented', this.presented);
    const win = this.window; this.window = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}

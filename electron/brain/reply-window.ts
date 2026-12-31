import { BrowserWindow, ipcMain, screen, type IpcMainEvent } from 'electron';
import { hideMeansGone, minimizedAway } from '../../shared/foundation/step-away';
import {CompletedPrefixProof, type CompletedPrefixBody} from '../voice';
import { PET_TOPMOST_LEVEL } from '../stage';
import path from 'node:path';
import { watchPage, type PageHostWindow } from '../foundation/page-life/host';
import { PAGE_LIFE_KNOBS, type PageLife, type PageLifeRow } from '../foundation/page-life/plan';
import { headFromLips } from '../../shared/stage';
import type { ReplyAnchor, ReplyBounds, ReplyLayout, ReplySide } from './reply-layout';
import { ReplyPlacementKeeper } from './reply-keeper';
import { ReplyLifetime } from './reply-lifetime';
import { REPLY_HTML } from './reply-html';
import { validateReplyUpdate } from './reply-input';
import { ReplyPresentation } from './reply-presentation';
import type { PetReplyPieces } from '../../shared/foundation/pet-reply';
import { replyLingerWithoutMood } from '../../shared/behaviors/reply-linger/choose';
import { safeLingerMs } from '../../shared/behaviors/reply-linger/perform';
import { REPLY_LINGER_KNOBS } from '../../shared/behaviors/reply-linger/knobs';
import type { PetReplyLingerAnswer, ReplyLingerBubble } from '../../shared/behaviors/reply-linger/interface';

/** Developer timing only: told when reply text reaches and is painted by the native bubble. No authority. */
export interface ReplySurfaceObserver { rendered(text: string): void; painted(text: string): void }

/** What the app adds to the watch on the bubble's page (electron/wiring/page-life-wiring.ts watchBubblePage). */
export interface ReplyPagePorts { closing(): boolean; record(row: PageLifeRow): void }
const REPLY_URL = `data:text/html;charset=utf-8,${encodeURIComponent(REPLY_HTML)}#soft-hearts-reply`;
interface NextPresentationWaiter {
  expectedText: string;
  afterRevision: number;
  started: boolean;
  resolve(value: boolean): void;
  controller: AbortController;
  signal?: AbortSignal;
  onAbort(): void;
  timer?: ReturnType<typeof setTimeout>;
}
interface ConfirmedPresentation {
  window: BrowserWindow;
  recipient: BrowserWindow['webContents'];
  token: string;
  text: string;
  signal?: AbortSignal;
}

/** A text-only auxiliary window avoids clipping, moving or widening the MMD viewport. */
export class PetReplyWindow {
  private window: BrowserWindow | null = null;
  private ready = false;
  private disposed = false;
  private text = '';
  private contentRevision = 0;
  private nextPresentation: NextPresentationWaiter | null = null;
  private waiting = false;
  private segmented = false;
  /** R27 display layout of the current text revision; never part of the receipt or speech proof. */
  private pieces: PetReplyPieces | null = null;
  private observer: ReplySurfaceObserver | null = null;
  private interactionOpacity = 1;
  /**
   * 2026-12-24 (docs/claude/2026-12-24-bubble-page-comes-back.md): the bubble's own page comes back as her window's does
   * (electron/foundation/page-life/). `ends`: when it ended lately; `stoppedAt`: when it ended too often and was left alone (undefined: it comes back by itself).
   */
  private life: PageLife | null = null;
  private stoppedAt: number | undefined;
  private readonly ends = { ends: [] as number[] };
  private pages: ReplyPagePorts = { closing: () => false, record: () => {} };
  setPagePorts(ports: ReplyPagePorts): void { this.pages = ports; }
  /** The user asks to see her: a bubble that stopped coming back is tried again, earlier endings forgiven. */
  retryPage(): void { if (this.disposed || this.stoppedAt === undefined) return; this.stoppedAt = undefined; void this.life?.bring(); }
  /**
   * B06: bumped when a pat/feed fade
   * starts and when it ends. The fade invalidates the paint receipt (a faded
   * bubble proves nothing); the fade-in mints a fresh one for the same text, and
   * the prefix proof sees a new revision, so a sentence waiting for its proof
   * resumes instead of failing and cancelling the rest of the readout. A page that died moves it too (surfaceLost).
   */
  private fadeRevision = 0;
  /**
   * The click on her bubble (docs/claude/2026-12-21-long-reply-pace.md). `more`: there is text of this reply the bubble does not show
   * yet. `opened`: the user clicked, so the bubble can be scrolled while it stays. `hovered`: the pointer is over the bubble itself.
   * The window stays click-through except while (more || opened) and hovered.
   */
  private more = false;
  private opened = false;
  private hovered = false;
  private caught = '';
  private readonly pointer = (event: IpcMainEvent, over: unknown) => {
    if (!this.fromBubble(event) || typeof over !== 'boolean' || over === this.hovered) return;
    this.hovered = over && this.catchable();
    this.applyCatch(); this.trackSight();
  };
  private readonly open = (event: IpcMainEvent) => {
    if (!this.fromBubble(event) || !this.catchable() || !this.more || this.owner.isDestroyed()) return;
    this.opened = true;
    this.owner.webContents.send('desk:reply-reveal');
    this.sync();
  };
  private fromBubble(event: IpcMainEvent): boolean {
    const win = this.window;
    return !!win && !win.isDestroyed() && !win.webContents.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame
      && event.senderFrame?.url === REPLY_URL && win.webContents.getURL() === REPLY_URL;
  }
  private catchable(): boolean { return (this.more || this.opened) && this.interactionOpacity > 0 && (this.waiting || !!this.text.trim()); }
  /** The mouse passes through, always but when the pointer is on a bubble that has something to give. */
  private applyCatch(): void {
    const win = this.window;
    if (!win || win.isDestroyed()) return;
    const catchable = this.catchable();
    if (!catchable) this.hovered = false;
    const next = `${catchable}:${this.hovered}`;
    if (next === this.caught) return;
    this.caught = next;
    if (catchable) win.setIgnoreMouseEvents(!this.hovered, { forward: true }); else win.setIgnoreMouseEvents(true);
  }
  private sentText: string | undefined;
  private anchor: ReplyAnchor = { x: 0, y: 0, visible: false };
  private side?: ReplySide;
  /** T-253 (docs/claude/2026-11-19-control-window-avoid.md): the control window's rectangle to keep clear, read on every layout; never stored. */
  private avoidSource: (() => ReplyBounds | readonly ReplyBounds[] | null) | null = null;
  /** The side and spot this reply keeps while it is on screen (electron/brain/reply-keeper.ts; docs/claude/2026-11-21-bubble-placement.md); released when the reply goes. */
  private readonly keeper = new ReplyPlacementKeeper();
  setAvoidSource(source: (() => ReplyBounds | readonly ReplyBounds[] | null) | null): void { this.avoidSource = source; this.keeper.forgetAvoid(); }
  private emojiLayoutListener: (() => void) | null = null;
  /** Host-only planned AND still-visible native bounds, for a separate glyph
   * surface. Neither renderer can place a window or move the other surface. */
  setEmojiLayoutListener(listener: () => void): void { this.emojiLayoutListener = listener; }
  private windowListener: ((win: BrowserWindow) => void) | null = null;
  /** The bubble's window, each time it is made (at the first line; again only once it was closed: a dead page is loaded again in the same window). */
  setWindowListener(listener: (win: BrowserWindow) => void): void { this.windowListener = listener; }
  emojiExclusions(): Array<{ x: number; y: number; width: number; height: number }> {
    const bounds = [];
    const planned = this.currentLayout()?.bounds;
    if (planned) bounds.push({ ...planned });
    if (this.window && !this.window.isDestroyed() && this.window.isVisible()) bounds.push(this.window.getBounds());
    return bounds;
  }
  /** 2026-11-30: her head on the screen (DIP), from where her page last said her lips are; null while she or it is not in sight (the standalone emoji). */
  headOnScreen(): { x: number; y: number; r: number } | null {
    const { x, y, visible, radius } = this.anchor;
    if (this.disposed || !visible || !radius || this.owner.isDestroyed() || !this.owner.isVisible() || this.owner.isMinimized()) return null;
    const owner = this.owner.getBounds(), head = headFromLips({ x, y, radius });
    return { ...head, x: owner.x + head.x, y: owner.y + head.y };
  }
  private readonly presentation = new ReplyPresentation();
  private lastConfirmed: ConfirmedPresentation | null = null;
  private completedPrefixPaint:ConfirmedPresentation|null=null;
  private readonly completedPrefixProof=new CompletedPrefixProof({
    snapshot:()=>{
      const win=this.window;
      if(this.pageGone())return {text:'',revision:this.contentRevision+this.fadeRevision,ownerCurrent:true,ready:false};
      // c642: her face out of the picture for a moment hides the bubble; that is waited for (proofWaitMs), not the end of the reading.
      const ownerCurrent=(!this.disposed&&!this.owner.isDestroyed()&&this.owner.isVisible()&&!this.owner.isMinimized()&&this.owner.getOpacity()>0
        &&(!win||!this.ready||this.waiting||!this.text.trim()||(!win.isDestroyed()&&(!this.anchor.visible||win.isVisible())&&!win.isMinimized()
          &&win.webContents.getURL()===REPLY_URL&&win.webContents.mainFrame.url===REPLY_URL)))||this.ownerAway();
      return {text:this.text,revision:this.contentRevision+this.fadeRevision,ownerCurrent,
        ready:ownerCurrent&&this.ready&&!this.waiting&&!this.segmented&&!!this.currentLayout()&&this.interactionOpacity>0&&this.actuallyVisible()};
    },
    following:()=>this.followingText(),
    lost:()=>this.bubbleLost(),
    current:text=>this.isCompletedPrefixCurrent(text),
    waitExact:async(text,signal)=>{
      const shown=await this.waitForPresentation(text,signal),proof=this.lastConfirmed;
      if(shown&&proof&&this.proofCurrent(proof,text))this.completedPrefixPaint={...proof,signal:undefined};
      return shown&&this.isCompletedPrefixCurrent(text);
    },
  });
  private readonly lifetime = new ReplyLifetime(() => this.clear());
  private readonly move = () => this.sync();
  /** She goes out to the full screen while she reads this (electron/unbound/read-on.ts): the bubble keeps its words for when she is home. */
  private leaving: () => boolean = () => false;
  setLeaving(leaving: () => boolean): void { this.leaving = leaving; }
  /** What this bubble holds, in sight or not. */
  get words(): string { return this.text; }
  /** Put away: her words go. Only out of sight on a Mac (minimized, or covered by another window): kept, and up again when she shows. */
  private readonly hidden = () => {
    if (hideMeansGone(this.owner, process.platform === 'darwin') && !this.leaving()) { this.outOfSight = false; this.clear(); return; }
    this.outOfSight = true; this.minimized();
  };
  private outOfSight = false;
  private readonly shown = () => { if (this.outOfSight && !this.owner.isMinimized()) this.restored(); };
  /**
   * I-171: a minimize is a step away, not a hide (docs/claude/2026-11-21-i171-minimize-keeps-her.md). Her words and the reply's
   * place in its lifetime are kept; the bubble's native window goes with its owner and its countdown waits (trackSight), and the
   * paint proofs of the reply are void until it is shown again. A hide to the tray still clears (`hidden`).
   */
  private readonly minimized = () => { this.invalidatePresentation(); this.trackSight(); };
  /**
   * 2026-12-21: the companion page, which alone fills this bubble, is dead: no bubble will come up for this reply, so her voice waits for
   * none (what it reads is in the chat). A page that is back fills it again (electron/foundation/page-life/), and is waited for as ever.
   */
  private pageGone(): boolean { try { return !this.disposed && !this.owner.isDestroyed() && this.owner.webContents.isCrashed(); } catch { return false; } }
  /** Her page died under this reply: the page that comes back does not put a finished reply up again. Until there are new words. */
  private died = false;
  private readonly pageDied = () => { this.died = true; this.completedPrefixProof.changed(); };
  bubbleLost(): boolean { return !this.disposed && (this.died || this.pageGone() || (this.stoppedAt !== undefined && this.ownerShown())); }
  /** A bubble that stopped coming back is not waited for only while she is in sight (or minimized): from the tray nothing is read, as ever. */
  private ownerShown(): boolean { return this.ownerAway() || (!this.owner.isDestroyed() && this.owner.isVisible() && !this.owner.isMinimized() && this.owner.getOpacity() > 0); }
  /** I-174 item 9 (user: she finishes saying and reading): her window only minimized, this reply's words kept for its return. */
  private ownerAway(): boolean { return !this.disposed && minimizedAway(this.owner); }
  private readonly restored = () => {
    this.outOfSight = false;
    if (this.hasContent()) this.returned(); else this.clear(); // I-171: what she was saying is still there; nothing to keep: as before
    const win = this.window;
    // Windows restores owned HWNDs after the parent's restore event, without a
    // second Electron show event. Re-hide after that native operation unwinds.
    setImmediate(() => { if (win && this.window === win && !win.isDestroyed() && !this.hasContent()) win.hide(); });
  };
  private readonly closed = () => this.dispose();
  /** The window is back with her words kept: a fresh paint proof for the same text, then shown at her face (the countdown runs again from what was left). */
  private returned(): void {
    const win = this.window;
    if (win && !win.isDestroyed() && !this.waiting && this.text.trim()) { this.lastConfirmed = null; this.completedPrefixPaint = null; this.presentation.begin(this.text, win.webContents); }
    this.sync();
  }
  private readonly presented = (event: IpcMainEvent, token: unknown) => {
    const win = this.window;
    if (!win || win.isDestroyed() || win.webContents.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame
      || event.senderFrame?.url !== REPLY_URL || win.webContents.getURL() !== REPLY_URL) return;
    if (this.presentation.acknowledge(token, win.webContents, this.actuallyVisible())) this.notify('painted');
    this.completedPrefixProof.changed();
  };
  /**
   * #5: `linger` decides how long a completed reply stays (electron/main.ts hands it MoodHost.decideReplyLinger, which adds her
   * mood and card). It is asked once per 'complete', with exactly what this window shows; its answer is the only lifetime.
   */
  constructor(private readonly owner: BrowserWindow, private readonly linger: (bubble: ReplyLingerBubble) => number = replyLingerWithoutMood) {
    owner.on('move', this.move); owner.on('resize', this.move);
    owner.on('hide', this.hidden); owner.on('minimize', this.minimized); owner.on('restore', this.restored); owner.on('show', this.shown);
    owner.on('closed', this.closed);
    owner.webContents?.on?.('render-process-gone', this.pageDied);
    ipcMain.on('desk:reply-presented', this.presented);
    ipcMain.on('desk:reply-pointer', this.pointer);
    ipcMain.on('desk:reply-open', this.open);
  }
  /**
   * Returns this reply's lifetime when `value` completes it, and while a completed reply is kept, how long it still stays
   * from now (its countdown runs only while it can be seen, Codex T-207 2C); the companion window keeps the same deadline from it
   * (src/stage/PetUI.ts).
   */
  update(value: unknown): PetReplyLingerAnswer | undefined {
    const answer = this.apply(value);
    this.trackSight();
    if (answer || this.disposed || this.waiting || !this.text.trim()) return answer;
    const left = this.lifetime.remaining();
    return left === undefined ? undefined : { lingerMs: Math.round(left) };
  }
  private apply(value: unknown): PetReplyLingerAnswer | undefined {
    const patch = validateReplyUpdate(value);
    if (this.disposed) return;
    if (patch.anchor) this.anchor = { ...patch.anchor };
    if (patch.anchor && Object.keys(patch).length === 1 && !this.hasContent()) { this.emojiLayoutListener?.(); return; } // 2026-11-30: no bubble on screen: only where her head is
    if (patch.state === 'hidden') { this.clear(); return; }
    if (patch.state === 'waiting' || patch.text) this.died = false;
    if (patch.state === 'waiting') { this.cancelNextPresentation(); if (!this.waiting) this.keeper.release(); }
    if (patch.state === 'waiting') { this.opened = false; this.more = false; } // a new reply
    if (patch.more !== undefined) this.more = patch.more;
    if (patch.opened) this.opened = true;
    const wasFaded = this.interactionOpacity <= 0;
    if (patch.interactionOpacity !== undefined) this.interactionOpacity = patch.interactionOpacity;
    const fadeEnded = wasFaded && this.interactionOpacity > 0;
    if (wasFaded !== this.interactionOpacity <= 0) this.fadeRevision++;
    if (patch.state !== undefined) this.waiting = patch.state === 'waiting';
    const segmentationChanged = patch.segmented !== undefined && this.segmented !== patch.segmented;
    if (patch.segmented !== undefined) this.segmented = patch.segmented;
    if (this.waiting) { this.text = ''; this.pieces = null; }
    else if (patch.text !== undefined) { this.text = patch.text; this.pieces = patch.pieces ? { mode: patch.pieces.mode, ends: [...patch.pieces.ends] } : null; this.contentRevision++; }
    if (patch.state === 'waiting' || patch.state === 'streaming') this.lifetime.streaming();
    let answer: PetReplyLingerAnswer | undefined;
    if (patch.state === 'complete') { const lingerMs = this.lingerFor(); this.lifetime.complete(lingerMs); answer = { lingerMs }; }
    if (!this.hasContent()) { this.cancelNextPresentation(); this.lastConfirmed = null;this.completedPrefixPaint=null;this.presentation.clear(); this.window?.hide();this.completedPrefixProof.changed(); return answer; }
    this.ensureWindow();
    if (this.waiting) { this.lastConfirmed = null; this.presentation.clear(); }
    else if ((patch.text !== undefined || segmentationChanged || fadeEnded) && this.window && !this.window.isDestroyed()) { this.lastConfirmed = null;this.completedPrefixPaint=null; this.presentation.begin(this.text, this.window.webContents); }
    this.sync();
    if (!this.waiting && patch.text !== undefined) this.acceptNextContent(patch.segmented === true);
    else if (segmentationChanged && this.nextPresentation?.started) this.cancelNextPresentation();
    this.completedPrefixProof.changed();
    return answer;
  }
  /** #5: nothing readable shows → nothing to linger over (the shortest; nothing asked or remembered). A throwing decider → the longest. */
  private lingerFor(): number {
    if (!this.text.trim()) return REPLY_LINGER_KNOBS.range[0];
    const pieces = this.pieces ? { mode: this.pieces.mode, ends: [...this.pieces.ends] } : null;
    try { return safeLingerMs(this.linger({ text: this.text, pieces, segmented: this.segmented })); } catch { return safeLingerMs(NaN); }
  }
  clear(): void { this.keeper.release(); this.completedPrefixProof.cancel();this.completedPrefixPaint=null;this.cancelNextPresentation(); this.lifetime.cancel(); this.lastConfirmed = null; this.presentation.clear(); this.text = ''; this.pieces = null; this.waiting = false; this.segmented = false; this.interactionOpacity = 1; this.more = this.opened = this.hovered = false; this.applyCatch(); if (this.window && !this.window.isDestroyed()) this.window.hide(); }
  /** The latency probe only (electron/brain/reply-latency.ts: developer mode, and the journal's first-character number); replaces any previous observer. */
  setObserver(observer: ReplySurfaceObserver | null): void { this.observer = observer; }
  private notify(kind: keyof ReplySurfaceObserver): void {
    if (!this.observer || this.waiting || !this.text.trim()) return;
    try { this.observer[kind](this.text); } catch { /* Timing must never affect presentation. */ }
  }
  /** Completed host body only; commit executes atomically with the current native proof. */
  waitForCompletedPrefix(fullBody:CompletedPrefixBody,minimumEnd:number,signal:AbortSignal,remainingMs:number,commit:(text:string)=>boolean):Promise<boolean>{
    return this.completedPrefixProof.wait(fullBody,minimumEnd,signal,remainingMs,commit);
  }
  /** Paint evidence can be reused while current; lease authority stays in the host plan. */
  isCompletedPrefixCurrent(text:string):boolean{return !!this.completedPrefixPaint&&this.proofCurrent(this.completedPrefixPaint,text);}
  /**
   * I-165: what this bubble holds on screen now for the reply being read: '' while it shows "……", its text once her voice reached some
   * of it, painted or not (no paint receipt is waited for: the voice starts on its own and the bubble follows); null when it cannot be seen.
   */
  followingText():string|null{
    if(this.pageGone()||this.stoppedAt!==undefined)return ''; // 2026-12-21; 2026-12-24: the bubble stopped coming back
    if(this.ownerAway())return this.text||(this.waiting?'':null); // I-174 item 9: minimized, her voice goes on; the bubble shows it on restore
    if(this.holdCurrent())return '';
    try{return !this.disposed&&!!this.text&&!this.owner.isDestroyed()&&this.owner.isVisible()&&!this.owner.isMinimized()&&this.owner.getOpacity()>0
      &&this.actuallyVisible()&&!!this.window&&this.window.webContents.getURL()===REPLY_URL?this.text:null;}catch{return null;}
  }
  /** I-165: the bubble is on screen at her face showing "……" (waiting, no text): the companion holds a reply's text back for her voice. */
  holdCurrent():boolean{
    const win=this.window;
    try{
      return !this.disposed&&this.waiting&&!this.text&&!!win&&!win.isDestroyed()&&this.ready&&win.isVisible()&&!win.isMinimized()&&win.getOpacity()>0
        &&win.getParentWindow()===this.owner&&this.interactionOpacity>0&&!this.owner.isDestroyed()&&this.owner.isVisible()&&!this.owner.isMinimized()
        &&this.owner.getOpacity()>0&&win.webContents.getURL()===REPLY_URL&&!!this.currentLayout();
    }catch{return false;}
  }
  /** Register before the broadcast; only a new explicit segmented text revision can satisfy this one-shot wait. */
  waitForNextPresentation(expectedText: string, signal?: AbortSignal): Promise<boolean> {
    if (this.disposed || this.nextPresentation || typeof expectedText !== 'string' || !expectedText.trim() || expectedText.length > 32000 || signal?.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
      const waiter: NextPresentationWaiter = { expectedText, afterRevision: this.contentRevision, started: false, resolve, controller: new AbortController(), signal, onAbort: () => this.finishNextPresentation(waiter, false) };
      this.nextPresentation = waiter;
      waiter.timer = setTimeout(() => this.finishNextPresentation(waiter, false), 5000);
      signal?.addEventListener('abort', waiter.onAbort, { once: true });
      if (signal?.aborted) waiter.onAbort();
    });
  }
  private acceptNextContent(segmented: boolean): void {
    const waiter = this.nextPresentation;
    if (!waiter || this.contentRevision <= waiter.afterRevision) return;
    if (waiter.started || !segmented || this.text !== waiter.expectedText) { this.finishNextPresentation(waiter, false); return; }
    waiter.started = true;
    const revision = this.contentRevision;
    const signal = waiter.signal ? AbortSignal.any([waiter.signal, waiter.controller.signal]) : waiter.controller.signal;
    void this.waitForPresentation(waiter.expectedText, signal).then(presented => {
      const current = this.nextPresentation === waiter && !signal.aborted && this.contentRevision === revision && this.isPresentationCurrent(waiter.expectedText);
      this.finishNextPresentation(waiter, presented && current);
    }, () => this.finishNextPresentation(waiter, false));
  }
  private finishNextPresentation(waiter: NextPresentationWaiter, value: boolean): void {
    if (this.nextPresentation !== waiter) return;
    this.nextPresentation = null;
    if (waiter.timer !== undefined) clearTimeout(waiter.timer);
    waiter.signal?.removeEventListener('abort', waiter.onAbort);
    if (!value) waiter.controller.abort();
    waiter.resolve(value);
  }
  private cancelNextPresentation(): void {
    if (this.nextPresentation) this.finishNextPresentation(this.nextPresentation, false);
  }
  /** Host-only exact-text receipt. It never waits for an absent anchor or creates/replays content. */
  async waitForPresentation(expectedText: string, signal?: AbortSignal): Promise<boolean> {
    const win = this.window;
    if (this.disposed || this.waiting || this.text !== expectedText || !win || win.isDestroyed() || !this.currentLayout() || this.interactionOpacity <= 0) return false;
    if (this.ready && !this.actuallyVisible()) { this.invalidatePresentation(); return false; }
    const recipient = win.webContents, token = this.presentation.currentToken(recipient);
    if (!token) return false;
    const presented = await this.presentation.waitForPresentation(expectedText, signal);
    const proof: ConfirmedPresentation = { window: win, recipient, token, text: expectedText, signal };
    if (!presented || !this.proofCurrent(proof, expectedText)) return false;
    this.lastConfirmed = proof;
    return true;
  }
  /** Synchronous host commit/TTS guard; never mints a revision or re-renders old text. */
  isPresentationCurrent(expectedText: string): boolean {
    const proof = this.lastConfirmed;
    if (!proof) return false;
    const current = this.proofCurrent(proof, expectedText);
    if (!current && proof.text === expectedText) this.lastConfirmed = null;
    return current;
  }
  private proofCurrent(proof: ConfirmedPresentation, expectedText: string): boolean {
    try {
      return !this.disposed && !proof.signal?.aborted && proof.text === expectedText && this.text === expectedText
        && this.window === proof.window && !proof.window.isDestroyed() && proof.window.webContents === proof.recipient
        && !proof.recipient.isDestroyed() && proof.recipient.getURL() === REPLY_URL && proof.recipient.mainFrame.url === REPLY_URL
        && this.presentation.isCurrent(proof.token, proof.recipient) && this.actuallyVisible();
    } catch { return false; }
  }
  private invalidatePresentation(): void { this.cancelNextPresentation(); this.lastConfirmed = null;this.completedPrefixPaint=null; this.presentation.invalidate();this.completedPrefixProof.changed(); }
  private hasContent(): boolean { return this.waiting || !!this.text.trim(); }
  private currentLayout(): ReplyLayout | null {
    if (this.disposed || this.owner.isDestroyed() || !this.hasContent() || !this.owner.isVisible() || this.owner.isMinimized() || this.owner.getOpacity() <= 0) return null;
    const owner = this.owner.getBounds();
    const mouth = { x: Math.round(owner.x + Math.max(0, Math.min(owner.width, this.anchor.x))), y: Math.round(owner.y + Math.max(0, Math.min(owner.height, this.anchor.y))) };
    const area = screen.getDisplayNearestPoint(mouth).workArea;
    let avoid: ReplyBounds | readonly ReplyBounds[] | null = null;
    try { avoid = this.avoidSource?.() ?? null; } catch { avoid = null; }
    return this.keeper.place(owner, this.anchor, area, this.side, this.waiting, avoid).layout;
  }
  private actuallyVisible(): boolean {
    const win = this.window;
    return !!win && !win.isDestroyed() && this.ready && !this.waiting && this.interactionOpacity > 0
      && win.isVisible() && !win.isMinimized() && win.getOpacity() > 0 && win.getParentWindow() === this.owner && !!this.currentLayout();
  }
  /**
   * #5 / Codex T-207 2C: the reply can be seen, so its lifetime counts: the bubble window is loaded and shown at her face. Its
   * own root cause was a countdown that started at 'complete' while the bubble could not show yet (window loading, no face on
   * screen), leaving it 167 ms once it did. A pat or feed fade does not stop the count (user-confirmed: fades never renew).
   */
  private canBeSeen(): boolean {
    const win = this.window;
    return !!win && !win.isDestroyed() && this.ready && !this.waiting && !!this.text.trim()
      && win.isVisible() && !win.isMinimized() && win.getOpacity() > 0 && win.getParentWindow() === this.owner && !!this.currentLayout();
  }
  private trackSight(): void { if (!this.disposed) this.lifetime.visible(this.canBeSeen() && !(this.opened && this.hovered)); } // she waits while you read what you opened
  sync(): void {
    this.place();
    this.trackSight();
  }
  /** Minimized while she reads on: its page keeps up with her words, so the first frame after a restore is the sentence she is at, not where she was. */
  private keepWords(win: BrowserWindow): void {
    if (!this.placed || !this.ready || this.waiting || !this.ownerAway()) return;
    win.webContents.send('desk:reply-render', { text: this.text, waiting: false, segmented: this.segmented, pieces: this.pieces, layout: this.placed,
      interactionOpacity: this.interactionOpacity, presentationToken: null, catch: false, opened: this.opened });
  }
  private placed: ReplyLayout | null = null;
  private place(): void {
    // Re-evaluate the other surface before moving/showing this reply. The
    // planned geometry is already current even while its native paint is late.
    this.emojiLayoutListener?.();
    if (!this.window || this.window.isDestroyed() || this.owner.isDestroyed()) return;
    const layout = this.currentLayout();
    if (!layout) { this.invalidatePresentation(); this.window.hide(); this.keepWords(this.window); return; }
    this.placed = layout;
    if (this.interactionOpacity <= 0) this.invalidatePresentation();
    if (!this.ready) { if (this.window.isVisible()) this.window.hide(); return; }
    this.side = this.keeper.side ?? layout.side;
    // Only when it differs: a z-order call on this owned window lifts her with it (electron/stage/pet-topmost.ts, I-062);
    // showInactive, hide and setBounds below do not.
    if (this.window.isAlwaysOnTop() !== this.owner.isAlwaysOnTop()) this.window.setAlwaysOnTop(this.owner.isAlwaysOnTop(), PET_TOPMOST_LEVEL);
    const current = this.window.getBounds();
    if (Object.entries(layout.bounds).some(([key, value]) => current[key as keyof typeof current] !== value)) this.window.setBounds(layout.bounds);
    this.applyCatch();
    const textChanged = this.text !== this.sentText;
    this.window.webContents.send('desk:reply-render', { ...(textChanged ? { text: this.text } : {}), waiting: this.waiting, segmented: this.segmented,
      pieces: this.waiting ? null : this.pieces, layout, interactionOpacity: this.interactionOpacity,
      presentationToken: this.waiting ? null : this.presentation.currentToken(this.window.webContents),
      catch: this.catchable(), opened: this.opened });
    this.sentText = this.text;
    if (textChanged) this.notify('rendered');
    if (!this.window.isVisible()) this.window.showInactive();
    this.completedPrefixProof.changed();
  }
  /**
   * Its page is gone (crashed, killed, out of memory, did not load). What it holds stays here and goes up again on the page that comes back.
   * The revision moves first, so a sentence waiting for its proof waits for that page: neither failed nor read twice.
   */
  private surfaceLost(win: BrowserWindow): void {
    this.fadeRevision++; this.ready = false; this.sentText = undefined; this.caught = ''; this.hovered = false;
    this.invalidatePresentation(); win.hide(); this.trackSight();
  }
  /** The page is loaded again: the same words, to be painted anew; what is left of a finished reply's time runs from when it shows. */
  private surfaceBack(win: BrowserWindow): void {
    if (this.disposed || this.window !== win || win.isDestroyed()) return;
    this.ready = true;
    if (!this.waiting && this.text.trim() && !this.presentation.currentToken(win.webContents)) this.presentation.begin(this.text, win.webContents);
    this.sync();
  }
  /** After the window's own listeners: what the dead page held is let go of before it is loaded again. */
  private watchSurface(win: BrowserWindow): void {
    const life = this.life = watchPage(win as unknown as PageHostWindow, {
      closing: () => this.disposed || this.pages.closing(),
      load: () => win.loadURL(REPLY_URL),
      record: row => this.pages.record(row),
      lost: () => {},
      loaded: () => this.surfaceBack(win),
      back: () => {},
      stopped: () => { this.stoppedAt = Date.now(); this.completedPrefixProof.changed(); }, // no notice in her window: her voice and the chat still have the words
      history: this.ends,
    });
    win.webContents.on('did-finish-load', () => life.stage(false)); // nothing to load after the document
  }
  private ensureWindow(): void {
    if (this.window && !this.window.isDestroyed()) {
      // Left alone for as long as those endings are counted: with new words it is tried again.
      if (this.stoppedAt !== undefined && Date.now() - this.stoppedAt >= PAGE_LIFE_KNOBS.recentMs) this.retryPage();
      return;
    }
    this.stoppedAt = undefined;
    this.ready = false;
    this.sentText = undefined;
    this.caught = ''; this.hovered = false;
    const win = this.window = new BrowserWindow({
      parent: this.owner, width: 1, height: 1, show: false, transparent: true,
      backgroundColor: '#00000000', frame: false, resizable: false, movable: false,
      focusable: false, hasShadow: false, skipTaskbar: true, title: 'soft hearts · 回复',
      webPreferences: { preload: path.join(__dirname, 'reply-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: true },
    });
    win.setIgnoreMouseEvents(true);
    this.windowListener?.(win);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('will-attach-webview', event => event.preventDefault());
    // Windows can automatically restore owned windows alongside their parent.
    win.on('show', () => { if (!this.currentLayout()) { this.invalidatePresentation(); win.hide(); } this.trackSight(); });
    win.on('hide', () => { if (this.window === win) { this.invalidatePresentation(); this.trackSight(); } });
    win.on('minimize', () => { if (this.window === win) { this.invalidatePresentation(); this.trackSight(); } });
    win.on('closed', () => { if (this.window === win) { this.completedPrefixProof.cancel();this.completedPrefixPaint=null;this.cancelNextPresentation(); this.lastConfirmed = null; this.presentation.clear(); this.window = null; this.life?.dispose(); this.life = null; this.ready = false; this.trackSight(); } });
    win.webContents.on('did-fail-load', () => { if (this.window === win) this.surfaceLost(win); });
    win.webContents.on('render-process-gone', () => { if (this.window === win) this.surfaceLost(win); });
    win.webContents.on('did-start-loading', () => { if (this.window === win && this.ready) { this.invalidatePresentation(); this.ready = false; win.hide(); } });
    win.webContents.on('destroyed', () => { if (this.window === win) { this.invalidatePresentation(); this.ready = false; this.trackSight(); } });
    this.watchSurface(win);
    void win.loadURL(REPLY_URL).then(() => {
      if (this.disposed || this.window !== win || win.isDestroyed()) return;
      this.ready = true; this.sync();
    }).catch(error => {
      if (this.disposed || this.window !== win) return;
      console.error('回答气泡无法打开：', error);
      this.surfaceLost(win); this.life?.gone('load-failed', (error as { errno?: unknown } | null)?.errno); // the watch only counts a failed load after one that worked
    });
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.clear(); this.life?.dispose(); this.life = null;
    this.presentation.dispose(); ipcMain.removeListener('desk:reply-presented', this.presented); ipcMain.removeListener('desk:reply-pointer', this.pointer); ipcMain.removeListener('desk:reply-open', this.open);
    this.owner.removeListener('move', this.move); this.owner.removeListener('resize', this.move);
    this.owner.removeListener('hide', this.hidden); this.owner.removeListener('minimize', this.minimized); this.owner.removeListener('restore', this.restored); this.owner.removeListener('show', this.shown); this.owner.removeListener('closed', this.closed);
    if (!this.owner.isDestroyed()) this.owner.webContents?.removeListener?.('render-process-gone', this.pageDied);
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
  }
}

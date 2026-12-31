/**
 * Unbound v1 step 2: the small things drawn beside her head (docs/claude/2026-11-15-unbound-v1-step2-typing.md): her reply bubble
 * (the whole reply, readable, following her), the line the user just sent (shown briefly), and the light for the senses in use (./senses-light.ts).
 * Text only through textContent. The bubble and the line take no mouse (pointer-events: none).
 */
import type { UnboundBubble } from '../../shared/unbound/scene';
import { readBubbleLingerMs } from '../../shared/brain';
import { renderReplyWaiting } from '../brain';
import type { HeadSpot } from '../../shared/unbound/typing';
import { BUBBLE_FADE_MS, placeBubbleSteady, type BubbleHold } from '../../shared/unbound/bubble-clear';
import type { Rect } from '../../shared/unbound/world';
import type { UnboundApi } from '../../electron/unbound/preload-api';
import { uiText } from '../foundation/ui-language';

const SAID_SHOW_MS = 3_500;
const SAID_MAX_CHARS = 60;
const NOTICE_SHOW_MS = 7_000;
const NOTICE_MAX_CHARS = 120;

interface Win { width: number; height: number }
/** Where a node is drawn now (window px), or null while it is not. Reads the layout: asked only while something must keep clear of it. */
const drawnAt = (node: HTMLElement): { x: number; y: number; width: number; height: number } | null => {
  if (node.hidden || node.style.visibility === 'hidden') return null;
  const { x, y, width, height } = node.getBoundingClientRect();
  return width > 0 && height > 0 ? { x, y, width, height } : null;
};

/** A voice flag that never comes back false stops holding the bubble after this long (the mouth's own limit). */
export const VOICE_HOLD_MAX_MS = 90_000;

/**
 * Her reply: the whole text (the newest part in view while it streams in), then it stays long enough to read, then fades.
 * Read-aloud (docs/claude/2026-11-15-unbound-read-aloud.md): it says exactly what it has on screen (`state`, for the host's
 * display proof), and while a voice is sounding a finished bubble waits instead of fading under her words.
 */
export class ReplyBubble {
  private readonly node: HTMLDivElement;
  private id = '';
  private text = '';
  /** The host's revision of `text` (UnboundBubble.rev); 0 until one arrives. */
  private rev = 0;
  private fading = false;
  private placed = false;
  /** A voice is sounding; `waiting` is the linger a finished bubble will take once it stops. */
  private voice = false;
  private waiting: number | null = null;
  /** How long this finished bubble stays, as the host decided (UnboundBubble.lingerMs): the same rule as the companion window's. */
  private lingerMs = 0;
  private voiceTimer: ReturnType<typeof setTimeout> | null = null;
  /** The running countdown is a finished bubble's linger (a voice may pause it), not a retraction. */
  private holdable = false;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private size: Win | null = null;
  /** The help card's window over this page (window px): the bubble stays out from under it. */
  private card: Rect | null = null;
  /** The card beside her (a setting card, 「带我去」), the same way. */
  private beside: Rect | null = null;
  /** T-1991: the box you type to her in, while it is up. */
  private box: Rect | null = null;
  private squeezed = false;
  private besideLeaving = false;
  /** T-2045: where this sentence stands against her head; null until it has been placed. */
  private hold: BubbleHold | null = null;
  /** The host holds some of this reply back for her voice; a click asks for it. `opened`: you did, so the bubble scrolls instead of following. */
  private held = false;
  private opened = false;
  /** Her reply is on its way and has no words yet: the small window's three dots (electron/unbound/reply-waiting.ts), until its first words or its end. */
  private thinking = false;
  /** The pointer is on the bubble: an opened one does not leave while you read it (as the small window's waits). */
  private over = false;
  constructor(parent: HTMLElement, showAll: () => void = () => {}) {
    this.node = parent.ownerDocument.createElement('div');
    this.node.className = 'unbound-bubble';
    this.node.hidden = true;
    parent.append(this.node);
    // Where the help card's window stands: the bubble hears it itself (the page's other listener on this channel only answers 'where').
    (parent.ownerDocument.defaultView as { unbound?: Pick<UnboundApi, 'onTyping'> } | null | undefined)?.unbound?.onTyping(command => { if (command?.type === 'card') this.keepClear(command.rect ?? null, command.beside, command.box, command.leaving); });
    // A press on the bubble is for the bubble: never a pull or a touch of her.
    for (const type of ['mousedown', 'mouseup', 'wheel']) this.node.addEventListener?.(type, event => event.stopPropagation(), { passive: true });
    this.node.addEventListener?.('mouseenter', () => this.point(true));
    this.node.addEventListener?.('mouseleave', () => this.point(false));
    this.node.addEventListener?.('click', event => {
      event.stopPropagation();
      if (!this.held || this.opened) return;
      this.opened = true; this.mark();
      this.point(this.over);
      showAll();
    });
  }
  private get reading(): boolean { return this.opened && this.over; }
  private point(on: boolean): void {
    this.over = on;
    if (this.reading) this.pauseLeaving(); else this.goOn();
  }
  private pauseLeaving(): void {
    if (this.hideTimer && this.holdable && !this.fading && !this.node.hidden) { this.clearTimer(); this.waiting ??= this.lingerMs; }
  }
  /** Nothing holds a finished bubble any more (no voice, no reader): its countdown runs. */
  private goOn(): void {
    const linger = this.waiting;
    if (this.voice || this.reading || linger === null) return;
    this.waiting = null;
    if (!this.node.hidden) this.later(linger, true);
  }
  private think(on: boolean): void {
    if (on === this.thinking) return;
    this.thinking = on; this.size = null;
    renderReplyWaiting(this.node, on);
    if (on) this.node.setAttribute('aria-label', uiText('正在等待回复'));
  }
  private mark(): void {
    this.node.classList[this.held && !this.opened ? 'add' : 'remove']('held');
    this.node.classList[this.opened ? 'add' : 'remove']('opened');
  }
  /** Distance from the pointer to a bubble that takes clicks (px; 0 and below on it; Infinity while it takes none). */
  distance(px: number, py: number): number {
    const r = this.held || this.opened ? this.where() : null;
    return r ? Math.hypot(Math.max(r.x - px, 0, px - (r.x + r.width)), Math.max(r.y - py, 0, py - (r.y + r.height))) : Infinity;
  }
  /** A reply is on screen (the frame-rate governor keeps the full rate while she speaks). */
  get shown(): boolean { return !this.node.hidden; }
  where() { return drawnAt(this.node); }
  /** The text on screen now (for the speech's proof and the tests). */
  get current(): string { return this.node.hidden ? '' : this.text.trim(); }
  receive(bubble: UnboundBubble): void {
    if (bubble.type === 'waiting' && bubble.id === this.id) return; // it has begun (or ended) already
    const ends = bubble.type === 'done' || bubble.type === 'error', another = bubble.id !== this.id;
    if (another && ends && !bubble.opens) return; // an older reply's late end is not this one's (it carries no words)
    if (another) { this.id = bubble.id; this.text = ''; this.rev = 0; this.held = this.opened = this.over = false; this.hold = null; this.mark(); }
    if (another && ends) { this.later(0, false); return; } // a new reply that said nothing: the last one's words leave the screen
    if (bubble.type === 'waiting') { this.think(true); this.show(); this.clearTimer(); this.waiting = null; return; }
    if (bubble.type === 'delta' && bubble.hold === true && !bubble.text && !this.text) {
      // I-165: her reply is on its way and will be shown as her voice reaches it: "……" until then (never empty, nothing to prove).
      this.think(false); // her words are here, waiting for her voice: no longer thinking
      this.rev = 0; this.node.textContent = '……'; this.size = null; this.held = true; this.mark();
      this.show(); this.clearTimer(); this.waiting = null;
      return;
    }
    if (bubble.type === 'delta') {
      this.text += bubble.text;
      this.rev = Number.isSafeInteger(bubble.rev) && (bubble.rev as number) > 0 ? bubble.rev as number : 0; // no revision: nothing to prove
      const shown = this.text.trim();
      if (this.thinking && !shown) return; // still not a word
      this.think(false);
      this.node.textContent = shown;
      this.size = null;
      if (shown) { this.show(); this.clearTimer(); this.waiting = null; if (!this.opened) this.node.scrollTop = this.node.scrollHeight; }
    } else if (this.thinking) this.later(0, false); // it ended without a word (stopped, failed, only performed): the dots fade
    else if (bubble.type === 'done') {
      this.held = false; this.mark(); // everything has been sent
      this.lingerMs = readBubbleLingerMs(bubble.lingerMs); this.later(this.lingerMs, true); }
    else { this.held = this.opened = false; this.mark(); this.later(0, false); }
  }
  keepClear(card: Rect | null, beside = false, box = false, leaving = false): void {
    if (box) this.box = card; else if (beside) { this.beside = card; this.besideLeaving = leaving; } else this.card = card;
  }
  /** T-2045: the windows open over her screen now (the help card, the box you type in, the card beside her): she keeps her face out from under them. */
  cardsUp(): { open: Rect[]; leaving: Rect[] } {
    const up = (rect: Rect | null): rect is Rect => !!rect;
    return { open: [this.card, this.box, this.besideLeaving ? null : this.beside].filter(up), leaving: [this.besideLeaving ? this.beside : null].filter(up) };
  }
  private squeeze(room: Win | undefined): void {
    if (!room && !this.squeezed) return;
    this.squeezed = !!room;
    this.node.style.maxWidth = room ? `${Math.floor(room.width)}px` : '';
    this.node.style.maxHeight = room ? `min(46vh, ${Math.floor(room.height)}px)` : '';
    if (room && !this.opened) this.node.scrollTop = this.node.scrollHeight; // the newest words
  }
  /** Beside her head (window pixels), above it when it fits; hidden when her head is not on the window. */
  place(head: HeadSpot | null, win: Win, visible: boolean): void {
    if (!visible || !head) { this.node.style.visibility = 'hidden'; this.placed = false; return; }
    this.node.style.visibility = '';
    this.placed = true;
    if (this.node.hidden) return;
    if (!this.size) { this.squeeze(undefined); this.size = { width: this.node.offsetWidth, height: this.node.offsetHeight }; } // measured as it is, squeezed after
    const { spot, hold, moved } = placeBubbleSteady(this.hold, head, this.size, win, this.card, this.beside, this.box);
    this.hold = hold;
    // It changed sides: it comes in there instead of flashing across (only its opacity: where it is stays exactly with her).
    if (moved) this.node.animate?.([{ opacity: 0.25 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    this.squeeze(spot.room);
    this.node.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
  }
  /**
   * Read-aloud: exactly what is on screen after the last `place` (null before the host gave a revision): its id, the host's
   * revision, the whole untrimmed text, and whether it can be read now (shown, not fading, her head on the window).
   */
  state(): { id: string; rev: number; text: string; visible: boolean } | null {
    if (!this.id || !this.rev) return null;
    return { id: this.id, rev: this.rev, text: this.text, visible: !this.node.hidden && !this.fading && this.placed && !!this.text.trim() };
  }
  /** A voice started or stopped sounding: a finished bubble waits for it, then stays as long as the host decided (the window waits the same way). */
  voiceSounding(on: boolean): void {
    if (this.voiceTimer) { clearTimeout(this.voiceTimer); this.voiceTimer = null; }
    this.voice = on === true;
    if (this.voice) {
      this.voiceTimer = setTimeout(() => this.voiceSounding(false), VOICE_HOLD_MAX_MS);
      this.pauseLeaving(); // the countdown pauses
      return;
    }
    this.goOn();
  }
  private show(): void { this.node.hidden = false; this.node.classList.remove('fading'); this.fading = false; }
  private later(ms: number, holdable: boolean): void {
    this.clearTimer();
    if (holdable && (this.voice || this.reading)) { this.waiting = ms; return; } // she is still reading it out, or you are
    this.waiting = null;
    this.holdable = holdable;
    this.hideTimer = setTimeout(() => {
      this.node.classList.add('fading');
      this.fading = true;
      this.hideTimer = setTimeout(() => { this.node.hidden = true; this.think(false); this.node.classList.remove('fading'); this.fading = false; this.hideTimer = null; }, BUBBLE_FADE_MS);
    }, ms);
  }
  private clearTimer(): void { if (this.hideTimer) clearTimeout(this.hideTimer); this.hideTimer = null; }
}

/** The line the user just sent from the small box: a small grey pill under her chin for a few seconds. */
export class SaidLine {
  private readonly node: HTMLDivElement;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(parent: HTMLElement) {
    this.node = parent.ownerDocument.createElement('div');
    this.node.className = 'unbound-said';
    this.node.hidden = true;
    parent.append(this.node);
  }
  get shown(): boolean { return !this.node.hidden; }
  where() { return drawnAt(this.node); }
  show(text: string): void {
    const line = String(text).replace(/\s+/g, ' ').trim();
    if (!line) return;
    this.node.textContent = uiText('你：{0}', line.length > SAID_MAX_CHARS ? `${line.slice(0, SAID_MAX_CHARS)}…` : line);
    this.node.hidden = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.node.hidden = true; this.timer = null; }, SAID_SHOW_MS);
  }
  /** I-159 D: the app's own line (already in the interface language), a little longer on screen than a line you said; no "你：". */
  showNotice(text: string): void {
    const line = String(text).replace(/\s+/g, ' ').trim();
    if (!line) return;
    this.node.textContent = line.length > NOTICE_MAX_CHARS ? `${line.slice(0, NOTICE_MAX_CHARS)}…` : line;
    this.node.hidden = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.node.hidden = true; this.timer = null; }, NOTICE_SHOW_MS);
  }
  place(head: HeadSpot | null, win: Win, visible: boolean): void {
    if (this.node.hidden) return;
    if (!visible || !head) { this.node.style.visibility = 'hidden'; return; }
    this.node.style.visibility = '';
    const x = Math.min(win.width - 8, Math.max(8, head.x)), y = Math.min(win.height - 30, head.y + head.r * 1.5);
    this.node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, 0)`;
  }
}

export { SensesLight } from './senses-light'; // her dots, their hover and the call strip

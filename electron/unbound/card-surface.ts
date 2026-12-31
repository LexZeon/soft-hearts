/**
 * I-159 C: the card beside her. A card she offers (a sense, a setting) while she is out in Unbound would
 * otherwise appear only in the control window's chat, where the user is not looking. This shows the same card in a small window next
 * to her head and passes the one tap back to the host's own card path (ChatSettingProposals.chooseMirrored: the same live card, the
 * same consent rules, the same applier). It opens nothing by itself and is not a second route to any permission:
 *  - it shows only while she is out, and only the card the host offered (it never builds one);
 *  - a tap is passed on only for the card that is on screen here, and only while she is out;
 *  - the window takes one input, a tap on that card's button (card-preload-api.ts).
 *
 * 「带我去」 (I-051) is shown the same way (read-1226-two fullscreen-3): the same offer, its tap through the same TakeMeThere.go, its expiry
 * unchanged. One card beside her at a time: an open setting card is not pushed off by a button (the card is the answer, as in the chat),
 * and a setting card takes a button's place. The help card (I-117) is a window of its own and stays in front of this one (card-window.ts).
 *
 * A button nobody taps leaves after the offer's own time, so it does not stay over a film or a game. The window is cut to what the page
 * says it drew, so the empty part passes clicks through, and her page is told where that is: her bubble keeps out from under it.
 * Ports, so tests drive it without Electron.
 */
import type { ChatSettingCardView } from '../../shared/brain';
import type { TakeMeThereRequest, TakeMeThereView } from '../../shared/initiative';
import type { UnboundState } from '../../shared/unbound/scene';
import type { HeadSpot } from '../../shared/unbound/typing';
import { placeInputBox } from '../../shared/unbound/typing';
import { BUBBLE_FADE_MS } from '../../shared/unbound/bubble-clear';
import { drawnPart, rectsMeet, ROOM_MARGIN, type CardRoom } from '../../shared/unbound/card-room';
import type { Rect } from '../../shared/unbound/world';

export const CARD_SIZE = Object.freeze({ width: 340, height: 250 });
/** T-1991: an offer nobody touches does not stay beside her for longer than the chat's own card lives. */
export const CARD_OPEN_MS = 5 * 60_000;
/** One button only: as little of her screen as it needs. */
export const GO_CARD_SIZE = Object.freeze({ width: 340, height: 84 });
/** What can stand beside her. */
export type BesideCard = ChatSettingCardView | TakeMeThereView;
/** What the host hands over with a 「带我去」 button: its path for a tap (TakeMeThere.goMirrored, false when the offer is no longer good) and how long the offer still has. */
export interface GoThere { (request: TakeMeThereRequest): boolean; lastsMs?: number }
/** A settled card stays readable this long (its one-line result), then the window hides. */
export const CARD_SETTLED_MS = 6_000;
/** The end of the window's width that is next to her: a button as wide as its words stands there, not at the far end. */
export type CardNear = 'start' | 'center' | 'end';
const NEAR: Readonly<Record<ReturnType<typeof placeInputBox>['side'], CardNear>> = { right: 'start', below: 'center', left: 'end', corner: 'end' };

/** Kept around what the page drew when the window is cut to it: room for its small shadow (src/unbound/card.html), the page's own inset. */
export const CARD_SHADOW_ROOM = 8;

export interface CardWindowPort {
  /** Shows the window at the rectangle (without taking the keyboard) and sends it the card. */
  show(rect: Rect, card: BesideCard, near: CardNear): void;
  /** Sends an update to the window already shown. */
  push(card: BesideCard): void;
  /** T-1991: the same card, somewhere else. */
  move?(rect: Rect): void;
  /** T-2045: `fadeMs`: it leaves over that long instead of at once. */
  hide(fadeMs?: number): void;
  destroy(): void;
  /** The only parts of the window that are drawn and take the mouse (window px); the rest passes clicks to what is under it. */
  shape(rects: Rect[]): void;
}
export interface CardSurfacePorts {
  state(): UnboundState;
  window(): Rect | null;
  askHead(): Promise<HeadSpot | null>;
  view: CardWindowPort;
  /** The host's card path for a tap (ChatSettingProposals.chooseMirrored). */
  choose(request: { proposalId: string; choiceId: string }): Promise<unknown>;
  /** Where the card stands on her page (window px; null: gone), for her bubble to keep out from under it. */
  tellCard?(card: Rect | null, leaving?: boolean): void;
  /** T-1991: who else stands where (the help card, the box); absent: beside her head whatever is there. */
  room?: CardRoom;
  timers?: { set(run: () => void, ms: number): unknown; clear(handle: unknown): void };
}

/**
 * The card window answers a tap only from its own window and its top frame (the Electron event, as plain fields so a test can check it).
 * `ownId` is the card window's web contents id, null when there is no live card window.
 */
export function cardRequestAllowed(ownId: number | null, event: { sender: { id: number; mainFrame?: unknown }; senderFrame?: unknown }): boolean {
  return ownId !== null && event.sender.id === ownId && event.senderFrame === event.sender.mainFrame;
}

const settled = (card: ChatSettingCardView) => card.state !== 'open' && card.state !== 'busy';
const idOf = (card: BesideCard) => card.kind === 'take-me-there' ? card.offerId : card.proposalId;

/** The button stands under where the box you type to her in opens (the same head places both), above it where there is no room under. */
function clearOfTheBox(head: HeadSpot | null, area: Rect): ReturnType<typeof placeInputBox> {
  const box = placeInputBox(head, area), own = placeInputBox(head, area, GO_CARD_SIZE), under = box.y + box.height;
  return { ...own, y: under + own.height <= area.y + area.height ? under : box.y - own.height };
}

/** `box` grown by `by` and kept inside a window of this size; null when nothing of it is inside. */
function cut(box: Rect, by: number, size: { width: number; height: number }): Rect | null {
  const x = Math.max(0, Math.floor(box.x - by)), y = Math.max(0, Math.floor(box.y - by));
  const width = Math.min(size.width, Math.ceil(box.x + box.width + by)) - x, height = Math.min(size.height, Math.ceil(box.y + box.height + by)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export class UnboundCardSurface {
  /** The card on screen here (the only one a tap may name). */
  private shownId: string | null = null;
  private hideTimer: unknown = null;
  /** The newest state of that card (an update can arrive while the window is still being placed). */
  private latest: BesideCard | null = null;
  private goThere: GoThere | null = null;
  private ticket = 0;
  /** Where the window stands (screen), from the moment it is shown. */
  private shownRect: Rect | null = null;
  private told = false;
  /** What the page says it drew, in window pixels (the box around all of it). */
  private inside: Rect | null = null;
  private readonly timers: NonNullable<CardSurfacePorts['timers']>;
  constructor(private readonly ports: CardSurfacePorts) {
    this.timers = ports.timers ?? { set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };
    ports.room?.follow('beside', () => this.giveWay());
  }

  get shownProposal(): string | null { return this.shownId; }

  /** Every card or update the host sends to the owning window; here only while she is out. */
  async offer(card: BesideCard, go?: GoThere): Promise<void> {
    if (this.ports.state() !== 'unbound') return;
    const id = idOf(card);
    if (id === this.shownId) {
      if (card.kind === 'take-me-there') { if (card.state === 'gone') this.putAway(); return; }
      this.latest = card; this.ports.view.push(card); this.afterUpdate(card); return;
    }
    if (card.state !== 'open') return; // an update for a card this window never showed
    if (card.kind === 'take-me-there' && this.shownId && this.latest?.kind === 'chat-setting-card' && !settled(this.latest)) return;
    const ticket = ++this.ticket;
    this.clearTimer();
    this.goThere = go ?? null;
    this.shownId = id; this.latest = card; // from now on only this card can be tapped here
    this.shownRect = null; this.inside = null; this.tell(null); this.ports.room?.stands('beside', null);
    const lasts = card.kind === 'take-me-there' ? go?.lastsMs : CARD_OPEN_MS, fade = card.kind === 'take-me-there' ? undefined : BUBBLE_FADE_MS;
    if (lasts !== undefined) this.hideTimer = this.timers.set(() => { this.hideTimer = null; this.putAway(fade); }, lasts);
    let head: HeadSpot | null = null;
    try { head = await this.ports.askHead(); } catch { head = null; }
    if (ticket !== this.ticket || this.ports.state() !== 'unbound') return;
    const area = this.ports.window();
    if (!area) { this.shownId = null; return; }
    const spot = head ? { x: area.x + head.x, y: area.y + head.y, r: head.r } : null;
    const rect = card.kind === 'take-me-there' ? clearOfTheBox(spot, area) : placeInputBox(spot, area, CARD_SIZE);
    const size = card.kind === 'take-me-there' ? GO_CARD_SIZE : CARD_SIZE;
    this.shownRect = this.aside({ x: rect.x, y: rect.y, width: size.width, height: size.height }, area, spot);
    this.ports.view.show({ ...this.shownRect }, this.latest ?? card, NEAR[rect.side]);
    this.holds();
  }

  /** T-1991: `want` (the window), moved out from under the help card and the box: under the box first, then over it. */
  private aside(want: Rect, area: Rect, head: HeadSpot | null): Rect {
    const room = this.ports.room;
    if (!room) return want;
    // Only as tall as what it draws, once that is known: the rest of the window is not there.
    const height = this.inside ? Math.min(want.height, this.inside.y + this.inside.height + CARD_SHADOW_ROOM) : want.height;
    const box = room.drawnBy('box'), margin = ROOM_MARGIN.beside;
    const by = box ? [{ x: want.x, y: box.y + box.height + 6 - margin }, { x: want.x, y: box.y - 6 - height + margin }] : [];
    const spot = room.place('beside', { ...want, height }, area, head, by);
    return { x: spot.x, y: spot.y, width: want.width, height: want.height };
  }

  /** What is drawn on screen: the page's own word, else the window inside its edge. */
  private drawnNow(): Rect | null {
    const win = this.shownRect, inside = this.inside;
    if (!win) return null;
    return inside ? { x: win.x + inside.x, y: win.y + inside.y, width: inside.width, height: inside.height } : drawnPart(win, ROOM_MARGIN.beside);
  }
  private holds(): void { this.ports.room?.stands('beside', this.drawnNow()); }

  /** Somebody ahead opened on top of this card: it steps aside, once, and stays there. */
  private giveWay(): void {
    const room = this.ports.room, drawn = this.drawnNow(), area = this.ports.window();
    if (!room || !drawn || !area || !this.shownRect || !room.ahead('beside').some(item => rectsMeet(item, drawn))) return;
    const next = this.aside(this.shownRect, area, null);
    if (next.x === this.shownRect.x && next.y === this.shownRect.y) return;
    this.shownRect = next;
    this.ports.view.move?.({ ...next });
    this.holds();
    this.tellWhere();
  }

  private tellWhere(): void {
    const area = this.ports.window(), drawn = this.drawnNow();
    this.tell(area && drawn && this.inside ? { ...drawn, x: drawn.x - area.x, y: drawn.y - area.y } : null);
  }

  /** The page has drawn these boxes (window px): the window is cut to them and her page is told where they are. */
  drawn(report: unknown): void {
    const win = this.shownRect, raw = (report as { rects?: unknown } | null)?.rects;
    if (!win || !this.shownId || !Array.isArray(raw)) return;
    const boxes: Rect[] = [];
    for (const item of raw.slice(0, 4) as Partial<Rect>[]) {
      const { x, y, width, height } = item ?? {};
      if (![x, y, width, height].every(n => Number.isFinite(n))) continue;
      const box = cut({ x: x!, y: y!, width: width!, height: height! }, 0, win);
      if (box) boxes.push(box);
    }
    // Nothing drawn: one pixel, because an empty list would give the whole window back.
    this.ports.view.shape(boxes.length ? boxes.map(box => cut(box, CARD_SHADOW_ROOM, win)!) : [{ x: 0, y: 0, width: 1, height: 1 }]);
    if (!boxes.length) { this.inside = null; this.tell(null); this.ports.room?.stands('beside', null); return; }
    const left = Math.min(...boxes.map(b => b.x)), top = Math.min(...boxes.map(b => b.y));
    this.inside = { x: left, y: top, width: Math.max(...boxes.map(b => b.x + b.width)) - left, height: Math.max(...boxes.map(b => b.y + b.height)) - top };
    this.holds(); this.tellWhere();
    this.giveWay(); // now that its real size is known
  }

  /** A tap from the card window: only the card shown here, only while she is out; the host's own path does the rest. */
  async choose(request: unknown): Promise<unknown> {
    const raw = request && typeof request === 'object' && !Array.isArray(request) ? request as Record<string, unknown> : {};
    if (this.ports.state() !== 'unbound' || !this.shownId) return null;
    if (typeof raw.proposalId !== 'string' || raw.proposalId !== this.shownId || typeof raw.choiceId !== 'string') return null;
    const shown = this.latest;
    if (shown?.kind !== 'take-me-there') return this.ports.choose({ proposalId: raw.proposalId, choiceId: raw.choiceId });
    // The destination is the one the host offered here, never one the page names. Once it has gone there the copy goes; the chat keeps its button.
    const went = this.goThere?.({ offerId: shown.offerId, destination: shown.destination }) ?? false;
    if (went && this.shownId === shown.offerId) this.putAway();
    return went;
  }

  /** The card is gone from here (she went back, or the app is quitting). */
  modeChanged(state: UnboundState): void {
    if (state === 'unbound') return;
    this.clear();
    this.ports.view.destroy();
  }

  quit(): void { this.clear(); this.ports.view.destroy(); }

  /** Off the screen, and no tap names it any more. */
  private putAway(fadeMs?: number): void { this.clear(); this.ports.view.hide(fadeMs); }

  private afterUpdate(card: ChatSettingCardView): void {
    if (!settled(card)) return;
    this.clearTimer();
    this.tellWhere(); // her page hears it is on its way out, though it may be drawn as before (T-2057)
    this.hideTimer = this.timers.set(() => { this.hideTimer = null; this.putAway(); }, CARD_SETTLED_MS);
  }

  private clear(): void { this.ticket++; this.shownId = null; this.shownRect = null; this.inside = null; this.clearTimer(); this.tell(null); this.ports.room?.stands('beside', null); }
  private tell(card: Rect | null): void {
    if (!card && !this.told) return;
    this.told = !!card;
    const leaving = !!card && this.latest?.kind === 'chat-setting-card' && settled(this.latest);
    if (leaving) this.ports.tellCard?.(card, true); else this.ports.tellCard?.(card);
  }
  private clearTimer(): void { if (this.hideTimer !== null) this.timers.clear(this.hideTimer); this.hideTimer = null; }
}

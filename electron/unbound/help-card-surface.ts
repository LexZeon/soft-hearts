/**
 * I-117 over the full screen (docs/claude/2026-12-26-read-1-safety.md): where the help card's own window stands, and what it shows. While she is
 * out in full screen the companion window is hidden and the control window is behind the film or the game, so the card was drawn where nobody
 * could see it. electron/wiring/safety-wiring.ts says when the window is wanted (electron/safety/card-on-screen.ts); this decides the place and
 * passes on the page's two messages. Ports, so tests drive it without Electron.
 */
import type { SafetyCardView } from '../../shared/safety';
import { rectHitsHead, type HeadSpot } from '../../shared/unbound/typing';
import { drawnPart, ROOM_MARGIN } from '../../shared/unbound/card-room';
import type { Rect } from '../../shared/unbound/world';

export const HELP_CARD_WIDTH = 372, HELP_CARD_FIRST_HEIGHT = 420;
const EDGE = 24, LEAST_HEIGHT = 160;
/** How long her page may take to say where her head is; the card does not wait for it longer. */
const HEAD_WITHIN_MS = 250;
/** Just out, her page can be busy longer than that (her first frames): asked again this often, this many times, until it says. */
const AGAIN_MS = 500, AGAIN_TIMES = 8;

/** Her head as far as it is known: `x` picks the side; with `y` and `r` the card can keep off her face. */
type Head = { x: number; y?: number; r?: number };

/**
 * An upper corner of the screen, the one her head is farther from; as tall as the card, never taller than the screen. T-1991: on a screen
 * so narrow that it would lie on her face up there (and would not down there), the lower one on the same side.
 */
export function placeHelpCard(area: Rect, head: Head | null, height: number): Rect {
  const width = Math.min(HELP_CARD_WIDTH, area.width - 2 * EDGE), right = !head || head.x < area.x + area.width / 2;
  const tall = Math.max(LEAST_HEIGHT, Math.min(height, area.height - 2 * EDGE));
  const upper = { x: right ? area.x + area.width - width - EDGE : area.x + EDGE, y: area.y + EDGE, width, height: tall };
  if (head?.y === undefined || head.r === undefined) return upper;
  const face = { x: head.x, y: head.y, r: head.r }, lower = { ...upper, y: area.y + area.height - tall - EDGE };
  const covers = (rect: Rect) => rectHitsHead(drawnPart(rect, ROOM_MARGIN.help), face);
  return covers(upper) && !covers(lower) ? lower : upper;
}

export interface HelpCardWindowPort {
  show(rect: Rect, view: SafetyCardView): void;
  resize(rect: Rect): void;
  destroy(): void;
}
export interface HelpCardPorts {
  view: HelpCardWindowPort;
  /** The screen she is out on, or the main one. */
  area(): Rect;
  /** Her head on that screen, relative to `area`; null when she is not out or the page does not say. */
  askHead(): Promise<HeadSpot | null>;
  /** Where the card now stands, relative to `area` (null: gone), for her page to keep her bubble out from under it. */
  tellCard(card: Rect | null): void;
}

export class HelpCardSurface {
  private shown: { view: SafetyCardView; rect: Rect; head: Head | null } | null = null;
  private ticket = 0;
  constructor(private readonly ports: HelpCardPorts) {}

  get cardId(): string | null { return this.shown?.view.id ?? null; }

  private async headNow(): Promise<Head | null> {
    const spot = await Promise.race([this.ports.askHead().catch(() => null), new Promise<null>(resolve => { setTimeout(() => resolve(null), HEAD_WITHIN_MS); })]);
    if (!spot) return null;
    const area = this.ports.area();
    return { x: area.x + spot.x, y: area.y + spot.y, r: spot.r };
  }

  /** The card as it is now and whether its own window is wanted: up, still up (away from where her head is now), or gone. */
  async set(view: SafetyCardView, wanted: boolean): Promise<void> {
    if (!wanted || !view.open) { this.ticket++; if (this.shown) { this.shown = null; this.ports.view.destroy(); this.tell(); } return; }
    const ticket = ++this.ticket, seen = await this.headNow();
    if (ticket !== this.ticket) return;
    const still = this.shown?.view.id === view.id ? this.shown : null, head = seen ?? still?.head ?? null;
    const rect = placeHelpCard(this.ports.area(), head, still?.rect.height ?? HELP_CARD_FIRST_HEIGHT);
    this.shown = { view, rect, head };
    if (!still) this.ports.view.show(rect, view);
    else if (rect.x !== still.rect.x || rect.y !== still.rect.y || rect.height !== still.rect.height) this.ports.view.resize(rect);
    this.tell(); // each time: her page may have come up since the last one
    if (!seen) this.lookAgain(ticket, AGAIN_TIMES);
  }

  /** Nobody said where her head is: once it is said, the same card moves to the corner she is not in (a newer `set` ends this). */
  private lookAgain(ticket: number, left: number): void {
    if (left <= 0) return;
    setTimeout(() => { if (ticket === this.ticket) void this.headNow().then(head => {
      const still = this.shown;
      if (ticket !== this.ticket || !still) return;
      if (!head) { this.lookAgain(ticket, left - 1); return; }
      const rect = placeHelpCard(this.ports.area(), head, still.rect.height);
      still.head = head;
      if (rect.x !== still.rect.x || rect.y !== still.rect.y) { still.rect = rect; this.ports.view.resize(rect); this.tell(); }
    }); }, AGAIN_MS);
  }

  private tell(): void {
    const area = this.ports.area(), rect = this.shown?.rect;
    this.ports.tellCard(rect ? { ...rect, x: rect.x - area.x, y: rect.y - area.y } : null);
  }

  /** The page has drawn the card this tall (again when the other regions are unfolded): true when it is the card that is up. */
  drawn(id: string, height: number): boolean {
    if (!this.shown || this.shown.view.id !== id) return false;
    const rect = placeHelpCard(this.ports.area(), this.shown.head, height);
    if (rect.height !== this.shown.rect.height || rect.y !== this.shown.rect.y) { this.shown.rect = rect; this.ports.view.resize(rect); this.tell(); }
    return true;
  }
}

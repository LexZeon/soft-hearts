/**
 * The standalone emoji beside her head in full screen (shared/unbound/emoji.ts; docs/claude/2026-11-30-emoji-both-places.md). The host sends
 * one at a time, with how long it stays; null takes it away. Until it is out it is placed with her each frame, never over her bubble, the
 * line you sent or the senses light, nor her head while there is anywhere else (shared/stage/emoji-place.ts finds the place); while she is
 * not on the window it is skipped, and the host is told. Once out it keeps that place and size until it is gone, over her
 * or what comes to it. Text or a checked picture only; it
 * takes no mouse (pointer-events: none).
 */
import { getEmoji, placeEmoji } from '../../shared/stage';
import { parseUnboundEmoji, type UnboundEmoji, type UnboundEmojiReport } from '../../shared/unbound/emoji';
import type { HeadSpot } from '../../shared/unbound/typing';
import type { Rect } from '../../shared/unbound/world';

const FADE_MS = 260;
/** How fast it catches up with her head (a time constant, ms): her breath and her walk do not shake it. */
const FOLLOW_MS = 90;

/** What it must keep clear of: anything drawn on the window (null while it is not), read only while an emoji shows. */
export interface EmojiObstacle { where(): Rect | null }

export class HerEmoji {
  private readonly node: HTMLDivElement;
  private current: UnboundEmoji | null = null;
  /** Its picture is ready (a glyph always is), so the next placed frame shows it. */
  private ready = false;
  private told = false;
  private ending = false;
  private at: string | null = null;
  private drawn: { x: number; y: number; size: number; when: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(parent: HTMLElement, private readonly report: (value: UnboundEmojiReport) => void, private readonly obstacles: readonly EmojiObstacle[],
    private readonly now: () => number = () => performance.now()) {
    this.node = parent.ownerDocument.createElement('div');
    this.node.className = 'unbound-emoji';
    this.node.hidden = true;
    parent.append(this.node);
  }
  /** One is on screen (the frame-rate governor keeps the full rate while it is). */
  get shown(): boolean { return this.current !== null; }

  /** From the host: one to show, or null. A new one takes the old one's place. */
  receive(value: unknown): void {
    this.drop();
    const emoji = parseUnboundEmoji(value);
    if (!emoji) return;
    this.current = emoji;
    if (emoji.png) {
      const image = this.node.ownerDocument.createElement('img');
      image.alt = '';
      image.onload = () => { if (this.current === emoji) this.ready = true; };
      image.onerror = () => { if (this.current === emoji) this.glyph(emoji); }; // its picture cannot be read: the glyph all the same
      image.src = emoji.png;
      this.node.replaceChildren(image);
    } else this.glyph(emoji);
  }
  private glyph(emoji: UnboundEmoji): void {
    this.node.replaceChildren();
    this.node.textContent = getEmoji(emoji.catalogId)!.glyph;
    this.ready = true;
  }

  /** Each frame, with her head (window px). `seen`: she is on the window. */
  place(head: HeadSpot | null, window: { width: number; height: number }, seen: boolean): void {
    const emoji = this.current;
    if (!emoji || !this.ready) return;
    // (I-265): once out, it stays where and as big as it came until it is gone.
    if (this.told && this.drawn) return;
    const avoid = this.obstacles.map(one => one.where()).filter((rect): rect is Rect => rect !== null);
    const spot = seen && head ? placeEmoji(head, { x: 0, y: 0, ...window }, avoid, this.at) : null;
    if (!spot) { this.drop(); return; } // she is not on the window: skipped, never shown late
    if (this.at !== spot.place) { // a new place beside her: it eases in there, it never slides across her face
      this.at = spot.place; this.drawn = null;
      this.node.classList.add('away');
      this.node.hidden = false;
      void this.node.offsetWidth; // the browser must have drawn it away once for the ease to run
      if (this.ending) return;
      this.node.classList.remove('away');
    }
    this.follow(spot);
    if (this.told) return;
    this.told = true;
    this.timer = setTimeout(() => {
      this.ending = true;
      this.node.classList.add('away');
      this.timer = setTimeout(() => this.drop(), FADE_MS);
    }, Math.max(0, emoji.ms - FADE_MS));
    this.report({ token: emoji.token, shown: true });
  }

  private follow(spot: { x: number; y: number; size: number }): void {
    const when = this.now(), last = this.drawn, k = last ? 1 - Math.exp(-Math.max(0, when - last.when) / FOLLOW_MS) : 1;
    const to = (from: number | undefined, goal: number) => from === undefined ? goal : from + (goal - from) * k;
    const x = to(last?.x, spot.x), y = to(last?.y, spot.y), size = to(last?.size, spot.size);
    this.drawn = { x, y, size, when };
    this.node.style.width = this.node.style.height = `${size.toFixed(1)}px`;
    this.node.style.fontSize = `${(size * 0.78).toFixed(1)}px`;
    this.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  private drop(): void {
    const emoji = this.current, told = this.told;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null; this.current = null; this.ready = false; this.told = false; this.at = null; this.drawn = null; this.ending = false;
    this.node.hidden = true;
    this.node.replaceChildren();
    if (emoji && !told) this.report({ token: emoji.token, shown: false });
  }
}

/**
 * What is drawn beside her head (docs/claude/2026-12-30-fullscreen-call.md): one dot per sense in use, a hover that says which colour
 * is which and what is on, and, only while a call is on or being connected, a small strip that says where the call stands and hangs it
 * up. Nothing is drawn while no sense is in use and no call is on. The strip's words are the small window's (shared/voice/voice-call.ts).
 */
import { litSenses, senseLegend, senseLines, SENSE_LABELS, type UnboundSenses } from '../../shared/unbound/senses';
import { CALL_SAYS_TEXT, VOICE_CALL_TEXT, isCallSays, type CallSays } from '../../shared/voice';
import type { HeadSpot } from '../../shared/unbound/typing';
import type { UnboundApi } from '../../electron/unbound/preload-api';
import { uiText } from '../foundation/ui-language';

interface Win { width: number; height: number }
type Box = { x: number; y: number; width: number; height: number };

const DOT = 9, GAP = 4, PAD = 6;
/** Between the head (in head radii from its middle) and the group beside it; between the dots, the strip and the hover; the window's edge. */
const REACH = 1.9, STEP = 6, EDGE = 4;
const away = (r: Box | null, px: number, py: number): number => r ? Math.hypot(Math.max(r.x - px, 0, px - (r.x + r.width)), Math.max(r.y - py, 0, py - (r.y + r.height))) : Infinity;
const clamp = (value: number, size: number, most: number): number => Math.max(EDGE, Math.min(most - size - EDGE, value));

type CallApi = Partial<Pick<UnboundApi, 'call' | 'onCall'>>;

/** The call strip: its words and its one button. */
class CallStrip {
  readonly node: HTMLDivElement;
  private readonly words: HTMLSpanElement;
  private readonly end: HTMLButtonElement;
  says: CallSays | null = null;
  rect: Box | null = null;
  constructor(parent: HTMLElement, private readonly api: CallApi | null) {
    const doc = parent.ownerDocument;
    this.node = doc.createElement('div'); this.node.className = 'unbound-call'; this.node.hidden = true;
    this.words = doc.createElement('span'); this.words.setAttribute('role', 'status');
    this.end = doc.createElement('button'); this.end.type = 'button'; this.end.className = 'unbound-call-end';
    this.end.tabIndex = -1; // the window never takes the keyboard
    this.node.append(this.words, this.end); parent.append(this.node);
    // A press on the strip is for the strip: never a pull or a touch of her.
    for (const type of ['mousedown', 'mouseup', 'click', 'wheel']) this.node.addEventListener?.(type, event => event.stopPropagation(), { passive: true });
    this.end.addEventListener?.('click', () => {
      this.end.disabled = true; // on its way; the call's next word takes the strip away
      // "There is no call" back: nothing left to hang up, so the strip goes (a real hang-up's next word takes it away).
      void this.api?.call?.(true).then(says => { if (says === null) this.set(null); }).catch(() => { this.end.disabled = false; });
    });
    let heard = false;
    this.api?.onCall?.(says => { heard = true; this.set(says); });
    void this.api?.call?.().then(says => { if (!heard) this.set(says); }, () => {}); // a page that loads into a call
  }
  set(next: unknown): void {
    const says = isCallSays(next) ? next : null;
    if (says !== this.says) this.end.disabled = false;
    this.says = says;
    this.node.hidden = says === null;
    if (says === null) { this.rect = null; return; }
    this.node.dataset.says = says;
    this.words.textContent = uiText(CALL_SAYS_TEXT[says]);
    this.end.textContent = uiText(VOICE_CALL_TEXT.stop);
  }
}

export class SensesLight {
  private readonly node: HTMLDivElement;
  private readonly tip: HTMLDivElement;
  private readonly strip: CallStrip;
  private rect: Box | null = null;
  private hovered = false;
  /** The pointer's last reading was on the dots (not only on the strip): only they have a hover. */
  private onDots = false;
  /** While the pointer is on either, both stay where they are: her head moving must not pull the button from under it. */
  private held = false;
  private anchor: HeadSpot | null = null;
  constructor(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    this.node = doc.createElement('div'); this.node.className = 'unbound-senses'; this.node.hidden = true;
    this.tip = doc.createElement('div'); this.tip.className = 'unbound-senses-tip'; this.tip.hidden = true;
    parent.append(this.node);
    this.strip = new CallStrip(parent, (doc.defaultView as { unbound?: CallApi } | null | undefined)?.unbound ?? null);
    parent.append(this.tip);
  }
  set(senses: UnboundSenses | null): void {
    const lit = litSenses(senses), doc = this.node.ownerDocument;
    const make = (tag: string, className: string, text = '') => { const n = doc.createElement(tag); n.className = className; if (text) n.textContent = text; return n; };
    const dotOf = (key: keyof UnboundSenses) => { const dot = make('span', 'unbound-sense-dot'); dot.dataset.sense = key; return dot; };
    this.node.replaceChildren(...lit.map(key => { const dot = dotOf(key); dot.setAttribute('aria-label', uiText(SENSE_LABELS[key])); return dot; }));
    this.node.hidden = lit.length === 0;
    const rows = senseLegend(senses).map(({ key, label, on, state }) => {
      const row = make('div', `unbound-legend-row ${on ? 'on' : 'off'}`);
      row.dataset.sense = key;
      row.append(dotOf(key), make('span', 'unbound-legend-name', uiText(label)), make('span', 'unbound-legend-state', uiText(state)));
      return row;
    });
    const hint = senseLines(senses).at(-1);
    this.tip.replaceChildren(...rows, ...(hint ? [make('div', 'unbound-legend-hint', uiText(hint))] : [])); // I-159: through the language layer
    if (!lit.length) { this.rect = null; this.hover(false); }
  }
  get lit(): number { return this.node.hidden ? 0 : this.node.childElementCount; }
  /** Beside her head, on the left; on the right when the left has no room. The strip stands under the dots' row, so neither moves when the other appears. */
  place(head: HeadSpot | null, win: Win, visible: boolean): void {
    const n = this.lit, strip = this.strip.says !== null;
    if ((!n && !strip) || !visible || !head) {
      this.node.style.visibility = 'hidden'; this.strip.node.style.visibility = 'hidden';
      this.rect = null; this.strip.rect = null; this.hover(false); return;
    }
    if (this.held && this.anchor) head = this.anchor; else this.anchor = head;
    this.node.style.visibility = ''; this.strip.node.style.visibility = '';
    const width = n * DOT + Math.max(0, n - 1) * GAP + PAD * 2, height = DOT + PAD * 2;
    const stripWidth = strip ? this.strip.node.offsetWidth || 160 : 0, stripHeight = strip ? this.strip.node.offsetHeight || 28 : 0;
    const widest = Math.max(n ? width : 0, stripWidth), left = head.x - head.r * REACH;
    const onRight = left - widest < EDGE && head.x + head.r * REACH + widest <= win.width - EDGE;
    const xOf = (size: number) => clamp(onRight ? head.x + head.r * REACH : left - size, size, win.width);
    const y = clamp(head.y - height / 2, strip ? height + STEP + stripHeight : height, win.height);
    this.rect = n ? { x: xOf(width), y, width, height } : null;
    if (this.rect) this.node.style.transform = `translate(${Math.round(this.rect.x)}px, ${Math.round(y)}px)`;
    this.strip.rect = strip ? { x: xOf(stripWidth), y: y + height + STEP, width: stripWidth, height: stripHeight } : null;
    if (this.strip.rect) this.strip.node.style.transform = `translate(${Math.round(this.strip.rect.x)}px, ${Math.round(this.strip.rect.y)}px)`;
    if (this.tip.hidden || !this.rect) return;
    // The hover opens under the dots, or above them while the strip is there.
    const tipWidth = this.tip.offsetWidth || 180, tipHeight = this.tip.offsetHeight || 120;
    const tipX = clamp(onRight ? this.rect.x : this.rect.x + width - tipWidth, tipWidth, win.width);
    const tipY = clamp(strip ? y - STEP - tipHeight : y + height + STEP, tipHeight, win.height);
    this.tip.style.transform = `translate(${Math.round(tipX)}px, ${Math.round(tipY)}px)`;
  }
  /** Distance from a pointer to the dots or the strip (px; 0 and below on them; Infinity while neither is drawn). */
  distance(px: number, py: number): number {
    const dots = this.node.hidden ? Infinity : away(this.rect, px, py);
    this.onDots = dots <= 0;
    return Math.min(dots, this.strip.says === null ? Infinity : away(this.strip.rect, px, py));
  }
  /** The rectangle both are drawn in now (window px), or null: what her emoji keeps clear of. */
  where(): Box | null {
    const boxes = [this.rect, this.strip.rect].filter((box): box is Box => !!box);
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
    return { x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y };
  }
  /** `on`: the pointer is on the dots or the strip. Only the dots open the hover. */
  hover(on: boolean): void {
    this.held = on;
    const next = on && this.onDots && !this.node.hidden;
    if (next === this.hovered) return;
    this.hovered = next;
    this.tip.hidden = !next;
  }
}

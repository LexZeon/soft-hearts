/**
 * I-271: 「调镜头」 in full screen. The page is click-through and never takes the keyboard, so there is no mode that swallows the desktop: only
 * a frame round her takes the mouse (left drag goes round her, right drag moves the picture, the wheel zooms, Shift finer: the small window's
 * hands), and a small card beside her has the presets, 「回到原样」 and 「完成」. Everything outside them is your desktop as always. Left alone for a
 * while it closes itself. What you set stays; closing never puts anything back.
 */
import { uiText } from '../../foundation/ui-language';
import { CAMERA_PRESETS, NEUTRAL_SETUP, dragPan, dragTurn, presetSetup, wheelZoom, type CameraPreset, type CameraSetup } from '../../../shared/unbound/camera-view';
import type { CameraRig } from './rig';

export const CAMERA_TEXT = Object.freeze({
  title: '看她的镜头', full: '全身', half: '半身', low: '仰一点', reset: '回到原样', done: '完成', edit: '自己调',
  turn: '左键拖：绕着她转', pan: '右键拖：上下左右移', zoom: '滚轮：拉近拉远', fine: '按住 Shift 调得更细',
  later: '等她起身，就换到「{0}」',
});
interface Box { x: number; y: number; width: number; height: number }
interface Capsule { ax: number; ay: number; bx: number; by: number; r: number }
export interface CameraEditPorts {
  rig: CameraRig;
  /** Her silhouette on the window now (CSS px). */
  silhouette(): readonly Capsule[];
  window(): { width: number; height: number };
  /** Kept by the host. `nearer`: the picture came clearly nearer to her since this began (she may have something to say about it). */
  save(setup: CameraSetup, nearer: boolean): void;
  /** A moment of hers holds her close now. */
  held?(): boolean;
  /** Editing began or ended. */
  changed(on: boolean): void;
  clock(): number;
}
/** Air round her inside the frame (px); how long it waits untouched (ms); how much bigger counts as "nearer"; a wheel's end (ms). */
const AIR = 12, IDLE_MS = 90_000, NEARER = 1.25, WHEEL_END_MS = 450, CARD_WIDTH = 188, EDGE = 10;

export class CameraEditor {
  private readonly frameNode: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private on = false;
  private drag: { button: number; x: number; y: number } | null = null;
  private box: Box = { x: 0, y: 0, width: 0, height: 0 };
  private cardBox: Box = { x: 0, y: 0, width: 0, height: 0 };
  private touchedAt = 0;
  private wheelAt: number | null = null;
  private startSize = 0;
  private side: -1 | 1 = 1;
  /** The card as its words need it (English runs to more lines). */
  private cardHeight = 232;
  /** A preset picked while a moment of hers holds her close (a forehead, a kiss, a peek): it is for when she stands again. */
  private waiting: CameraPreset | 'reset' | null = null;
  /** Says so on the page meanwhile: it can be ten seconds, and a click that answers nothing looks lost. */
  private readonly later: HTMLDivElement;

  constructor(parent: HTMLElement, private readonly ports: CameraEditPorts) {
    const doc = parent.ownerDocument, make = (tag: string, className: string) => { const node = doc.createElement(tag); node.className = className; return node; };
    this.frameNode = make('div', 'unbound-camera-frame') as HTMLDivElement;
    for (const corner of ['tl', 'tr', 'bl', 'br']) this.frameNode.append(make('i', corner));
    this.card = make('div', 'unbound-camera-card') as HTMLDivElement;
    this.later = make('div', 'unbound-camera-later') as HTMLDivElement;
    this.frameNode.hidden = this.card.hidden = this.later.hidden = true;
    parent.append(this.frameNode, this.card, this.later);
  }
  get active(): boolean { return this.on; }
  /** The mouse is on the camera now. */
  get holding(): boolean { return !!this.drag; }

  open(): void {
    if (this.on) return;
    this.on = true; this.touchedAt = this.ports.clock(); this.startSize = this.ports.rig.shownSize;
    this.ports.rig.rebase();
    this.write(); this.frameNode.hidden = this.card.hidden = false; this.cardHeight = this.card.offsetHeight || this.cardHeight;
    this.ports.changed(true);
  }
  close(): void {
    if (!this.on) return;
    this.on = false; this.endDrag(); this.wheelAt = null; this.ports.rig.hold(false);
    this.frameNode.hidden = this.card.hidden = true;
    this.ports.save(this.ports.rig.kept, this.nearer());
    this.ports.changed(false);
  }
  /** A preset or 「回到原样」, from the card or the small panel. */
  pick(what: CameraPreset | 'reset'): void {
    const { rig } = this.ports, before = rig.shownSize;
    this.touchedAt = this.ports.clock();
    // Pulled back now, she would hold a forehead or a kiss against the air, far off; set half way there, the picture shrinks and then jumps at her face.
    this.wait(this.ports.held?.() ? what : null);
    if (this.waiting) return;
    rig.rebase();
    rig.set(what === 'reset' ? NEUTRAL_SETUP : presetSetup(what, rig.size), what === 'reset' ? null : what);
    const nearer = rig.size > 0 && rig.size * rig.target.zoom > before * NEARER;
    if (!this.on) { this.ports.save(rig.kept, nearer); return; }
    this.ports.save(rig.kept, false); // she is asked once, when you are done
  }

  private wait(what: CameraPreset | 'reset' | null): void {
    if (what === this.waiting) return;
    this.waiting = what; this.later.hidden = !what;
    if (what) this.later.textContent = uiText(CAMERA_TEXT.later, uiText(CAMERA_TEXT[what]));
  }

  /** Signed distance (px) to what takes the mouse while this is open; everything while a drag goes on. */
  distance(x: number, y: number): number {
    if (!this.on) return Infinity;
    return this.drag ? -1 : Math.min(outside(this.box, x, y), outside(this.cardBox, x, y));
  }

  /** A mouse event the page saw. True: it was the camera's (nothing else hears it). */
  pointer(event: MouseEvent): boolean {
    if (!this.on) return false;
    const { clientX: x, clientY: y } = event;
    if (event.type === 'mousedown') {
      if (outside(this.cardBox, x, y) <= 0) return true;
      if (this.drag || (event.button !== 0 && event.button !== 2) || outside(this.box, x, y) > 0) return outside(this.box, x, y) <= 0;
      this.wait(null); this.drag = { button: event.button, x, y }; this.touchedAt = this.ports.clock(); this.ports.rig.rebase(); this.ports.rig.hold(true); this.frameNode.classList.add('held');
      return true;
    }
    if (event.type === 'mousemove') {
      const drag = this.drag;
      if (!drag) return true;
      if (!(event.buttons & (drag.button === 0 ? 1 : 2))) { this.endDrag(); return true; }
      const fine = event.shiftKey ? 0.25 : 1, dx = (x - drag.x) * fine, dy = (y - drag.y) * fine, { rig } = this.ports;
      drag.x = x; drag.y = y; this.touchedAt = this.ports.clock();
      rig.set(drag.button === 0 ? dragTurn(rig.target, dx, dy) : dragPan(rig.target, dx, dy, this.ports.window().height));
      return true;
    }
    if (event.type === 'mouseup' && this.drag?.button === event.button) this.endDrag();
    return true;
  }
  wheel(x: number, y: number, deltaY: number, deltaMode = 0, fine = false): boolean {
    if (!this.on) return false;
    if (outside(this.box, x, y) > 0) return true;
    const { rig } = this.ports;
    this.wait(null); // the hand has the camera now
    if (this.wheelAt === null && !this.drag) rig.rebase(); // she may have come close since
    rig.set(wheelZoom(rig.target, deltaY * (deltaMode === 1 ? 33 : 1) * (fine ? 0.25 : 1), rig.size));
    this.touchedAt = this.wheelAt = this.ports.clock(); rig.hold(true); // follows the wheel as closely as a drag
    return true;
  }
  /** The page lost her or the pointer's window: the hand lets go. */
  letGo(): void { this.endDrag(); }

  /** Every frame, after her silhouette is on the window. */
  frame(visible: boolean): void {
    if (this.waiting && !this.ports.held?.()) this.pick(this.waiting);
    if (!this.on) return;
    const now = this.ports.clock();
    if (this.wheelAt !== null && now - this.wheelAt > WHEEL_END_MS) { this.wheelAt = null; this.ports.rig.hold(!!this.drag); this.ports.save(this.ports.rig.kept, false); }
    if (!this.drag && now - this.touchedAt > IDLE_MS) { this.close(); return; }
    this.frameNode.style.visibility = this.card.style.visibility = visible ? '' : 'hidden';
    const win = this.ports.window(), her = boundsOf(this.ports.silhouette());
    if (!her) return;
    const x0 = Math.max(EDGE, her.x - AIR), y0 = Math.max(EDGE, her.y - AIR), x1 = Math.min(win.width - EDGE, her.x + her.width + AIR), y1 = Math.min(win.height - EDGE, her.y + her.height + AIR);
    this.box = { x: x0, y: y0, width: Math.max(120, x1 - x0), height: Math.max(120, y1 - y0) };
    put(this.frameNode, this.box, true);
    if (!this.drag) { // the card stays put under a drag; it changes side only when it no longer fits
      const right = win.width - EDGE - (this.box.x + this.box.width + 12), left = this.box.x - 12 - EDGE;
      if ((this.side === 1 ? right : left) < CARD_WIDTH && (this.side === 1 ? left : right) > (this.side === 1 ? right : left)) this.side = this.side === 1 ? -1 : 1;
      const x = this.side === 1 ? this.box.x + this.box.width + 12 : this.box.x - 12 - CARD_WIDTH;
      this.cardBox = { x: Math.min(win.width - EDGE - CARD_WIDTH, Math.max(EDGE, x)), y: Math.min(win.height - EDGE - this.cardHeight, Math.max(EDGE, this.box.y + this.box.height / 2 - this.cardHeight / 2)), width: CARD_WIDTH, height: this.cardHeight };
      put(this.card, this.cardBox, false);
    }
  }

  private nearer(): boolean { const { rig } = this.ports; return rig.size > 0 && this.startSize > 0 && rig.size * rig.target.zoom > this.startSize * NEARER; }
  private endDrag(): void {
    if (!this.drag) return;
    this.drag = null; this.ports.rig.hold(false); this.frameNode.classList.remove('held');
    if (this.on) this.ports.save(this.ports.rig.kept, false);
  }
  private write(): void {
    const doc = this.card.ownerDocument;
    const line = (text: string) => { const node = doc.createElement('li'); node.textContent = uiText(text); return node; };
    const button = (text: string, className: string, run: () => void) => { const node = doc.createElement('button'); node.type = 'button'; node.tabIndex = -1; node.className = className; node.textContent = uiText(text); node.addEventListener('click', run); return node; };
    const title = doc.createElement('b'), how = doc.createElement('ul'), presets = doc.createElement('div');
    title.textContent = uiText(CAMERA_TEXT.title);
    how.append(...[CAMERA_TEXT.turn, CAMERA_TEXT.pan, CAMERA_TEXT.zoom, CAMERA_TEXT.fine].map(line));
    presets.className = 'presets';
    presets.append(...CAMERA_PRESETS.map(one => { const node = button(CAMERA_TEXT[one], 'chip', () => this.pick(one)); node.dataset.camera = one; return node; }));
    const reset = button(CAMERA_TEXT.reset, 'plain', () => this.pick('reset')), done = button(CAMERA_TEXT.done, 'done', () => this.close());
    reset.dataset.camera = 'reset'; done.dataset.camera = 'done';
    this.card.replaceChildren(title, how, presets, reset, done);
  }
}

function outside(box: Box, x: number, y: number): number {
  const dx = Math.max(box.x - x, x - box.x - box.width), dy = Math.max(box.y - y, y - box.y - box.height);
  return dx <= 0 && dy <= 0 ? Math.max(dx, dy) : Math.hypot(Math.max(0, dx), Math.max(0, dy));
}
function boundsOf(capsules: readonly Capsule[]): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of capsules) { x0 = Math.min(x0, c.ax - c.r, c.bx - c.r); y0 = Math.min(y0, c.ay - c.r, c.by - c.r); x1 = Math.max(x1, c.ax + c.r, c.bx + c.r); y1 = Math.max(y1, c.ay + c.r, c.by + c.r); }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}
function put(node: HTMLElement, box: Box, sized: boolean): void {
  node.style.transform = `translate(${Math.round(box.x)}px, ${Math.round(box.y)}px)`;
  if (sized) { node.style.width = `${Math.round(box.width)}px`; node.style.height = `${Math.round(box.height)}px`; }
}

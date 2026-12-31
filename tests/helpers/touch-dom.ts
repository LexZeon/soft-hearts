// The smallest DOM the real touch input (src/mood/PetInteraction.ts) runs on in a test: events, a surface, pointer capture. No layout. // no-pet-ok: the existing file name
import { stamped } from './stamped';
class Style { [key: string]: unknown; cursor = ''; getPropertyValue(name: string) { return typeof this[name] === 'string' ? this[name] as string : ''; }
  getPropertyPriority() { return ''; } setProperty(name: string, value: string) { this[name] = value; } removeProperty(name: string) { this[name] = ''; return ''; } }
class Node extends EventTarget {
  children: Node[] = []; style = new Style(); textContent = ''; hidden = false; dataset: Record<string, string> = {}; readonly captured = new Set<number>();
  constructor(readonly ownerDocument: DocumentFixture) { super(); }
  append(...nodes: Node[]) { this.children.push(...nodes); } remove() {} setAttribute() {} contains(node: unknown) { return node === this; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1536, height: 912 }; }
  setPointerCapture(id: number) { this.captured.add(id); } hasPointerCapture(id: number) { return this.captured.has(id); } releasePointerCapture(id: number) { this.captured.delete(id); }
}
export class DocumentFixture extends EventTarget {
  readonly body: Node; readonly documentElement: Node; hidden = false;
  constructor(readonly defaultView: EventTarget & { performance: { now(): number } }) { super(); this.body = new Node(this); this.documentElement = this.body; }
  createElement() { return new Node(this); }
}
/** A page of her: its document and the surface she is on. `now`: the page's clock. */
export function touchSurface(now: () => number): { surface: HTMLElement; pointer(type: string, x: number, y: number, extra?: Record<string, unknown>): void } {
  const view = Object.assign(new EventTarget(), { performance: { now } }), owner = new DocumentFixture(view), surface = owner.createElement();
  owner.body.append(surface);
  return { surface: surface as unknown as HTMLElement, pointer: (type, x, y, extra = {}) => {
    surface.dispatchEvent(Object.assign(stamped(new Event(type, { cancelable: true }), now()), { clientX: x, clientY: y, pointerId: 1, button: 0, buttons: 0, pointerType: 'mouse', isPrimary: true, ...extra }));
  } };
}

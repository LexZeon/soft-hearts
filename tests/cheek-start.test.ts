import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { PetInteraction } from '../src/mood/PetInteraction'; // no-pet-ok: existing class name
class Style {
  [key: string]: unknown;
  cursor = '';
  private readonly priorities = new Map<string, string>();
  getPropertyValue(name: string): string { return typeof this[name] === 'string' ? this[name] as string : ''; }
  getPropertyPriority(name: string): string { return this.priorities.get(name) ?? ''; }
  setProperty(name: string, value: string, priority = ''): void { this[name] = value; this.priorities.set(name, priority); }
  removeProperty(name: string): string { const previous = this.getPropertyValue(name); this[name] = ''; this.priorities.delete(name); return previous; }
}
class Node extends EventTarget {
  children: Node[] = [];
  parent: Node | null = null;
  style = new Style();
  textContent = '';
  hidden = false;
  dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly captured = new Set<number>();
  readonly captureCalls: number[] = [];
  readonly releaseCalls: number[] = [];
  captureMode: 'success' | 'throw' | 'unconfirmed' = 'success';
  constructor(readonly ownerDocument: DocumentFixture, readonly tagName: string) { super(); }
  append(...nodes: Node[]): void { for (const child of nodes) { child.parent = this; this.children.push(child); } }
  remove(): void { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  contains(node: unknown): boolean { return node === this || this.children.some(child => child.contains(node)); }
  getBoundingClientRect() { return { left: 10, top: 20, width: 300, height: 400 }; }
  setPointerCapture(pointerId: number): void {
    this.captureCalls.push(pointerId);
    if (this.captureMode === 'throw') throw new Error('Pointer unavailable');
    if (this.captureMode === 'success') this.captured.add(pointerId);
  }
  hasPointerCapture(pointerId: number): boolean { return this.captured.has(pointerId); }
  releasePointerCapture(pointerId: number): void {
    this.releaseCalls.push(pointerId); this.captured.delete(pointerId);
    // A synchronous lost event exercises teardown reentrancy, too.
    this.dispatchEvent(Object.assign(new Event('lostpointercapture'), { pointerId }));
  }
}
class DocumentFixture extends EventTarget {
  readonly body = new Node(this, 'body');
  readonly documentElement = this.body;
  hidden = false;
  constructor(readonly defaultView: EventTarget & { performance: { now(): number } }) { super(); }
  createElement(tag: string): Node { return new Node(this, tag); }
}
interface PointerOptions { x?: number; y?: number; at?: number; pointerId?: number; button?: number; buttons?: number; isPrimary?: boolean; pointerType?: string }
function fixture(t: TestContext, blocksCheekStart?: (x: number, y: number) => boolean) {
  let clock = 0;
  const view = Object.assign(new EventTarget(), { performance: { now: () => clock } });
  const owner = new DocumentFixture(view), surface = owner.createElement('section'); owner.body.append(surface);
  owner.body.style.setProperty('cursor', 'auto'); surface.style.setProperty('cursor', 'crosshair', 'important');
  const input = new PetInteraction(surface as unknown as HTMLElement, { // no-pet-ok: existing class name
    getHeadRegion: () => ({ x: 100, y: 70, radius: 25, referenceWidth: 100, mouthX: 100, mouthY: 155, mouthRadius: 12,
      cheeks: [
        { side: 'left', x: 80, y: 125, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 14, referenceWidth: 100 },
        { side: 'right', x: 120, y: 125, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 14, referenceWidth: 100 },
      ],
    }),
    blocksCheekStart,
    onState() {}, onFeedback() {}, onEvent() {}, onCancel() {},
  });
  t.after(() => input.dispose());
  function pointer(type: string, options: PointerOptions = {}) {
    clock = options.at ?? clock;
    const event = Object.assign(stamped(new Event(type, { cancelable: true }), clock), {
      clientX: (options.x ?? 80) + 10, clientY: (options.y ?? 125) + 20,
      pointerId: options.pointerId ?? 7,
      button: options.button ?? 0, buttons: options.buttons ?? (type === 'pointerdown' ? 1 : 0),
      pointerType: options.pointerType ?? 'mouse', isPrimary: options.isPrimary ?? true,
    });
    surface.dispatchEvent(event); return event;
  }
  return { pointer, surface, input };
}

test('Cheek: optional occlusion is local to the press, never cancels an acquired pinch', t => {
  const probes: number[][] = [];
  const f = fixture(t, (x, y) => { probes.push([x, y]); return x === 80; });
  f.pointer('pointermove');
  f.pointer('pointerdown');
  assert.equal(f.surface.captureCalls.length, 0);
  assert.notEqual(f.input.state.phase, 'cheek');
  f.pointer('pointerup');
  f.pointer('pointerdown', { x: 82 });
  assert.equal(f.input.state.phase, 'cheek');
  f.pointer('pointermove', { x: 80, buttons: 1 });
  assert.equal(f.input.state.phase, 'cheek');
  assert.deepEqual(probes, [[80, 125], [82, 125]]);
  f.pointer('pointerup');
  assert.equal(f.surface.captured.size, 0);
});

import { MeshBasicMaterial, Texture, Vector2 } from 'three';
import { opaqueHairAt } from '../src/stage/cheek-occlusion';

test('Hair: only confidently opaque evidence vetoes a press', () => {
  const mat = new MeshBasicMaterial();
  mat.name = 'Hair';
  assert.equal(opaqueHairAt(mat), true);
  mat.opacity = .3;
  assert.equal(opaqueHairAt(mat), false);
  mat.opacity = 1;
  mat.name = 'Skin';
  assert.equal(opaqueHairAt(mat), false);
  mat.name = 'Hair';
  mat.map = new Texture();
  assert.equal(opaqueHairAt(mat, new Vector2(.5, .5)), false);
});

test('Cheek: absent probe preserves pointer capture', t => {
  const f = fixture(t);
  f.pointer('pointerdown');
  assert.equal(f.input.state.phase, 'cheek');
  assert.equal(f.surface.captured.size, 1);
});

import { BufferGeometry, Float32BufferAttribute, Mesh, OrthographicCamera } from 'three';
import { hairAtPress } from '../src/stage/cheek-occlusion';
import { stamped } from './helpers/stamped';

test('Hair: do not reuse an old culling sphere when a triangle moves over this press', () => {
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const geo = new BufferGeometry(), mat = new MeshBasicMaterial();
  mat.name = 'hair';
  geo.setAttribute('position', new Float32BufferAttribute([2,-.5,0, 3,-.5,0, 2.5,.5,0], 3));
  const hair = new Mesh(geo, mat);
  geo.computeBoundingSphere();
  const read = () => hairAtPress(camera, [hair], 100, 100, 50, 50);
  assert.equal(read(), false);
  for (let i=0;i<3;i++) geo.attributes.position.setX(i, geo.attributes.position.getX(i)-2.5);
  assert.equal(read(), true);
  const face = new Mesh(geo, new MeshBasicMaterial());
  face.position.z = .3;
  face.updateMatrixWorld();
  assert.equal(hairAtPress(camera, [hair,face], 100, 100, 50, 50), false);
  assert.equal(read(), true);
});

test('Hair: relative and absolute morph changes affect only the current press', () => {
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  for (const relative of [true, false]) {
    const geo = new BufferGeometry(), mat = new MeshBasicMaterial();
    mat.name = 'hair';
    geo.setAttribute('position', new Float32BufferAttribute([2,-.5,0, 3,-.5,0, 2.5,.5,0], 3));
    geo.morphTargetsRelative = relative;
    geo.morphAttributes.position = [new Float32BufferAttribute(relative
      ? [-2.5,0,0, -2.5,0,0, -2.5,0,0] : [-.5,-.5,0, .5,-.5,0, 0,.5,0], 3)];
    const hair = new Mesh(geo, mat);
    for (const weight of [0, 1, 0]) {
      hair.morphTargetInfluences![0] = weight;
      assert.equal(hairAtPress(camera, [hair], 100, 100, 50, 50), weight === 1);
    }
  }
});

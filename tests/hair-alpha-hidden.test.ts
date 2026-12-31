// C-862. Keep the production canvas reader. Only message tasks advance.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Texture } from 'three';
import { hairAtPress, warmHairPress } from '../src/stage/cheek-occlusion';

test('a decoded hair map warms in slices even when timers stop', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tasks: Array<() => void> = [], reads: number[] = [];
  let turn = 0, live = 0;
  class Port extends EventTarget {
    constructor() { super(); live++; }
    peer!: Port;
    onmessage: ((e: Event) => void) | null = null;
    start() {}
    close() { live--; this.onmessage = null; }
    postMessage(data: unknown) {
      tasks.push(() => {
        const e = Object.assign(new Event('message'), { data });
        this.peer.onmessage?.(e);
        this.peer.dispatchEvent(e);
      });
    }
  }
  function replace(key: string, value: unknown) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value, writable: true });
    t.after(() => {
      if (prior) Object.defineProperty(globalThis, key, prior);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  replace('MessageChannel', class {
    port1 = new Port(); port2 = new Port();
    constructor() { this.port1.peer = this.port2; this.port2.peer = this.port1; }
  });
  replace('createImageBitmap', undefined);
  replace('OffscreenCanvas', class {
    getContext() {
      return {
        drawImage() {},
        getImageData(_x: number, _y: number, w: number, h: number) {
          reads.push(turn);
          return { data: new Uint8ClampedArray(w * h * 4).fill(255) };
        },
      };
    }
  });
  const map = new Texture({ width: 4, height: 513 } as never);
  const mesh = new Mesh(new PlaneGeometry(1,1), new MeshBasicMaterial({name:'Hair', map}));
  const camera = new OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z = 2; camera.updateMatrixWorld();
  const hit = () => hairAtPress(camera, [mesh], 100,100,50,50,undefined,true,.5);
  assert.equal(hit(), false);
  assert.equal(reads.length, 0);
  let done = false, failure: unknown;
  void warmHairPress([mesh]).then(() => { done = true; }, e => { failure = e; done = true; });
  // Never await a stalled warm-up. setImmediate drains promise continuations,
  // and at most one posted message is delivered per turn. No real ports remain.
  for (turn = 1; !done && turn <= 16; turn++) {
    tasks.shift()?.();
    await new Promise<void>(resolve => setImmediate(resolve));
  }
  if (failure) throw failure;
  assert.ok(done, 'warm-up still blocked with all message turns available');
  assert.ok(reads.length >= 2 && new Set(reads).size === reads.length, 'copy slices must yield');
  assert.equal(live, 0, 'both ports close after every slice');
  const before = reads.length;
  assert.equal(hit(), true);
  assert.equal(reads.length, before, 'the press only consults the ready plane');
});

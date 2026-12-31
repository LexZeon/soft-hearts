import assert from 'node:assert/strict';
import test from 'node:test';
import { ImageLoader, LoadingManager, type Texture } from 'three';
import { CappedTextureLoader } from '../src/stage/textures';
import { ResizePool, resizedOffThread, resizesSameOffThread, type ResizeWorker } from '../src/stage/texture-resize';

/** A PNG's head: signature, IHDR, the given chunks, IDAT. */
function png(depth = 8, type = 6, chunks: [string, number[]][] = []): Uint8Array {
  const out = [137, 80, 78, 71, 13, 10, 26, 10];
  const chunk = (name: string, data: number[]) => out.push(0, 0, 0, data.length, ...[...name].map(c => c.charCodeAt(0)), ...data, 0, 0, 0, 0);
  chunk('IHDR', [0, 0, 16, 0, 0, 0, 16, 0, depth, type, 0, 0, 0]);
  for (const [name, data] of chunks) chunk(name, data);
  chunk('IDAT', [1]);
  return new Uint8Array(out);
}
const gamma = (value: number): [string, number[]] => ['gAMA', [0, 0, value >> 8, value & 255]];

test('only the pictures measured to come out the same off the thread go there', () => {
  assert.ok(resizesSameOffThread(png()));
  assert.ok(resizesSameOffThread(png(8, 2, [['sRGB', [0]], gamma(45455), ['pHYs', [0]], ['iTXt', [0]]])));
  // Each of these gave other bytes in the measured comparison, or was never compared.
  assert.ok(!resizesSameOffThread(png(16)), '16 bit');
  assert.ok(!resizesSameOffThread(png(8, 3)), 'palette');
  assert.ok(!resizesSameOffThread(png(8, 6, [['cHRM', [0]]])), 'chromaticities');
  assert.ok(!resizesSameOffThread(png(8, 6, [['iCCP', [0]]])), 'colour profile');
  assert.ok(!resizesSameOffThread(png(8, 6, [gamma(100000 & 65535)])), 'another gamma');
  assert.ok(!resizesSameOffThread(png(8, 6, [['eXIf', [0]]])), 'orientation');
  assert.ok(!resizesSameOffThread(new Uint8Array([255, 216, 255])), 'a JPEG');
});

test('only her model\'s own PNG files are sent off the thread; the rest are shrunk at once', () => {
  const size = { width: 1024, height: 1024 };
  for (const url of ['mmd-asset://a/b.jpg', 'blob:x', 'data:image/png;base64,AA', 'mmd-asset://a/b.png']) assert.equal(resizedOffThread(url, size), null); // no Worker here
});

type Fake = ResizeWorker & { sent: { width: number }[]; ended: boolean };
const fakeWorker = (): Fake => ({ sent: [], ended: false, onmessage: null, onerror: null,
  postMessage(this: Fake, message: { width: number }) { this.sent.push(message); }, terminate(this: Fake) { this.ended = true; } }) as unknown as Fake;
const answer = (worker: Fake, data: unknown) => worker.onmessage?.call(worker as never, { data } as MessageEvent);

test('the pool gives each picture its own answer, and keeps no worker once nothing is left', async () => {
  const made: Fake[] = [];
  const pool = new ResizePool(() => { const w = fakeWorker(); made.push(w); return w; }, 2);
  const results = [1, 2, 3].map(width => pool.run(new ArrayBuffer(1), { width, height: 1 }));
  assert.equal(made.length, 2);
  answer(made[1], 'second');
  answer(made[1], 'third');
  answer(made[0], 'first');
  assert.deepEqual(await Promise.all(results), ['first', 'second', 'third']);
  assert.ok(made.every(w => w.ended));
});

test('a worker that cannot start, fails or never answers gives null and the next picture still goes', async () => {
  const size = { width: 1, height: 1 };
  assert.equal(await new ResizePool(() => { throw new Error('blocked'); }).run(new ArrayBuffer(1), size), null);
  const made: Fake[] = [];
  const pool = new ResizePool(() => { const w = fakeWorker(); made.push(w); return w; }, 1, 30);
  const failed = pool.run(new ArrayBuffer(1), size), silent = pool.run(new ArrayBuffer(1), size), fine = pool.run(new ArrayBuffer(1), size);
  made[0].onerror?.call(made[0] as never, {} as ErrorEvent);
  assert.equal(await failed, null);
  const late = made[1].onmessage!;
  assert.equal(await Promise.race([silent, new Promise(resolve => setTimeout(() => resolve('still waiting'), 500))]), null);
  assert.ok(made[1].ended);
  late.call(made[1] as never, { data: 'too late' } as MessageEvent); // its answer is nobody's
  answer(made[2], 'fine');
  assert.equal(await fine, 'fine');
});

/** The loader with stand-in images and canvases: what each texture ends up with, and when the manager says all is in. */
async function withPage(run: (load: (offThread: CappedTextureLoader['offThread']) => { texture: Texture; manager: LoadingManager; all: Promise<void> }) => Promise<void>,
  t: import('node:test').TestContext) {
  const image = { width: 4096, height: 2048, src: 'mmd-asset://a/hair.png', removeAttribute() {} };
  t.mock.method(ImageLoader.prototype, 'load', function (this: ImageLoader, url: string, onLoad: (value: unknown) => void) {
    this.manager.itemStart(url);
    queueMicrotask(() => { onLoad({ ...image }); this.manager.itemEnd(url); });
    return image as never;
  });
  const before = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, made: 'here', getContext: () => ({ drawImage() {} }) }) } as never;
  try {
    await run(offThread => {
      const manager = new LoadingManager(), loader = new CappedTextureLoader(manager);
      loader.offThread = offThread;
      const all = new Promise<void>(resolve => { manager.onLoad = () => resolve(); });
      return { texture: loader.load('hair.png'), manager, all };
    });
  } finally { globalThis.document = before; }
}
const made = (texture: Texture) => (texture.image as unknown as { made?: string; width: number } | null);

test('whatever goes wrong off the thread, the picture is still there, shrunk on the page', async t => {
  await withPage(async load => {
    for (const offThread of [() => null, async () => null, async () => { throw new Error('gone'); }]) {
      const { texture, all } = load(offThread);
      await all;
      assert.equal(made(texture)?.made, 'here');
      assert.equal(made(texture)?.width, 1024);
    }
  }, t);
});

test('the model is not ready before its pictures are, and a late one lands only on its own texture', async t => {
  await withPage(async load => {
    const finish: ((value: HTMLCanvasElement) => void)[] = [];
    const held = () => new Promise<HTMLCanvasElement>(resolve => { finish.push(resolve); });
    const old = load(held), next = load(held); // another model was picked while the first was still loading
    let oldDone = false;
    void old.all.then(() => { oldDone = true; });
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(oldDone, false);
    assert.equal(made(old.texture), null);
    finish[1]({ made: 'next' } as never);
    await next.all;
    finish[0]({ made: 'old' } as never);
    await old.all;
    assert.equal(made(next.texture)?.made, 'next');
    assert.equal(made(old.texture)?.made, 'old');
  }, t);
});

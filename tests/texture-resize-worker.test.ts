import assert from 'node:assert/strict';
import test from 'node:test';

test('the worker shrinks a picture exactly as the page does, and answers null when it cannot', async () => {
  const calls: unknown[] = [], answers: unknown[] = [];
  const scope = { onmessage: null as null | ((event: unknown) => Promise<void>), postMessage: (value: unknown) => answers.push(value) };
  Object.assign(globalThis, {
    self: scope,
    createImageBitmap: async (blob: Blob) => { calls.push(['decode', blob.type]); return { close: () => calls.push(['close']) }; },
    OffscreenCanvas: class {
      constructor(readonly width: number, readonly height: number) {}
      getContext(kind: string, options: unknown) {
        calls.push([kind, options, this.width, this.height]);
        return { set imageSmoothingQuality(value: string) { calls.push(['quality', value]); }, drawImage: (...args: unknown[]) => calls.push(['draw', ...args.slice(1)]),
          getImageData: (...args: number[]) => { calls.push(['read', ...args]); return { data: { buffer: new ArrayBuffer(4) } }; } };
      }
    },
  });
  await import('../src/stage/texture-resize-worker');
  await scope.onmessage!({ data: { bytes: new ArrayBuffer(1), width: 1024, height: 512 } });
  // The same context, quality and rectangle as resizedTextureCanvas (tests/stage-textures.test.ts): other ones give other pixels.
  assert.deepEqual(calls, [['decode', 'image/png'], ['2d', { willReadFrequently: true }, 1024, 512], ['quality', 'high'], ['draw', 0, 0, 1024, 512], ['close'], ['read', 0, 0, 1024, 512]]);
  assert.equal(answers.length, 1);
  Object.assign(globalThis, { createImageBitmap: async () => { throw new Error('bad picture'); } });
  await scope.onmessage!({ data: { bytes: new ArrayBuffer(1), width: 1, height: 1 } });
  assert.equal(answers[1], null);
});

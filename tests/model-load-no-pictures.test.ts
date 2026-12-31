// c640 (docs/claude/2026-12-24-audit-c639-640-look.md): an MMD model whose materials name no picture at all. The review read that its
// "every picture has come" never comes, so taking her on would wait out the 8 s limit. It does come: the model file itself is an item of the
// same loading manager. The real MMDLoader and FileLoader here; only the network and the picture decoding are stood in for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Texture } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadModel } from '../src/unbound/model-load';

test('a model without a single picture is all there as soon as it is loaded', async t => {
  const root = path.join(import.meta.dirname, '..', 'assets', 'bundled', 'mmdagent-ex', 'gene'), bytes = readFileSync(path.join(root, readdirSync(root)[0], 'model', 'gene.pmx'));
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(bytes)));
  const page = globalThis as { ProgressEvent?: unknown }, had = page.ProgressEvent;
  page.ProgressEvent = class { constructor(readonly type: string, init: object) { Object.assign(this, init); } };
  // No picture asked for: the materials are built, and nothing but the file goes through the manager.
  const builder = (new MMDLoader() as unknown as { meshBuilder: { materialBuilder: object } }).meshBuilder.materialBuilder;
  let asked = 0;
  t.mock.method(Object.getPrototypeOf(builder) as { _loadTexture(): unknown }, '_loadTexture', () => { asked++; return Object.assign(new Texture({ width: 1, height: 1 } as HTMLImageElement), { readyCallbacks: [] }); });
  try {
    const { textures } = await loadModel('http://127.0.0.1/model.pmx');
    assert.ok(asked > 0, 'the materials were built');
    let there = false;
    void textures.then(() => { there = true; });
    for (let i = 0; i < 20 && !there; i++) await new Promise(resolve => setImmediate(resolve));
    assert.equal(there, true);
  } finally { page.ProgressEvent = had; }
});

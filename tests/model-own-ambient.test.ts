// Each model's own look (docs/claude/2026-12-24-pale-and-dots.md 「按模型自己的值」): most MMD models get the ambient colour through the
// picture (tests/pale-mmd-ambient.test.ts); a model file with its own value keeps what it asks for. Real model files through the real
// MMDLoader; only the file read and the picture decoding are stood in for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { FileLoader, Scene, Texture, TextureLoader, type DirectionalLight, type ShaderMaterial, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadModel } from '../src/unbound/model-load';
import { CappedTextureLoader } from '../src/stage/textures';
import { addStageLights, ambientThroughTexture } from '../src/stage/model-loading';
import { ambientOnTopOfModelFile, BUNDLED_CHARACTER_MODELS } from '../shared/cards/bundled-characters';

type Toon = ShaderMaterial & { map: Texture | null; emissiveMap: Texture | null; emissive: { toArray(): number[] }; diffuse: { toArray(): number[] } };
const ASK = '这是用户确认过的样子（灰蒙蒙的观感），改之前先问';

const bundled = path.join(import.meta.dirname, '..', 'assets', 'bundled');
const mumi = () => readFileSync(path.join(bundled, 'mumi', 'model.pmx'));
const gene = () => {
  const root = path.join(bundled, 'mmdagent-ex', 'gene');
  return readFileSync(path.join(root, readdirSync(root)[0], 'model', 'gene.pmx'));
};

/** The file's bytes through MMDLoader (as the window reads it) and, with `plain`, without the app's own loading step. */
async function load(t: import('node:test').TestContext, bytes: Buffer, plain = false): Promise<Toon[]> {
  const buffer = new Uint8Array(bytes).buffer;
  t.mock.method(FileLoader.prototype, 'load', function (_url: string, onLoad: (data: ArrayBuffer) => void) { queueMicrotask(() => onLoad(buffer)); });
  const picture = function (this: TextureLoader, url: string) {
    const texture = new Texture(); texture.image = { width: 2, height: 2, data: new Uint8Array(16).fill(255) };
    // Loaded without its callback: what the loader does there (rotate the toon ramp, read alpha) needs a browser canvas.
    this.manager.itemStart(url); queueMicrotask(() => this.manager.itemEnd(url));
    return texture;
  };
  t.mock.method(TextureLoader.prototype, 'load', picture as never);
  t.mock.method(CappedTextureLoader.prototype, 'load', picture as never);
  const mesh = plain ? await new Promise<SkinnedMesh>((resolve, reject) => new MMDLoader().load('model.pmx', resolve, undefined, reject))
    : await loadModel('model.pmx').then(async loaded => { await loaded.textures; return loaded.mesh; });
  await new Promise(resolve => setImmediate(resolve));
  t.mock.restoreAll();
  return mesh.material as Toon[];
}

const look = (material: Toon) => ({ mapped: !!material.emissiveMap, emissive: material.emissive.toArray(), diffuse: material.diffuse.toArray(),
  shader: material.fragmentShader });

test('Mumi keeps her look: every material is exactly as the loader makes it', async t => {
  assert.equal(BUNDLED_CHARACTER_MODELS.find(model => model.key === 'bundled:mumi')?.ambientOnTop, 1, ASK);
  const app = await load(t, mumi()), before = await load(t, mumi(), true);
  assert.ok(app.some(material => material.map && material.emissive.toArray()[0] > 0.05), 'the materials this is about are there');
  assert.deepEqual(app.map(look), before.map(look), ASK);
});

test('Gene and a model never seen before get the fixed look: the ambient colour goes through the picture', async t => {
  // The same size as a listed file with one byte of its comment changed: another model, whatever it is called.
  const stranger = Buffer.from(mumi()); stranger[100] ^= 1;
  for (const [name, bytes] of [['Gene', gene()], ['another model', stranger]] as const) {
    const textured = (await load(t, bytes)).filter(material => material.map);
    assert.ok(textured.length > 0, name);
    assert.ok(textured.every(material => material.emissiveMap === material.map), name);
  }
});

test('the value is found by the file itself, and only a file of a listed size is hashed', () => {
  const listed = BUNDLED_CHARACTER_MODELS.find(model => model.key === 'bundled:mumi')!.files[0];
  assert.equal(ambientOnTopOfModelFile(listed.bytes, () => listed.sha256), 1);
  assert.equal(ambientOnTopOfModelFile(listed.bytes, () => 'f'.repeat(64)), 0);
  assert.equal(ambientOnTopOfModelFile(listed.bytes + 1, () => assert.fail('no need to hash')), 0);
});

test('a value in between leaves that share on top: the picture multiplies the rest', async t => {
  const material = (await load(t, mumi(), true)).find(entry => entry.map)!;
  ambientThroughTexture(material, 0.5);
  assert.equal(material.emissiveMap, material.map);
  assert.match(material.fragmentShader, /mix\( texture2D\( emissiveMap, vEmissiveMapUv \)\.rgb, vec3\( 1\.0 \), 0\.5000 \)/);
  assert.ok(!material.fragmentShader.includes('#include <emissivemap_fragment>'));
});

// The materials are one half of a look, the lights the other: both windows light her with these.
test('the stage lights are the ones her look was settled under', () => {
  const scene = new Scene(); addStageLights(scene);
  assert.deepEqual((scene.children as DirectionalLight[]).map(light => [light.type, light.color.getHexString(), light.intensity,
    light.type === 'AmbientLight' ? null : light.position.toArray()]), [
    ['AmbientLight', 'ffffff', 1.1, null],
    ['DirectionalLight', 'fff2e6', 1.6, [7, 25, 20]],
    ['DirectionalLight', 'cddcff', 0.35, [-15, 10, -8]],
  ], ASK);
});

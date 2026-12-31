// The pale window (docs/claude/2026-12-24-pale-and-dots.md): MMD's ambient colour is multiplied by the texture; three's MMDLoader puts it
// in `emissive`, added on top of the picture, so black cloth came out grey (linear 0.75 → ×0.2 = 0.105 → screen value 91).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, Color, Texture, type LoadingManager, type Material } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadModel } from '../src/unbound/model-load';

type Toon = Material & { map: Texture | null; emissiveMap: Texture | null; emissive: Color };

/** A MMDToonMaterial as MMDLoader makes it (the class is not exported: built through the loader's own material builder). */
function toon(map: Texture | null): Toon {
  const loader = new MMDLoader() as unknown as { meshBuilder: { materialBuilder: {
    _loadTexture(): Texture; _checkImageTransparency(): void; build(data: unknown, geometry: BufferGeometry): Toon[] } } };
  const builder = loader.meshBuilder.materialBuilder;
  builder._loadTexture = () => map!; builder._checkImageTransparency = () => {};
  const geometry = new BufferGeometry(); geometry.addGroup(0, 3, 0);
  return builder.build({ metadata: { format: 'pmx', materialCount: 1 }, morphs: [], textures: map ? ['cloth.png'] : [], materials: [{ name: 'cloth', diffuse: [1, 1, 1, 1],
    specular: [0, 0, 0], shininess: 5, ambient: [0.75, 0.75, 0.75], flag: 0, textureIndex: map ? 0 : -1, envTextureIndex: -1, envFlag: 0,
    toonFlag: 1, toonIndex: -1, faceCount: 1, edgeSize: 0, edgeColor: [0, 0, 0, 1] }] }, geometry)[0];
}

async function load(t: import('node:test').TestContext, materials: Toon[], arrive: () => void) {
  t.mock.method(MMDLoader.prototype, 'load', function (this: { manager: LoadingManager }, _url: string, onLoad: (mesh: unknown) => void) {
    this.manager.itemStart('cloth.png');
    onLoad({ material: materials, geometry: new BufferGeometry() });
    queueMicrotask(() => { arrive(); this.manager.itemEnd('cloth.png'); });
  });
  const loaded = await loadModel('model.pmx');
  await loaded.textures; await new Promise(resolve => setImmediate(resolve));
}

test('a loaded MMD model: the ambient colour goes through the texture, so black cloth stays black', async t => {
  const map = new Texture(), textured = toon(map), plain = toon(null);
  await load(t, [textured, plain], () => { map.image = { width: 2, height: 2 }; });
  assert.equal(textured.emissiveMap, map, 'the ambient term is multiplied by the picture');
  assert.ok(textured.emissive.r > 0.09, 'the amount of ambient is as the loader made it');
  assert.equal(plain.emissiveMap, null, 'a material without a picture is left alone');
});

test('a picture that never arrived is not multiplied in: that material looks as before', async t => {
  const map = new Texture(), textured = toon(map);
  await load(t, [textured], () => {});
  assert.equal(textured.emissiveMap, null);
});

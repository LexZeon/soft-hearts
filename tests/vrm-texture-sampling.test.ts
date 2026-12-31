/**
 * 12-05 (docs/claude/2026-12-05-one-close-eyes.md): a VRM's textures are loaded with mipmaps and anisotropic filtering. VRoid writes
 * every sampler LINEAR/LINEAR and three's glTF loader obeys, so lashes and eyeliner broke into jaggies when shown smaller than the
 * texture. Only the texture objects change; data/depth textures are left alone; a model with no textures loads as before.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DataTexture, DepthTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, NearestFilter, Object3D, Texture, type Material, type SkinnedMesh } from 'three';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { VRM_TEXTURE_ANISOTROPY, mipmapObjectTextures } from '../src/stage/model-adapter/vrm-texture-sampling';
import { syntheticVrm } from './helpers/synthetic-vrm';

(globalThis as { self?: unknown }).self ??= globalThis;
const inertTextures = () => ({ load: (_url: string, onLoad?: (texture: Texture) => void) => { const texture = new Texture(); onLoad?.(texture); return texture; },
  setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;

test('a VRM whose samplers are LINEAR/LINEAR loads with mipmapped minification and anisotropy on its colour textures', async () => {
  for (const version of ['1.0', '0.x'] as const) {
    const model = await parseVrmModel(syntheticVrm({ version, linearSamplers: true }), { textureLoader: inertTextures });
    const maps = new Set<Texture>();
    for (const mesh of model.meshes as SkinnedMesh[]) for (const material of [mesh.material].flat() as Material[]) {
      const map = (material as unknown as { map?: Texture | null }).map;
      if (map) maps.add(map);
    }
    if (version === '0.x') continue; // the synthetic 0.x file carries no texture bindings in its materials: it only has to load
    assert.ok(maps.size > 0, 'the fixture has colour textures');
    for (const map of maps) {
      assert.equal(map.minFilter, LinearMipmapLinearFilter, `${version}: minification`);
      assert.equal(map.magFilter, LinearFilter, `${version}: magnification stays linear`);
      assert.equal(map.generateMipmaps, true, `${version}: mipmaps are generated`);
      assert.equal(map.anisotropy, VRM_TEXTURE_ANISOTROPY, `${version}: anisotropy`);
    }
  }
});

test('data and depth textures are not touched, and an object with no textures is fine', () => {
  const data = new DataTexture(new Uint8Array(4), 1, 1); data.minFilter = NearestFilter; data.magFilter = NearestFilter; data.generateMipmaps = false;
  const depth = new DepthTexture(4, 4); depth.minFilter = NearestFilter;
  const colour = new Texture(); colour.minFilter = LinearFilter;
  const root = new Object3D();
  root.add(new Mesh(undefined, new MeshBasicMaterial({ map: colour, alphaMap: data })), new Mesh(undefined, [new MeshBasicMaterial({ map: depth }), new MeshBasicMaterial()]), new Object3D());
  assert.equal(mipmapObjectTextures(root), 1, 'only the image texture changes');
  assert.equal(colour.minFilter, LinearMipmapLinearFilter);
  assert.equal(data.minFilter, NearestFilter); assert.equal(data.generateMipmaps, false); assert.equal(data.anisotropy, 1);
  assert.equal(depth.minFilter, NearestFilter); assert.equal(depth.anisotropy, 1);
  assert.equal(mipmapObjectTextures(new Object3D()), 0);
  assert.equal(mipmapObjectTextures(root), 0, 'run again: nothing left to change');
});

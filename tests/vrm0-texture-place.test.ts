/**
 * VRM 0.x: where the picture lies on her (shared/stage/vrm/vrm0-mtoon.ts). Real files write [offsetX, offsetY, scaleX, scaleY]; read as scale, offset
 * the ordinary [0, 0, 1, 1] became a scale of nothing: her face had no eyes and no mouth, each part one colour.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { translateVrm0Materials } from '../shared/stage/vrm/vrm0-mtoon';

type Place = { offset: number[]; scale: number[] } | undefined;
const TEXTURES = { _MainTex: 0, _ShadeTexture: 1, _RimTexture: 2, _OutlineWidthTexture: 3 };

/** The place of the colour picture and of every other one of the material, as the glTF reader is told it. */
function placesOf(st: unknown): Place[] {
  const json = { materials: [{ name: 'face' }] as Record<string, any>[], textures: [{}, {}, {}, {}],
    extensions: { VRM: { materialProperties: [{ name: 'face', shader: 'VRM/MToon', floatProperties: {}, textureProperties: TEXTURES, vectorProperties: { _MainTex: st } }] } } };
  assert.equal(translateVrm0Materials(json).translated, 1);
  const [face] = json.materials, mtoon = face.extensions.VRMC_materials_mtoon;
  return [face.pbrMetallicRoughness.baseColorTexture, mtoon.shadeMultiplyTexture, mtoon.rimMultiplyTexture, mtoon.outlineWidthMultiplyTexture]
    .map(texture => { assert.ok(texture, 'every picture is still there'); return texture.extensions?.KHR_texture_transform; });
}

test('the ordinary [0, 0, 1, 1] of a 0.x file leaves every picture where it is', () => {
  for (const place of placesOf([0, 0, 1, 1])) assert.equal(place, undefined);
  for (const place of placesOf(undefined)) assert.equal(place, undefined);
});

test('a moved and scaled picture: offset first, then scale, and v counted from the top', () => {
  for (const place of placesOf([0.25, 0.5, 0.5, 0.25])) assert.deepEqual(place, { offset: [0.25, 0.25], scale: [0.5, 0.25] });
  // Only moved up by a quarter: from the top that is a quarter less.
  for (const place of placesOf([0, 0.25, 1, 1])) assert.deepEqual(place, { offset: [0, -0.25], scale: [1, 1] });
});

test('a scale of nothing is never meant: written the other way round it is read so, otherwise the picture is left alone', () => {
  for (const st of [[1, 1, 0, 0], [0, 0, 0, 0], [0.5, 0, 0, 0]]) for (const place of placesOf(st)) assert.equal(place, undefined, JSON.stringify(st));
  for (const place of placesOf([2, 4, 0, 0])) assert.deepEqual(place, { offset: [0, -3], scale: [2, 4] });
});

test('two materials of one name each keep their own colours', () => {
  const property = (red: number) => ({ name: 'cloth', shader: 'VRM/MToon', floatProperties: {}, textureProperties: {}, vectorProperties: { _Color: [red, 0, 0, 1] } });
  const json = { materials: [{ name: 'cloth' }, { name: 'cloth' }] as Record<string, any>[], extensions: { VRM: { materialProperties: [property(1), property(0)] } } };
  assert.equal(translateVrm0Materials(json).translated, 2);
  assert.deepEqual(json.materials.map(material => material.pbrMetallicRoughness?.baseColorFactor[0]), [1, 0]);
});

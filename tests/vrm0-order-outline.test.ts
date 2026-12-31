/**
 * VRM 0.x: which see-through part is drawn after which, and how thick the outline is (shared/stage/vrm/vrm0-mtoon.ts, vrm-read.ts). What is asked for is
 * what the format's own reader does with the same numbers (pixiv, three-vrm-materials-v0compat).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readVrm } from '../shared/stage/vrm/vrm-read';
import { translateVrm0Materials } from '../shared/stage/vrm/vrm0-mtoon';

type Part = { queue?: number; mode: number };
function stepsOf(parts: Part[]): number[] {
  const json = { materials: parts.map((_, i) => ({ name: `part ${i}` })) as Record<string, any>[], extensions: { VRM: { materialProperties: parts.map(({ queue, mode }, i) => (
    { name: `part ${i}`, shader: 'VRM/MToon', floatProperties: { _BlendMode: mode }, textureProperties: {}, vectorProperties: {}, ...(queue === undefined ? {} : { renderQueue: queue }) })) } } };
  assert.equal(translateVrm0Materials(json).translated, parts.length);
  return json.materials.map(material => material.extensions.VRMC_materials_mtoon.renderQueueOffsetNumber);
}
const outlineOf = (mode: number, width: number) => {
  const json = { materials: [{ name: 'body' }] as Record<string, any>[], extensions: { VRM: { materialProperties: [
    { name: 'body', shader: 'VRM/MToon', floatProperties: { _OutlineWidthMode: mode, _OutlineWidth: width }, textureProperties: {}, vectorProperties: {} }] } } };
  translateVrm0Materials(json);
  const { outlineWidthMode, outlineWidthFactor } = json.materials[0].extensions.VRMC_materials_mtoon;
  return [outlineWidthMode, outlineWidthFactor];
};

test('plain see-through parts keep their order within -9 to 0, the last one at 0, whatever numbers the file uses', () => {
  assert.deepEqual(stepsOf([{ queue: 3000, mode: 2 }, { queue: 4500, mode: 2 }, { queue: 3000, mode: 2 }]), [-1, 0, -1]);
  assert.deepEqual(stepsOf([{ queue: 2990, mode: 2 }, { queue: 2501, mode: 2 }, { queue: 2700, mode: 2 }]), [0, -2, -1]);
  assert.deepEqual(stepsOf([{ mode: 2 }]), [0]);
});

test('those that also write depth keep theirs within 0 to 9, the first one at 0, counted apart from the plain ones', () => {
  assert.deepEqual(stepsOf([{ queue: 2501, mode: 3 }, { queue: 2502, mode: 3 }]), [0, 1]);
  assert.deepEqual(stepsOf([{ queue: 2501, mode: 3 }, { queue: 3000, mode: 2 }, { queue: 3001, mode: 2 }, { queue: 2502, mode: 3 }]), [0, -1, 0, 1]);
});

test('more than ten steps share the farthest one, and none leaves the range', () => {
  const twelve = (mode: number) => stepsOf(Array.from({ length: 12 }, (_, i) => ({ queue: 2900 + i, mode })));
  assert.deepEqual(twelve(2), [-9, -9, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0]);
  assert.deepEqual(twelve(3), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9]);
});

test('parts that hide what is behind them have no step', () => {
  assert.deepEqual(stepsOf([{ queue: 2000, mode: 0 }, { queue: 2450, mode: 1 }]), [0, 0]);
});

test('the outline is as thick as the file says: a hundredth, in both ways of measuring', () => {
  assert.deepEqual(outlineOf(2, 0.5), ['screenCoordinates', 0.005]);
  assert.deepEqual(outlineOf(1, 0.5), ['worldCoordinates', 0.005]);
  assert.deepEqual(outlineOf(0, 0.5), ['none', 0]);
});

test('two parts of one name each keep their own outline when the whole file is read', () => {
  const outline = (width: number) => ({ name: 'cloth', shader: 'VRM/MToon', floatProperties: { _OutlineWidthMode: 1, _OutlineWidth: width }, vectorProperties: {}, textureProperties: {} });
  const bones = [{ bone: 'hips', node: 0 }];
  const read = readVrm({ json: { asset: { version: '2.0' }, nodes: bones.map(({ bone }) => ({ name: bone })), materials: [{ name: 'cloth' }, { name: 'cloth' }],
    extensions: { VRM: { meta: {}, humanoid: { humanBones: bones }, materialProperties: [outline(0.2), outline(0.4)] } } } as never });
  assert.deepEqual([...read.outlines].map(([at, { width }]) => [at, width]), [[0, 0.002], [1, 0.004]]);
});

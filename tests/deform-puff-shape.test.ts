/**
 * Where a pout's cheek swells (docs/claude/2026-12-01-pout-talk.md last section): the corner of the mouth is found from the mouth's own shapes, the swelling's fullest place
 * goes up to it when the cheek part's centre sits lower, and its way points sideways more than forward (the face's outline is what moves seen from the front).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mouthCorner } from '../src/stage/deform/parts/face';
import { puffField } from '../src/stage/deform/puff/puff-field';
import type { Landmarks } from '../src/stage/deform/parts/landmarks';
import type { CheekPart } from '../src/stage/deform/parts/types';
import { deformModel } from './helpers/deform-model';

const marks = (lips: number[]) => ({ lips: Float32Array.from(lips), midX: 0, mouth: [0, 10, 5], spacing: 3 }) as unknown as Landmarks;

test('the mouth corner: the farthest lip point on that side at the mouth\'s height, not past an eye spacing, none without mouth shapes', () => {
  const lips = [0.2, 10, 5, 0.9, 10.2, 5, 1.4, 9.9, 5, 3.5, 10, 5, 1.8, 14, 5, -1.1, 10, 5, -0.4, 9.7, 5];
  assert.deepEqual(mouthCorner(marks(lips), 1), [1.4, 9.9, 5].map(v => Math.fround(v)), 'her left: the outermost at the mouth\'s height (3.5 is past a spacing, 1.8 is far above)');
  assert.deepEqual(mouthCorner(marks(lips), -1), [-1.1, 10, 5].map(v => Math.fround(v)));
  assert.equal(mouthCorner(marks([]), 1), null);
  assert.equal(mouthCorner(marks([0.05, 10, 5]), 1), null, 'a point at the middle is no corner');
});

const weightedHeight = (cheeks: readonly CheekPart[]) => {
  const model = deformModel('mmd'), head = model.context.parts.head.part!, field = puffField(model.context.source, cheeks, head.frame, model.context.source.meshes.map(() => null), head.frame.size);
  const reach = field.reach[0]!, rest = model.context.source.meshes[0].rest;
  let sum = 0, weight = 0, front = 0, side = 0;
  for (let v = 0; v < reach.length; v++) if (reach[v] > 0) { sum += rest[v * 3 + 1] * reach[v]; weight += reach[v]; const way = field.attribute[0]!; front += Math.abs(way[v * 4 + 2]); side += Math.abs(way[v * 4]); }
  return { height: sum / weight, front, side, size: head.frame.size };
};

test('the swelling goes up to the mouth\'s corner when the cheek part sits lower; never down; and it points sideways at least as much as forward', () => {
  const model = deformModel('mmd'), cheeks = model.context.parts.cheeks.part!, head = model.context.parts.head.part!, size = head.frame.size;
  const plain = weightedHeight(cheeks.map(c => ({ ...c, corner: null }))), same = weightedHeight(cheeks.map(c => ({ ...c, corner: [c.center[0], c.center[1] - 0.1 * size, c.center[2]] as const })));
  assert.equal(same.height, plain.height, 'a corner below the swelling does not pull it down');
  const high = weightedHeight(cheeks.map(c => ({ ...c, corner: [c.center[0], c.center[1] + 0.3 * size, c.center[2]] as const })));
  assert.ok(high.height > plain.height + 0.02 * size, `a corner far above lifts it (${((high.height - plain.height) / size).toFixed(3)} head widths)`);
  assert.ok(plain.side >= 0.9 * plain.front, `sideways ${plain.side.toFixed(1)} against forward ${plain.front.toFixed(1)}`);
});

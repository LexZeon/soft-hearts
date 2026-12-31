import assert from 'node:assert/strict';
import test from 'node:test';
import { StageModelProfile } from '../src/stage/model-profile';
import { UnboundMouth } from '../src/unbound/mouth';
import { toyModel, toThreeMesh, type ToyMorph } from './helpers/model-fixtures';

const brow: ToyMorph = { name: 'あ', region: 'brows', amount: 0.3 };
const lips: ToyMorph = { name: 'mouth_a', region: 'mouth', amount: 0.38 };

function drive(morphs: ToyMorph[], expected: number) {
  const mesh = toThreeMesh(toyModel({ morphs }));
  try {
    const checked = new StageModelProfile(mesh, { reviewed: false });
    assert.ok(checked.profile);
    assert.equal(checked.indices.mouth, expected);
    const mouth = UnboundMouth.forMesh(mesh, checked.profile);
    if (expected < 0) { assert.ok(mouth === null, 'the rejected opener must not create a mouth'); return; }
    assert.ok(mouth);
    mouth.speaking(true);
    let peak = 0;
    const values = mesh.morphTargetInfluences!;
    for (let frame = 0; frame < 90; frame++) {
      mouth.restore();
      assert.ok(values.every(weight => weight === 0));
      mouth.apply(1 / 60);
      peak = Math.max(peak, values[expected]);
      values.forEach((weight, index) => { if (index !== expected) assert.equal(weight, 0, 'decoy on frame ' + frame); });
    }
    assert.ok(peak > 0);
  } finally { mesh.geometry.dispose(); }
}

test('speech uses the checked mouth instead of a brow named あ', () => drive([brow, lips], 1));
test('an o-only mouth opens', () => drive([{ ...lips, name: 'お' }], 0));
test('a rejected opener stays rejected', () => drive([brow], -1));

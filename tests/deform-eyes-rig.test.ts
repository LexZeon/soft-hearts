// The eyes tool on a synthetic body whose eyes are built as many MMD models build them (tests/helpers/synthetic-parts-body.ts, eyeRig:
// nothing from a real model): a coarse iris and its lights on small bones under the eye bone, the lights materials of their own.
// "What the eyeball carries" is the eye bone and what is below it (src/stage/deform/eyes/eyes-field.ts): read as the eye bone alone, such
// an eye had no iris, and its lights were given the eyeball's turn a second time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { eyesField } from '../src/stage/deform/eyes/eyes-field';
import { physicsOwned } from '../src/stage/deform/owned';
import { findParts } from '../src/stage/deform/parts';
import { SoftLayer } from '../src/stage/deform/soft-layer';
import { asMmd, synthBody, type Synth } from './helpers/synthetic-parts-body';

const rig = (edit?: (s: Synth) => void, overEye = false) => {
  const s = synthBody({ eyeRig: 'layered', overEye });
  edit?.(s);
  const { source } = asMmd(s), parts = findParts(source);
  return { source, parts, field: eyesField(source, parts, physicsOwned(source)) };
};

test('the iris and the lights on small bones under the eye bone are the eyeball\'s: the iris is found, the lights are not turned twice', () => {
  const { source, parts, field } = rig();
  assert.ok(field, parts.eyes.why);
  for (const side of field.sides) {
    assert.equal(side.irisPoints, 25, 'the whole coarse iris, though none of it is on the eye bone itself');
    assert.equal(side.highlightPoints, 16 + 15, 'the dot and the arc');
    assert.equal(side.carried, 1, 'the eyeball already turns its lights');
    assert.equal(source.bones[side.bone].name, side.side === 1 ? '左目' : '右目', 'read at the eye bone, not at the small ones');
    assert.ok(side.irisRadius > 0.2 && side.irisRadius < 0.6 && side.highlightRadius > 0.2 && side.highlightRadius < 0.6, `${side.irisRadius} ${side.highlightRadius} head widths`);
  }
  // the four numbers of a point: her left light, her right light, her left iris, her right iris; a point is one thing of one eye
  const names = new Map<number, string>(), mesh = source.meshes[0], values = field.attribute[0]!;
  for (const material of mesh.materials) for (const v of material.vertices) names.set(v, material.name);
  let lights = 0, iris = 0;
  for (let v = 0; v < mesh.rest.length / 3; v++) {
    const four = [values[v * 4], values[v * 4 + 1], values[v * 4 + 2], values[v * 4 + 3]], left = mesh.rest[v * 3] > 0, name = names.get(v) ?? '';
    if (name === '目光' || name === '目光2') { assert.deepEqual(four, left ? [1, 0, 0, 0] : [0, 1, 0, 0], name); lights++; }
    else if (name === '目') { assert.deepEqual(four, left ? [0, 0, 1, 0] : [0, 0, 0, 1], name); iris++; }
    else assert.deepEqual(four, [0, 0, 0, 0], `${name}: the cheek's and the nose's lights, the skin and the hair are none of it`);
  }
  assert.deepEqual([lights, iris], [62, 50]);
  const status = new SoftLayer({ source, parts }).state().status.find(entry => entry.tool === 'eyes')!;
  assert.deepEqual([status.usable, status.reason], [true, null], 'and the tool is made');
});

test('below a bone that a physics part swings, nothing is the eyeball\'s: that iris is left alone', () => {
  const { field } = rig(s => {
    for (const side of ['左', '右']) {
      const eye = s.bones.findIndex(bone => bone.name === `${side}目`), layer = s.bones.findIndex(bone => bone.name === `${side}目前`);
      const swing = { ...s.bones[layer], name: `${side}目揺れ`, parent: eye, physics: true };
      // in the spec's order a parent comes before its child: the swinging bone takes the layer's place, the layer goes to the end, under it
      const moved = s.bones.length;
      s.bones.push({ ...s.bones[layer], parent: layer });
      s.bones[layer] = swing;
      for (let i = 0; i < s.bone.length; i++) if (s.bone[i] === layer && s.weight[i] > 0) s.bone[i] = moved;
    }
  });
  assert.ok(field, 'the lights on the other small bone are still found');
  for (const side of field.sides) {
    assert.equal(side.irisPoints, 0, 'the iris hangs below a swinging bone now');
    assert.equal(side.highlightPoints, 16 + 15, 'the lights are still lights');
    assert.ok(Math.abs(side.carried - 15 / 31) < 1e-6, `the dot hung there too and is no longer carried; the arc is on the bone that is still the eyeball's (${side.carried})`);
  }
});

// 12-04 (Codex C-460, read from the code): a lens's glint and a tear's shine are named highlights and lie over the iris; lashes can hang on
// the very bone that carries the iris. None of them is the eye: the glint would turn with her eyes, the lashes would shrink with her iris.
test('at the eye and not the eye: a lens\'s glint, a tear\'s shine and lashes on the iris\'s own bone are left as they are', () => {
  const plain = rig().field, { source, parts, field } = rig(undefined, true);
  assert.ok(plain && field, parts.eyes.why);
  for (const [i, side] of field.sides.entries()) {
    assert.equal(side.highlightPoints, 16 + 15, 'the eye\'s own two lights, and no more');
    assert.equal(side.irisPoints, 25, 'the iris, without the lashes that hang on its bone');
    assert.deepEqual([side.iris, side.irisRadius, side.highlightRadius, side.carried], [plain.sides[i].iris, plain.sides[i].irisRadius, plain.sides[i].highlightRadius, plain.sides[i].carried], 'measured as without them');
  }
  const mesh = source.meshes[0], values = field.attribute[0]!, seen = new Map<string, number>();
  for (const material of mesh.materials) {
    if (!['GlassHighlight', '涙ハイライト', '睫毛'].includes(material.name)) continue;
    for (const v of material.vertices) {
      assert.deepEqual([values[v * 4], values[v * 4 + 1], values[v * 4 + 2], values[v * 4 + 3]], [0, 0, 0, 0], material.name);
      seen.set(material.name, (seen.get(material.name) ?? 0) + 1);
    }
  }
  assert.deepEqual([...seen].sort(), [['GlassHighlight', 32], ['涙ハイライト', 32], ['睫毛', 28]].sort(), 'all of them were there to be taken');
});

// C-482 (optional): a model may name its own expressions with an exporter prefix ("EA_brow_sad") while the slot aliases have the plain part
// name ("brow_sad"). The custom-expression step only looked up the alias text itself, so the model's brow shape was never found; if the model
// also had a generic "sad" (a mouth-only or whole-face shape) that one won instead. A part-specific alias now also matches a custom expression
// that ends with it, after the exact part names and before the generic aliases. Synthetic VRM only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, glbWithJson } from '../shared/foundation/glb-json';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import type { LoadedModel, MorphBind } from '../src/stage/model-adapter/types';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

// three's glTF loader reads `self.URL` for embedded images (a browser global); node has the same URL on globalThis.
(globalThis as { self?: unknown }).self ??= globalThis;

const namesOf = (binds: readonly MorphBind[]) =>
  [...new Set(binds.map(bind => Object.entries(bind.mesh.morphTargetDictionary ?? {}).find(([, index]) => index === bind.index)?.[0]))];

async function load(edit: (json: Record<string, any>) => void): Promise<LoadedModel> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const bytes = syntheticVrm({ face: 'full', body: 'full', customFace: true });
  const json = readGlbJson(bytes)! as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  edit(json);
  return parseVrmModel(glbWithJson(bytes, json), { textureLoader: inertTextures, relaxArms: false });
}

test('C-482: a custom expression named with an exporter prefix ("EA_brow_sad") is found for the sad slot, ahead of a generic "sad"', async () => {
  const model = await load(json => {
    const expressions = json.extensions.VRMC_vrm.expressions;
    const mouth = expressions.preset.sad.morphTargetBinds[0], brow = expressions.custom.brow_sad.morphTargetBinds[0];
    delete expressions.preset.sad;
    // The brow shape is prefixed; a generic, mouth-only "sad" sits beside it (the C-481 counter-example).
    delete expressions.custom.brow_sad;
    expressions.custom.EA_brow_sad = { morphTargetBinds: [{ ...brow, weight: 1 }] };
    expressions.custom.sad = { morphTargetBinds: [{ ...mouth, weight: 1 }] };
  });
  try {
    assert.deepEqual(namesOf(model.expression('sad')), ['EA_brow_sad'], 'the prefixed brow shape, not the mouth-only "sad"');
  } finally { model.dispose(); }
});

test('C-482: a prefixed expression is found even when it is the only sad shape (no generic alias beside it)', async () => {
  const model = await load(json => {
    const expressions = json.extensions.VRMC_vrm.expressions;
    delete expressions.preset.sad;
    const brow = expressions.custom.brow_sad.morphTargetBinds[0];
    delete expressions.custom.brow_sad;
    expressions.custom.EA_brow_sad = { morphTargetBinds: [{ ...brow, weight: 1 }] };
  });
  try {
    assert.deepEqual(namesOf(model.expression('sad')), ['EA_brow_sad']);
  } finally { model.dispose(); }
});

test('C-482: a generic alias still matches exactly when no part-specific expression exists', async () => {
  const model = await load(json => {
    const expressions = json.extensions.VRMC_vrm.expressions;
    delete expressions.preset.sad;
    delete expressions.custom.brow_sad;
  });
  try {
    // No sad shape of the model's own (the preset was removed): the slot falls through without inventing one.
    assert.deepEqual(namesOf(model.expression('sad')), []);
  } finally { model.dispose(); }
});

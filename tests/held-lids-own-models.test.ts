/**
 * Her eyes while she talks, on models the user brings (docs/claude/2026-12-21-eyes-shut-while-talking.md, 用户自己的模型): a VRM whose only smile is
 * one "happy" for the whole face, and smile eyes that are pieces of their own laid over hers. Her eyes come back after the laugh's moment as on
 * the bundled models, and her mouth, cheeks and brows keep the smile. Read off the face as drawn, in the real frame loop of both stages.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, SkinnedMesh, MeshBasicMaterial, Skeleton } from 'three';
import { PART_MIX_KNOBS as K } from '../shared/behaviors/part-mix/knobs';
import { LIDS_BACK, laidOverEyes, smileEyePart, smilesWithMouth, type SmileFace } from '../shared/behaviors/part-mix/smile-eyes';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { IntentLayer } from '../src/unbound/intent-layer';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { smileSplit } from '../src/unbound/model/smile-split';
import { EYES_SPREAD } from '../shared/stage';
import { standardMorphBinds } from '../src/unbound/model/body-transfer';
import { laidFace } from '../src/unbound/model/standard-face';
import { StandardBody } from '../src/unbound/model/standard-body';
import { syntheticVrm } from './helpers/synthetic-vrm';
import type { SmileKind } from './helpers/synthetic-vrm-face';
import { smileRig, type DrawnSmile } from './helpers/talk-eyes-models';
import { TALK_FROM, talkEyesRun, type TalkFrame, type TalkStage } from './helpers/talk-eyes-run';
import { inertTextures } from './helpers/unbound-vrm';

type Row = TalkFrame & { drawn: DrawnSmile };
/** A laugh, a second one, a content face, a warm smile: each held to the next. */
const BEATS = [{ at: 0.3, word: 'laugh' }, { at: 5, word: 'laugh' }, { at: 10, word: 'content' }, { at: 15, word: 'smile-warm' }];
async function run(kind: SmileKind, stage: TalkStage, fps: number, lips = false, smileName?: string): Promise<Row[]> {
  const { rig, drawn } = await smileRig(kind, { lips, ...(smileName ? { smileName } : {}) }), rows: Row[] = [];
  try { await talkEyesRun(rig, fps, { stage, mood: 'calm', talkS: 20, beats: BEATS, after: 4, each: (_t, _k, _rig, frame) => { rows.push({ ...frame, drawn: drawn() }); } }); } finally { rig.close(); }
  return rows;
}
const quiet = (rows: readonly Row[], from: number, to: number) => rows.filter((r, i) => r.t >= TALK_FROM + from && r.t < TALK_FROM + to && r.natural < 0.01 && (rows[i - 1]?.natural ?? 0) < 0.01);
const range = (rows: readonly Row[], of: (r: Row) => number) => ({ least: Math.min(...rows.map(of)), most: Math.max(...rows.map(of)) });
const eyes = (r: Row) => Math.max(r.drawn.lids, r.drawn.arcs);

const RUNS: readonly [SmileKind, TalkStage, number][] = [['whole', 'full', 60], ['whole', 'full', 30], ['whole', 'window', 60], ['whole', 'window', 30], ['whole-over', 'full', 30], ['whole-over', 'window', 60]];
for (const [kind, stage, fps] of RUNS) test(`one shape for the whole smile (${kind}), ${stage}, ${fps} fps: her eyes come back, mouth, cheeks and brows keep it`, async () => {
  const rows = await run(kind, stage, fps), rest = kind === 'whole' ? K.smileLidsRest : 0;
  for (const from of [0.3, 5]) {
    const shut = quiet(rows, from, from + 4.6).filter(r => eyes(r) > 0.65).length / fps, held = quiet(rows, from + 3, from + 4.6), lids = range(held, eyes);
    assert.ok(shut > 0.7 && shut < 1.6, `at ${from}: shut for ${shut.toFixed(2)} s`);
    assert.ok(Math.abs(lids.least - rest) < 0.02 && Math.abs(lids.most - rest) < 0.02, `at ${from}: her eyes rest at ${rest} (${lids.least.toFixed(2)}..${lids.most.toFixed(2)})`);
    for (const part of ['mouth', 'cheek', 'brow'] as const) assert.ok(range(held, r => r.drawn[part]).least > 0.95, `at ${from}: the smile stays on her ${part} (${range(held, r => r.drawn[part]).least.toFixed(2)})`);
  }
  // Content: shut once in full screen (never past shut), then the smile in all of her face; a warm smile leaves her mouth smiling with open eyes.
  assert.ok(range(quiet(rows, 10, 15), r => r.drawn.lids).most <= 1.001, 'a content face shuts her eyes, not past shut');
  for (const [name, from] of [['content', 13.2], ['a warm smile', 18.4]] as const) {
    const held = quiet(rows, from, from + 1.5);
    assert.ok(range(held, eyes).most < K.smileLidsRest + 0.03, `${name}: open (${range(held, eyes).most.toFixed(2)})`);
    assert.ok(range(held, r => r.drawn.mouth).least > 0.6, `${name}: her mouth smiles (${range(held, r => r.drawn.mouth).least.toFixed(2)})`);
  }
  // What is read is what is drawn, all of it goes home, and nothing jumps: the opening is no quicker than on the bundled models.
  for (const r of rows) assert.ok(Math.abs(r.closure - Math.min(1, eyes(r))) < 0.02 || r.natural > 0, `${r.t.toFixed(2)}: read ${r.closure.toFixed(2)}, drawn ${eyes(r).toFixed(2)}`);
  const end = rows.at(-1)!.drawn;
  assert.ok(eyes(rows.at(-1)!) < 0.01 && end.mouth < 0.03 && end.brow < 0.03, `back to her calm face (a hint of a smile is her mood's): ${JSON.stringify(end)}`);
  let up = 0, down = 0, face = 0;
  for (let i = 1; i < rows.length; i++) if (rows[i].natural < 0.01 && rows[i - 1].natural < 0.01) { const d = (eyes(rows[i]) - eyes(rows[i - 1])) * fps; up = Math.max(up, d); down = Math.max(down, -d); face = Math.max(face, Math.abs(rows[i].drawn.mouth - rows[i - 1].drawn.mouth) * fps); }
  console.log(`${kind} ${stage} ${fps}: closing ${up.toFixed(2)}/s, opening ${down.toFixed(2)}/s, mouth ${face.toFixed(2)}/s`);
  assert.ok(up < 5 && down < 2.6 && face < 7.5, `closing ${up.toFixed(2)}, opening ${down.toFixed(2)}, mouth ${face.toFixed(2)} a second`);
});

// 2026-12-22: the same face with the shape called what an eye's or a mouth's own shape is called on other models. Before, "happy_eyes" kept her eyes
// shut for as long as she laughed, and with "smile" a warm smile (her mouth's) shut them.
for (const [name, kind, stage, fps] of [['happy_eyes', 'whole', 'full', 60], ['happy_eyes', 'whole-over', 'window', 30], ['smile', 'whole', 'window', 60], ['smile', 'whole', 'full', 30]] as const)
  test(`the whole smile in one shape called "${name}" (${kind}), ${stage}, ${fps} fps: as any other name`, async () => {
    const [named, plain] = [await run(kind, stage, fps, false, name), await run(kind, stage, fps)];
    for (const from of [2.8, 7.8, 13.2, 18.4]) {
      const held = quiet(named, from, from + 1.5);
      assert.ok(range(held, eyes).most < K.smileLidsRest + 0.03, `at ${from}: her eyes are open (${range(held, eyes).most.toFixed(2)})`);
      assert.ok(range(held, r => r.drawn.mouth).least > 0.6 && range(held, r => r.drawn.brow).least > 0.6, `at ${from}: the smile stays (${range(held, r => r.drawn.mouth).least.toFixed(2)})`);
    }
    if (name === 'happy_eyes') named.forEach((r, i) => { for (const part of ['lids', 'arcs', 'mouth', 'cheek', 'brow'] as const) assert.ok(Math.abs(r.drawn[part] - plain[i].drawn[part]) < 1e-6, `${r.t.toFixed(2)}: ${part}`); });
  });

for (const [stage, fps, lips] of [['full', 60, true], ['window', 30, true], ['full', 30, false]] as const) test(`"^ ^" eyes of their own, ${stage}, ${fps} fps, ${lips ? 'a mouth smile beside them' : 'no mouth smile'}: they go after the laugh's moment, and are read as shut while they show`, async () => {
  const rows = await run('over', stage, fps, lips);
  for (const from of [0.3, 5]) {
    const shut = quiet(rows, from, from + 4.6).filter(r => r.drawn.arcs > 0.65).length / fps, held = quiet(rows, from + 3, from + 4.6);
    assert.ok(shut > 0.7 && shut < 1.6, `at ${from}: over her eyes for ${shut.toFixed(2)} s`);
    assert.ok(range(held, r => r.drawn.arcs).most < 0.01 && range(held, r => r.drawn.iris).most < 0.01, `at ${from}: her own eyes again (${range(held, r => r.drawn.arcs).most.toFixed(2)})`);
    if (lips) assert.ok(range(held, r => r.shapes.mouthSmile).least > 0.25, 'the smile stays on her mouth');
  }
  for (const from of [13.2, 18.4]) assert.ok(range(quiet(rows, from, from + 1.5), r => r.drawn.arcs).most < 0.02, `at ${from}: her own eyes`);
  for (const r of rows) assert.ok(r.closure >= Math.min(1, r.drawn.arcs) - 0.02, `${r.t.toFixed(2)}: ${r.drawn.arcs.toFixed(2)} over her eyes, read ${r.closure.toFixed(2)}`);
});

/** A small flat face: two eyes (upper lid row, lower lid row), a brow over each, a mouth; eye width 2, the lids 1 apart. */
function flat(smile: (kind: 'upper' | 'lower' | 'brow' | 'mouth' | 'arc', x: number) => [number, number, number] | null): SmileFace & { pieceOf(v: number): number } {
  const points: { kind: 'upper' | 'lower' | 'brow' | 'mouth' | 'arc'; at: [number, number, number] }[] = [];
  for (const side of [-2, 2]) for (let k = 0; k <= 8; k++) { const x = side - 1 + k / 4;
    points.push({ kind: 'upper', at: [x, 1, 0] }, { kind: 'lower', at: [x, 0, 0] }, { kind: 'brow', at: [x, k < 3 ? 0.95 : 1.4, 0] }, { kind: 'arc', at: [x, 0.5, -3] }); }
  for (let k = 0; k <= 8; k++) points.push({ kind: 'mouth', at: [(k - 4) / 4, -2, 0] });
  const piece = { upper: 0, lower: 0, mouth: 0, brow: 1, arc: 2 };
  return { count: points.length, rest: (v, a) => points[v].at[a], blink: (v, a) => points[v].kind === 'upper' && a === 1 ? -1 : 0,
    smile: (v, a) => smile(points[v].kind, points[v].at[0])?.[a] ?? 0, pieceOf: v => piece[points[v].kind] };
}
const parts = (face: ReturnType<typeof flat>, kind: 'upper' | 'lower' | 'brow' | 'mouth' | 'arc') => { const part = smileEyePart(face)!, at = ['upper', 'lower', 'brow', 'arc'].indexOf(kind); return kind === 'mouth' ? [...part.slice(-9)] : [...part].filter((_, v) => v < part.length - 9 && v % 4 === at); };

test('eyes laid over hers are told from a lower lid that lifts, from either side of the face, and from a mouth', () => {
  assert.equal(laidOverEyes(flat(kind => kind === 'arc' ? [0, 0, 3.2] : null)), true);
  assert.equal(laidOverEyes(flat(kind => kind === 'arc' ? [0, 0, -3.2] : null)), true, 'a face that looks the other way (VRM 0.x)');
  assert.equal(laidOverEyes(flat(kind => kind === 'lower' ? [0, 0.6, 0.05] : null)), false, 'smiling lower lids never shut her eyes: left as they are');
  assert.equal(laidOverEyes(flat(kind => kind === 'mouth' ? [0, 0.3, 0.5] : kind === 'brow' ? [0, 0.3, 0] : null)), false);
  assert.equal(laidOverEyes(flat(() => null)), false);
});

test('a whole-face smile taken apart: lids, lower lids and laid-over eyes are the eyes; a brow goes whole though it reaches into the eye', () => {
  const all = flat(kind => kind === 'arc' ? [0, 0, 3.2] : [0, kind === 'upper' ? -0.8 : 0.3, 0]);
  for (const kind of ['upper', 'lower', 'arc'] as const) assert.ok(parts(all, kind).every(v => v > 0.99), kind);
  for (const kind of ['brow', 'mouth'] as const) assert.ok(parts(all, kind).every(v => v < 0.01), kind);
  assert.equal(smileEyePart(flat(kind => kind === 'upper' ? [0, -0.8, 0] : null)), null, 'only her eyes: nothing to take apart');
  assert.equal(smileEyePart(flat(kind => kind === 'mouth' ? [0, 0.3, 0] : null)), null, 'only her mouth: nothing to take apart');
});

test('a smile found by an eye\'s name is one for the whole face when it moves the mouth her vowels move, not when only her eyes, cheeks or brows go', () => {
  const face = flat(kind => kind === 'mouth' ? [0, 0.3, 0] : kind === 'upper' ? [0, -0.8, 0] : null), eyesOnly = flat(kind => kind === 'mouth' ? null : [0, 0.4, 0]);
  const mouth = (v: number, axis: 0 | 1 | 2) => axis === 1 && v >= face.count - 9 ? -0.7 : 0, jaw = (v: number, axis: 0 | 1 | 2) => mouth(v, axis) || (axis === 1 ? -0.1 : 0);
  assert.equal(smilesWithMouth(face, [() => 0, mouth]), true);
  assert.equal(smilesWithMouth(eyesOnly, [mouth]), false);
  assert.equal(smilesWithMouth(eyesOnly, [jaw]), false, 'a vowel that pulls a little at the whole face does not make it all her mouth');
  assert.equal(smilesWithMouth(face, []), false, 'no vowels, no mouth to tell it by: left as it is');
  assert.equal(smilesWithMouth(flat(kind => kind === 'mouth' ? [0, 0.05, 0] : [0, -0.8, 0]), [mouth]), false, 'a trace is not a smile');
});

const load = (bytes: Uint8Array) => parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false });
test('the two halves are the preset exactly, once per load; the preset is as the file has it; a model with an eye shape of its own is not touched', async () => {
  const model = await load(syntheticVrm({ face: 'full', smile: 'whole' })), preset = model.expression('smileEyes'), before = preset.map(b => Float32Array.from(b.mesh.geometry.morphAttributes.position[b.index].array)), count = preset[0].mesh.geometry.morphAttributes.position.length;
  const body = StandardBody.of(model), made = smileSplit(model)!;
  assert.ok(made && smileSplit(model) === made && body.morphs.at(-1)!.name === LIDS_BACK);
  const again = model.expression('smileEyes');
  assert.equal(again.length, preset.length);
  assert.ok(again.every((bind, k) => bind.mesh === preset[k].mesh && bind.index === preset[k].index && bind.weight === preset[k].weight), 'the preset is still what she smiles with');
  preset.forEach((bind, k) => {
    const targets = bind.mesh.geometry.morphAttributes.position, own = (list: typeof preset) => targets[list.find(b => b.mesh === bind.mesh)!.index].array;
    assert.deepEqual(Float32Array.from(targets[bind.index].array), before[k]);
    assert.equal(targets.length, count + 2); assert.equal(bind.mesh.morphTargetInfluences!.length, count + 2);
    before[k].forEach((value, i) => assert.ok(Math.abs(own(made.eyes)[i] + own(made.rest)[i] - value) < 1e-8));
  });
  body.dispose();
  for (const bytes of [syntheticVrm({ face: 'full', lips: true }), syntheticVrm({ face: 'full', smile: 'over' }), syntheticVrm({ face: 'full', smile: 'lids' }), syntheticVrm({ face: 'full', customFace: true }), new Uint8Array(await readFile('assets/bundled/one/one.vrm'))]) {
    const own = await load(bytes), counts = own.meshes.map(m => m.geometry.morphAttributes.position?.length), standard = StandardBody.of(own);
    assert.equal(smileSplit(own), null); assert.ok(!standard.morphs.some(m => m.name === LIDS_BACK || (m.binds && m.name !== EYES_SPREAD)));
    assert.deepEqual(own.meshes.map(m => m.geometry.morphAttributes.position?.length), counts);
    standard.dispose();
  }
});

// 2026-12-22 (review): a preset made of several shapes, one of them the model's own mouth smile. Her mouth smile was then drawn with the whole preset.
test('her mouth smile is the model\'s own shape, not the preset it is a part of; only the very same shape loses its eyes, at whatever strength', async () => {
  const mouthOf = async (happyBinds: Record<string, number>, smileName?: string) => {
    const model = await load(syntheticVrm({ face: 'full', smile: 'whole', lips: true, happyBinds, ...(smileName ? { smileName } : {}) })), own = model.expression('mouthSmile'), body = StandardBody.of(model), made = smileSplit(model)!;
    assert.ok(made, 'the preset is one smile for the whole face');
    const binds = standardMorphBinds(model, body.morphs.find(morph => morph.slot === 'mouthSmile')!), half = (list: typeof own) => list.map(bind => ({ ...bind, weight: bind.weight / 2 }));
    const { morphs: [drawn, its, eyes] } = laidFace([half(binds), half(own), half(made.eyes)]);
    body.dispose();
    const off = (of: (i: number) => number) => { let most = 0; for (let i = 0; i < drawn.array.length; i++) most = Math.max(most, Math.abs(of(i))); return most * 1000; };
    return { fromOwn: off(i => drawn.array[i] - its.array[i]), withoutEyes: (strength: number) => off(i => drawn.array[i] + strength * eyes.array[i] - its.array[i]), largest: off(i => its.array[i]) };
  };
  for (const [what, binds] of [['eyes, a closed smile and an open mouth', { Fcl_MTH_Fun: 1, Fcl_EYE_Joy: 1, Fcl_MTH_A: 1 }], ['a smile of its own beside the whole one', { Fcl_EYE_Joy: 1, Fcl_MTH_Fun: 0.4 }]] as const) {
    const mouth = await mouthOf(binds);
    assert.ok(mouth.largest > 0.5 && mouth.fromOwn < 1e-4, `${what}: drawn up to ${mouth.fromOwn.toFixed(2)} mm away from her mouth smile (${mouth.largest.toFixed(2)} mm)`);
  }
  for (const [what, binds, strength] of [['the one shape', { Fcl_EYE_Joy: 1 }, 1], ['bound at 0.8', { Fcl_EYE_Joy: 0.8 }, 1.25], ['beside one bound at nothing', { Fcl_EYE_Joy: 1, Fcl_MTH_A: 0 }, 1]] as const) {
    const mouth = await mouthOf(binds, 'mouth_smile');
    assert.ok(mouth.withoutEyes(strength) < 1e-3 && mouth.fromOwn > 1, `${what}: her mouth smile without the eyes is ${mouth.withoutEyes(strength).toFixed(3)} mm off`);
  }
});

test('an MMD model with smile eyes of their own (笑い brings them over まばたき\'s eyes): released too, its smiling lower lids are not', () => {
  for (const [name, smile, rest] of [['arcs', (kind: string) => kind === 'arc' ? [0, 0, 3.2] : null, 0], ['lower lids', (kind: string) => kind === 'lower' ? [0, 0.6, 0] : null, 1]] as const) {
    const face = flat(smile as Parameters<typeof flat>[0]), geometry = new BufferGeometry(), points = (offset: ((v: number, a: 0 | 1 | 2) => number) | null) => new BufferAttribute(Float32Array.from({ length: face.count * 3 }, (_, i) => { const v = Math.floor(i / 3), a = (i % 3) as 0 | 1 | 2; return face.rest(v, a) + (offset?.(v, a) ?? 0); }), 3);
    geometry.setAttribute('position', points(null)); geometry.morphAttributes.position = [points(face.blink), points(face.smile)]; // MMD's morphs are absolute places
    const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial()); mesh.bind(new Skeleton([]));
    mesh.morphTargetDictionary = { まばたき: 0, 笑い: 1 }; mesh.morphTargetInfluences = [0, 0];
    const layer = new IntentLayer(mesh);
    const settle = (settled: number) => { layer.set({ ...REST_TARGETS, expr: { smileEyes: 1 }, heldLids: { settled, shut: 1 - settled, sly: 0 } }); for (let i = 0; i < 240; i++) layer.advance(1 / 120); layer.restore(); layer.apply(() => {}); return mesh.morphTargetInfluences![1]; };
    assert.ok(Math.abs(settle(0) - 1) < 1e-3, `${name}: shown for the laugh`);
    assert.ok(Math.abs(settle(1) - rest) < 1e-3, `${name}: afterwards ${mesh.morphTargetInfluences![1].toFixed(2)}`);
  }
});

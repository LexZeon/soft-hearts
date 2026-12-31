// I-281 step 1 ("记得我们的"模型都能用"思路"): every model's blink stops where its own lids meet. The point is read off the
// face (shared/behaviors/part-mix/lid-closing.ts), the blink's targets are scaled in memory at load (src/unbound/model/lid-closing.ts,
// through loadFigureBody), and her closed eyes are written as 1, not as the 0.95 that was tuned on blinks sinking past shut.
// The synthetic face: two eyes, each a patch of skin with the eye's hole in it, as real faces are (rows y = 3, 2, 1 | 0, -1, -2; the hole
// between rows 1 and 0, ten columns across the eye, one still column of skin either side); the blink lowers the upper lid (rows 2 and 1)
// and may raise the lower one (rows 0 and -1). The hole's rim is one loop: row 1 is its upper margin, row 0 its lower.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { BufferAttribute, BufferGeometry, Mesh, Texture, type Object3D } from 'three';
import { LID_CLOSING, lidClosingPoint, marginAt, readLids, type LidClosingFace } from '../shared/behaviors/part-mix/lid-closing';
import { LID_RESHAPE, reshapeLids, type LidReshapeFace } from '../shared/behaviors/part-mix/lid-reshape';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { mmdLidBinds, shutBlinkAtClosingPoint, shutLidsAtClosingPoint } from '../src/unbound/model/lid-closing';
import { loadFigureBody } from '../src/unbound/model/figure-body';
import { faceSlots } from '../src/unbound/motion/showcase-motion';
import { emptyShowcaseFace } from '../src/unbound/window-mode/window-expression';
import { layerCloseFrame } from '../src/unbound/window-mode/window-beats';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;

interface Strip { from?: number; to?: number; top?: number; bottom?: number; topDrop?: number; bottomDrop?: number }
interface Eyes { down: number; up?: number; columns?: number; misread?: number; rightDown?: number; crease?: boolean | Strip; lowerFalls?: boolean }
/** Positions, blink offsets (y only) and triangles of the two-eye face; `misread`: a column whose lower lid sits far lower (a stray rim);
 *  `rightDown`: the second eye's own drop; `crease`: a strip inside each opening, a separate piece (by default narrow and riding the lid,
 *  a lash card: its top row lowered with the lid, its bottom row still; x 0.28 .. 0.70 of the eye, y 0.3125 .. 0.1625), the kind
 *  Seed-san's 0.215 came from; `lowerFalls`: the lower margin falls with the lid, so the hole's rim has no lower part. */
function eyeFace({ down, up = 0, columns = 10, misread = -1, rightDown = down, crease = false, lowerFalls = false }: Eyes) {
  const pos: number[] = [], dy: number[] = [], index: number[] = [];
  const strip = (top: number, bottom: number, n: number, skip?: (c: number) => boolean) => {
    for (let c = 0; c < n; c++) { if (skip?.(c)) continue; const a = top + c, b = top + c + 1, d = bottom + c, e = bottom + c + 1; index.push(a, d, b, b, d, e); }
  };
  for (const [eye, x0] of [-3, 1].entries()) {
    const n = columns + 2; // a still column either side of the eye
    const row = (y: number, d: number) => {
      const first = pos.length / 3;
      for (let c = 0; c <= n; c++) {
        const inside = c >= 1 && c <= columns + 1;
        pos.push(x0 + 2 * (c - 1) / columns, y + (y <= 0 && y > -2 && c - 1 === misread ? -0.5 : 0), 0); dy.push(inside ? d : 0);
      }
      return first;
    };
    const drop = eye === 0 ? down : rightDown, rows = [row(3, 0), row(2, -drop), row(1, -drop), row(0, lowerFalls ? -drop : up), row(-1, up), row(-2, 0)];
    for (let r = 0; r + 1 < rows.length; r++) strip(rows[r], rows[r + 1], n, r === 2 ? c => c >= 1 && c <= columns : undefined); // the hole
    if (crease) {
      const { from = 0.28, to = 0.70, top = 0.3125, bottom = 0.1625, topDrop = drop, bottomDrop = 0 } = crease === true ? {} : crease;
      const part = (y: number, d: number) => { const first = pos.length / 3; for (let c = 0; c <= 6; c++) { pos.push(x0 + 2 * (from + (to - from) * c / 6), y, 0); dy.push(d); } return first; };
      strip(part(top, -topDrop), part(bottom, -bottomDrop), 6);
    }
  }
  return { pos, dy, index };
}
const faceOf = (f: ReturnType<typeof eyeFace>, groups?: LidClosingFace['groups']): LidClosingFace => ({
  count: f.pos.length / 3, x: v => f.pos[v * 3], y: v => f.pos[v * 3 + 1], z: v => f.pos[v * 3 + 2], blinkDy: v => f.dy[v], index: f.index, groups,
});
const near = (a: number | null, b: number, eps = 1e-9) => a !== null && Math.abs(a - b) <= eps;

test('the point is where the lids meet: a gap of 1 closed at 1.25 a blink shuts at 0.8, with or without the lower lid rising', () => {
  const lowered = lidClosingPoint(faceOf(eyeFace({ down: 1.25 })));
  assert.equal(lowered.why, 'read'); assert.ok(near(lowered.point, 0.8), String(lowered.point)); assert.equal(lowered.eyes.length, 2, 'both eyes read');
  const both = lidClosingPoint(faceOf(eyeFace({ down: 1, up: 0.25 })));
  assert.ok(near(both.point, 0.8), `the lower lid's share counts (${both.point})`);
});

test('nothing changes where the reading is not worth acting on: shuts at 1, never shuts, too early, no blink, no hole', () => {
  assert.equal(lidClosingPoint(faceOf(eyeFace({ down: 1 }))).why, 'shuts-at-one', 'a blink that shuts at exactly 1 is left');
  assert.equal(lidClosingPoint(faceOf(eyeFace({ down: 0.9 }))).point, null, 'a blink that never shuts is left (it cannot be helped by scaling)');
  assert.equal(lidClosingPoint(faceOf(eyeFace({ down: 4 }))).why, 'too-early', 'shut at a quarter of the blink: a misread, not trusted');
  assert.equal(lidClosingPoint(faceOf(eyeFace({ down: 0 }))).why, 'no-blink');
  const tetra: LidClosingFace = { count: 4, x: v => [0, 1, 0, 0][v], y: v => [0, 0, 1, 0][v], z: v => [0, 0, 0, 1][v], blinkDy: () => -1, index: [0, 1, 2, 0, 3, 1, 1, 3, 2, 2, 3, 0] };
  assert.equal(lidClosingPoint(tetra).why, 'no-rim', 'a closed surface has no eye hole');
});

test('a stray rim vertex does not move the point, and the point is the last of the agreeing middle to shut (erring toward the model as it was)', () => {
  const stray = lidClosingPoint(faceOf(eyeFace({ down: 1.25, misread: 5 })));
  assert.ok(near(stray.point, 0.8), `one column's lower lid far below is outvoted (${stray.point})`);
  // An uneven lid: the middle shuts between 0.8 and 0.9; the point is 0.9, so no part of the middle is left open.
  const f = eyeFace({ down: 1.25 });
  for (let v = 0; v < f.dy.length; v++) if (f.dy[v] < 0 && Math.abs(f.pos[v * 3] - -2.2) < 1e-6) f.dy[v] = -1 / 0.9; // one middle column of the first eye
  const uneven = lidClosingPoint(faceOf(f));
  assert.ok(uneven.point !== null && uneven.point > 0.85 && uneven.point <= 0.9 + 1e-9, `the later column decides (${uneven.point})`);
});

test('a narrow strip inside the opening (a lash card, a crease) is not the lower lid: the opening decides (DeepSeek C-470, the 0.215 of Seed-san)', () => {
  const read = lidClosingPoint(faceOf(eyeFace({ down: 1.25, crease: true })));
  assert.ok(near(read.point, 0.8), `the opening's own lower lid, not the strip's 0.55 that would leave a third of the eye open (${read.point})`);
  // Where the eye's own rim has no lower part (its lower margin falls with the lid), the strip is all that is left: it must not be read as
  // the eye. Its gap of 0.3 closed at 0.5 would read a plausible 0.6 and leave two fifths of the lid open on another model.
  const alone = lidClosingPoint(faceOf(eyeFace({ down: 1.25, lowerFalls: true, crease: { top: 0.4625, topDrop: 0.5 } })));
  assert.equal(alone.point, null, `the strip read as the eye (${alone.point})`);
});

test('a strip whose lowered row is its lower one (a lid top cut loose) is not an eye opening, even reaching across the eye', () => {
  // Step 2 reshapes what the openings say the lids are; a loop whose "lower" part sits above its upper one is no hole.
  const { openings } = readLids(faceOf(eyeFace({ down: 1.25, crease: { from: 0, to: 1, topDrop: 0, bottomDrop: 1.25 } })));
  assert.equal(openings.length, 2, `the two holes only (${openings.length})`);
  for (const o of openings) assert.ok(o.point !== null && Math.abs(o.point - 0.8) < 1e-9, String(o.point));
});

test('eyes that shut apart are both helped by the later point: neither sinks past more than before, and none is left open', () => {
  // DeepSeek C-470 proposed leaving such a face as it is; the later point is kept: at a full blink the early eye sinks 20% past instead of 25%.
  const read = lidClosingPoint(faceOf(eyeFace({ down: 1.25, rightDown: 1 / 0.9 })));
  assert.ok(near(read.point, 0.9), `${read.point} ${read.eyes}`);
});

test('material groups are read apart and the latest to shut decides (every layer of the lid shut)', () => {
  const skin = eyeFace({ down: 1.25 }), liner = eyeFace({ down: 1 / 0.85 });
  const offset = skin.pos.length / 3, merged = { pos: [...skin.pos, ...liner.pos], dy: [...skin.dy, ...liner.dy], index: [...skin.index, ...liner.index.map(i => i + offset)] };
  const read = lidClosingPoint(faceOf(merged, [{ start: 0, count: skin.index.length }, { start: skin.index.length, count: liner.index.length }]));
  assert.ok(near(read.point, 0.85, 1e-9), `the liner shuts later (${read.point})`);
  assert.equal(LID_CLOSING.leaveAbove, 0.98);
});

/** The synthetic face as an MMD-like mesh: one relative blink morph named まばたき. */
function blinkMesh(down: number) {
  const f = eyeFace({ down }), geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(f.pos), 3));
  geometry.setIndex(f.index);
  geometry.morphAttributes.position = [new BufferAttribute(new Float32Array(f.dy.flatMap(d => [0, d, 0])), 3)];
  geometry.morphTargetsRelative = true;
  const mesh = new Mesh(geometry); mesh.updateMorphTargets(); mesh.morphTargetDictionary = { まばたき: 0 }; mesh.morphTargetInfluences = [0];
  return { mesh, f };
}

/** Step 2's overlap: the shut upper margin lands this far past the lower one (a share of the eye's width, 2 in the synthetic face). */
const UNDER = LID_RESHAPE.under * 2;

test('loading an MMD body whose blink sinks far past shut reshapes it, once: the margin lands just past the lower lid (I-281 step 2)', async () => {
  const { mesh, f } = blinkMesh(1.25), lowered = f.dy.findIndex(d => d < 0), margin = f.dy.findIndex((d, v) => d < 0 && f.pos[v * 3 + 1] === 1);
  const body = await loadFigureBody('test://her.pmx', async () => ({ mesh: mesh as never, textures: Promise.resolve() }));
  assert.ok(near(body.lids.blink.point, 0.8), `read at load (${body.lids.blink.point})`); assert.equal(body.lids.blink.reshaped, true);
  const target = mesh.geometry.morphAttributes.position[0];
  assert.ok(Math.abs(target.getY(margin) - -(1 + UNDER)) < 1e-6, `the upper margin travels the gap and the overlap (${target.getY(margin)})`);
  assert.ok(Math.abs(target.getY(lowered) - -(1 + UNDER)) < 1e-6, `the lid above it keeps the same share (${target.getY(lowered)})`);
  const again = shutLidsAtClosingPoint(slot => mmdLidBinds(mesh, slot));
  assert.equal(again.blink.why, 'shuts-at-one', 'read again it shuts at about 1: nothing is changed twice');
  assert.ok(Math.abs(target.getY(lowered) - -(1 + UNDER)) < 1e-6);
});

test('a blink only a little past shut (read 0.9 or over), or one asked not to be reshaped (step 1\'s own sheet), is scaled as step 1 does', () => {
  const off = blinkMesh(1.25), lowered = off.f.dy.findIndex(d => d < 0);
  const read = shutLidsAtClosingPoint(slot => mmdLidBinds(off.mesh, slot), { reshape: false });
  assert.equal(read.blink.reshaped, false);
  assert.ok(Math.abs(off.mesh.geometry.morphAttributes.position[0].getY(lowered) - -1) < 1e-6, 'scaled to travel exactly the gap');
  const little = blinkMesh(1 / 0.92), done = shutLidsAtClosingPoint(slot => mmdLidBinds(little.mesh, slot));
  assert.ok(near(done.blink.point, 0.92, 1e-6) && done.blink.reshaped === false, `${done.blink.point} ${done.blink.reshaped}`);
  assert.ok(Math.abs(little.mesh.geometry.morphAttributes.position[0].getY(lowered) - -1) < 1e-6, 'its author\'s shape, scaled');
});

// 闭眼修整 off is the model as its file has it (the owner, 12-06: "改成完全原样").
test('with 闭眼修整 off her lids are only read: nothing is reshaped or scaled, the winks neither', () => {
  const off = blinkMesh(1.25), lowered = off.f.dy.findIndex(d => d < 0), target = off.mesh.geometry.morphAttributes.position[0];
  const before = Array.from({ length: target.count }, (_, v) => [target.getX(v), target.getY(v), target.getZ(v)]);
  const read = shutLidsAtClosingPoint(slot => mmdLidBinds(off.mesh, slot), { asAuthored: true });
  assert.ok(near(read.blink.point, 0.8), `still read, for the row (${read.blink.point})`); assert.equal(read.blink.reshaped, false);
  assert.deepEqual(Array.from({ length: target.count }, (_, v) => [target.getX(v), target.getY(v), target.getZ(v)]), before, 'every offset as the file has it');
  assert.ok(Math.abs(target.getY(lowered) - -1.25) < 1e-6, 'a full blink sinks past shut, as its author drew it');
  const again = shutLidsAtClosingPoint(slot => mmdLidBinds(off.mesh, slot));
  assert.equal(again.blink.reshaped, true, 'the same file with the switch on is reshaped: the off load left nothing behind that blocks it');
});

test('the 体检 switch reaches the load: 闭眼修整 off for this model (read while the file loads) leaves her lids as the file has them; a read that fails is on', async () => {
  const off = blinkMesh(1.25), lowered = off.f.dy.findIndex(d => d < 0);
  const choice = new Promise<{ modelKey: string; on: boolean }>(resolve => setTimeout(() => resolve({ modelKey: 'k', on: false }), 5));
  const body = await loadFigureBody('test://her.pmx', async () => ({ mesh: off.mesh as never, textures: Promise.resolve() }), choice);
  assert.deepEqual(body.lidShape, { modelKey: 'k', on: false }); assert.equal(body.lids.blink.reshaped, false);
  assert.ok(Math.abs(off.mesh.geometry.morphAttributes.position[0].getY(lowered) - -1.25) < 1e-6, 'neither reshaped nor scaled');
  const failed = blinkMesh(1.25), slow = async () => { await new Promise(resolve => setTimeout(resolve, 5)); return { mesh: failed.mesh as never, textures: Promise.resolve() }; };
  const shaped = await loadFigureBody('test://her.pmx', slow, Promise.reject(new Error('host gone')));
  assert.deepEqual(shaped.lidShape, { modelKey: null, on: true }); assert.equal(shaped.lids.blink.reshaped, true);
});

test('a wink bound to the blink\'s own morph is not scaled a second time', () => {
  const { mesh, f } = blinkMesh(1.25), lowered = f.dy.findIndex(d => d < 0);
  mesh.morphTargetDictionary = { まばたき: 0, ウィンク: 0 };
  const read = shutLidsAtClosingPoint(slot => mmdLidBinds(mesh, slot), { reshape: false });
  assert.ok(near(read.blink.point, 0.8)); assert.equal(read.blinkLeft.point, null, 'the wink is the blink: left as scaled');
  assert.ok(Math.abs(mesh.geometry.morphAttributes.position[0].getY(lowered) - -1) < 1e-6, 'scaled by 0.8 once, not 0.64');
  const shaped = blinkMesh(1.25); shaped.mesh.morphTargetDictionary = { まばたき: 0, ウィンク: 0 };
  const again = shutLidsAtClosingPoint(slot => mmdLidBinds(shaped.mesh, slot));
  assert.equal(again.blink.reshaped, true); assert.equal(again.blinkLeft.reshaped, false, 'reshaped by the blink, not again by the wink');
  assert.ok(Math.abs(shaped.mesh.geometry.morphAttributes.position[0].getY(lowered) - -(1 + UNDER)) < 1e-6);
});

test('a VRM expression that binds one target twice (weights 1 and 0.2) is read and scaled by the sum, as it is shown (DeepSeek C-470)', () => {
  const { mesh, f } = blinkMesh(1.25), lowered = f.dy.findIndex(d => d < 0);
  const read = shutBlinkAtClosingPoint([{ mesh, index: 0, weight: 1 }, { mesh, index: 0, weight: 0.2 }], undefined, { reshape: false });
  assert.ok(near(read.point, 1 / 1.5, 1e-9), `shuts at 1 / (1.25 x 1.2) (${read.point})`);
  const shown = 1.2 * mesh.geometry.morphAttributes.position[0].getY(lowered);
  assert.ok(Math.abs(shown - -1) < 1e-6, `the full expression now travels exactly the gap (${shown})`);
  const twice = blinkMesh(1.25), shaped = shutBlinkAtClosingPoint([{ mesh: twice.mesh, index: 0, weight: 1 }, { mesh: twice.mesh, index: 0, weight: 0.2 }]);
  const after = 1.2 * twice.mesh.geometry.morphAttributes.position[0].getY(lowered);
  assert.ok(shaped.reshaped && Math.abs(after - -(1 + UNDER)) < 1e-6, `reshaped, written back by the sum too (${after})`);
});

test('two primitives sharing one blink target (a glTF export that shares accessors, one material each) scale it once', () => {
  const f = eyeFace({ down: 1.25 }), position = new BufferAttribute(new Float32Array(f.pos), 3);
  const target = new BufferAttribute(new Float32Array(f.dy.flatMap(d => [0, d, 0])), 3), lowered = f.dy.findIndex(d => d < 0);
  const half = f.index.length / 2, meshes = [f.index.slice(0, half), f.index.slice(half)].map(triangles => {
    const geometry = new BufferGeometry(); geometry.setAttribute('position', position); geometry.setIndex(triangles);
    geometry.morphAttributes.position = [target]; geometry.morphTargetsRelative = true;
    return new Mesh(geometry);
  });
  const read = shutBlinkAtClosingPoint(meshes.map(mesh => ({ mesh, index: 0, weight: 1 })), undefined, { reshape: false });
  assert.ok(near(read.point, 0.8), `both primitives read as one face (${read.point})`); assert.equal(read.eyes.length, 1, 'each primitive holds one eye');
  assert.ok(Math.abs(target.getY(lowered) - -1) < 1e-6, `scaled by 0.8 once, not once per primitive (${target.getY(lowered)})`);
  for (let v = 0; v < target.count; v++) target.setY(v, f.dy[v]);
  target.needsUpdate = true;
  const shaped = shutBlinkAtClosingPoint(meshes.map(mesh => ({ mesh, index: 0, weight: 1 })));
  assert.ok(shaped.reshaped && Math.abs(target.getY(lowered) - -(1 + UNDER)) < 1e-6, `reshaped once for both primitives (${target.getY(lowered)})`);
});

// I-281 step 3: the bundled One is her author's file again (byte for byte); her blink sinks far past shut and is redrawn at load like any
// imported model's, not by a copy reshaped by hand (I-280's, retired).
test('the bundled models: Gene and Mumi already shut at about 1 and are left; One as her author drew her sinks past shut and is redrawn at load', async () => {
  const gene = await loadPublicGeneForTargets();
  try { const r = shutLidsAtClosingPoint(slot => mmdLidBinds(gene.mesh as never, slot)); assert.equal(r.blink.point, null, `Gene ${r.blink.why} ${r.blink.eyes}`); }
  finally { gene.close(); }
  const mumi = await loadPmxForTargets('assets/bundled/mumi/model.pmx');
  try { const r = shutLidsAtClosingPoint(slot => mmdLidBinds(mumi.mesh as never, slot)); assert.equal(r.blink.point, null, `Mumi ${r.blink.why} ${r.blink.eyes}`); }
  finally { mumi.close(); }
  const one = await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false });
  // Her face's own normals, as loaded: on most of her face meshes glTF's loader gave the lid morphs the base normal attribute itself.
  const faces = [...new Set((['blink', 'blinkLeft', 'blinkRight'] as const).flatMap(slot => one.expression(slot).map(b => b.mesh.geometry)))];
  const baseNormals = faces.map(g => Float32Array.from(g.getAttribute('normal').array as Float32Array));
  assert.ok(faces.some(g => g.morphAttributes.normal?.some(n => n === g.getAttribute('normal'))), 'the loader shared her base normals with her lid morphs');
  const r = shutLidsAtClosingPoint(slot => one.expression(slot));
  // Where her lid lands (C-474): she slides 1.3 to 2.5 mm sideways as it closes, so the straight-down read 0.756 is late; 0.720 is where the
  // middle of her lid meets the lower margin.
  assert.ok(r.blink.point !== null && r.blink.point > 0.71 && r.blink.point < 0.73, `One ${r.blink.point} ${r.blink.why}`);
  assert.equal(r.blink.reshaped, true, `redrawn, not scaled (${r.blink.why})`);
  assert.ok(r.blinkLeft.reshaped && r.blinkRight.reshaped, `her winks are redrawn too, not left scaled (${r.blinkLeft.why} ${r.blinkRight.why})`);
  faces.forEach((g, i) => assert.deepEqual(Float32Array.from(g.getAttribute('normal').array as Float32Array), baseNormals[i], `her face's own normals untouched (${i})`));
  const again = shutLidsAtClosingPoint(slot => one.expression(slot));
  assert.ok(again.blink.point === null && again.blinkLeft.point === null && again.blinkRight.point === null, 'read again she shuts at about 1, both winks too');
});

// I-281 step 3: three's glTF loader gives a morph written without normals the mesh's base normal attribute (the same object for each).
test('a lid morph\'s normals that are the mesh\'s own, or shared by two morphs, are not rewritten and do not stop the next lid morph\'s redraw', () => {
  // 'base': both morphs written without normals; 'shared': one attribute two morphs use; 'base-once': only the wink has no normals of its own
  // (the blink brings its own), so the base normal attribute is the wink's alone and only its being the mesh's own keeps it unwritten.
  for (const filler of ['base', 'shared', 'base-once'] as const) {
    const f = eyeFace({ down: 1.25 }), geometry = new BufferGeometry(), right = (v: number) => f.pos[v * 3] > 0;
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(f.pos), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(f.pos.map((_, i) => (i % 3 === 2 ? 1 : 0))), 3));
    geometry.setIndex(f.index);
    geometry.morphAttributes.position = [new BufferAttribute(new Float32Array(f.dy.flatMap(d => [0, d, 0])), 3), // the blink: both eyes
      new BufferAttribute(new Float32Array(f.dy.flatMap((d, v) => [0, right(v) ? d : 0, 0])), 3)]; // a wink: one eye
    const fill = filler === 'shared' ? new BufferAttribute(new Float32Array(f.pos.length), 3) : geometry.getAttribute('normal');
    geometry.morphAttributes.normal = filler === 'base-once' ? [new BufferAttribute(new Float32Array(f.pos.length), 3), fill] : [fill, fill];
    geometry.morphTargetsRelative = true;
    const mesh = new Mesh(geometry), before = Float32Array.from(fill.array as Float32Array);
    const bindsOf = (slot: string) => (slot === 'blink' ? [{ mesh, index: 0, weight: 1 }] : slot === 'blinkLeft' ? [{ mesh, index: 1, weight: 1 }] : []);
    const r = shutLidsAtClosingPoint(bindsOf);
    assert.ok(r.blink.reshaped && r.blinkLeft.reshaped, `${filler}: the blink and the wink are both redrawn (${r.blink.why} ${r.blinkLeft.why})`);
    assert.deepEqual(Float32Array.from(fill.array as Float32Array), before, `${filler}: the normals no one morph owns are as loaded`);
  }
});

test('a VRoid face whose blink sinks past shut (the bundled One, as her author drew her): a full blink now just closes the middle of her lid', async () => {
  const one = await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false });
  let skin: Mesh | null = null;
  one.object.traverse((o: Object3D) => { const m = o as Mesh; if (!skin && m.isMesh && [m.material].flat().some(mat => /Face_00_SKIN/.test(mat?.name ?? ''))) skin = m; });
  const g = (skin as unknown as Mesh).geometry, pos = g.getAttribute('position'), close = g.morphAttributes.position[(skin as unknown as Mesh).morphTargetDictionary!.Fcl_EYE_Close];
  // Her skin's eye openings, read from the mesh itself (no vertex numbers; DeepSeek C-474): at a full blink, the widest gap, over both
  // eyes, between a middle upper-margin vertex where it lands and the lower margin under it where that lands (positive: open; her lid
  // slides a little sideways as it closes).
  const rel = g.morphTargetsRelative === true, offset = (axis: 'getX' | 'getY') => (v: number) => close[axis](v) - (rel ? 0 : pos[axis](v));
  const gapMm = () => {
    const dx = offset('getX'), dy = offset('getY');
    const face: LidClosingFace = { count: pos.count, index: g.index!.array, x: v => pos.getX(v), y: v => pos.getY(v), z: v => pos.getZ(v), blinkDy: dy };
    const shut = { x: (v: number) => pos.getX(v) + dx(v), y: (v: number) => pos.getY(v) + dy(v), blinkDy: () => 0 };
    let worst = -Infinity;
    for (const o of readLids(face).openings) {
      const x0 = pos.getX(o.upper[0]), span = pos.getX(o.upper[o.upper.length - 1]) - x0;
      const lower = [...o.lower].sort((a, b) => shut.x(a) - shut.x(b));
      for (const u of o.upper) {
        const at = (pos.getX(u) - x0) / span;
        if (at < LID_CLOSING.middleFrom || at > LID_CLOSING.middleTo) continue;
        const l = marginAt(lower, shut, shut.x(u));
        if (l) worst = Math.max(worst, shut.y(u) - l.y);
      }
    }
    return 1000 * worst;
  };
  // As the file has it, a full blink sinks the lid far past.
  const binds = one.expression('blink');
  assert.ok(gapMm() < -3, `as authored: a full blink sinks her lid far past (${gapMm().toFixed(2)} mm)`);
  const authored = binds.map(b => Float32Array.from(b.mesh.geometry.morphAttributes.position![b.index].array as Float32Array));
  const read = shutBlinkAtClosingPoint(binds, undefined, { reshape: false });
  assert.ok(read.point !== null && read.point > 0.71 && read.point < 0.73, `read ${read.point} (her author's One shuts at about 0.720 where her lid lands)`);
  // Scaled (step 1, which her load no longer uses: under 0.9 she is redrawn): shut, and far shallower than as authored. Not exactly at the
  // margin: the point is read along the lids' up-down travel only (as hand-measured, 0.745), and her lid also slides 1.3 to 2.5 mm sideways,
  // so where it lands the lower lid is met earlier: the read follows it there (0.720, C-474), and a full scaled blink meets the lower margin.
  assert.ok(gapMm() <= 0.05 && gapMm() > -2, `scaled: a full blink closes the middle of her lid, at the margin (${gapMm().toFixed(2)} mm; about 7 as authored)`);
  // Step 2: the same blink reshaped from her face's own margins (no vertex numbers): it lands just past the lower lid.
  binds.forEach((b, i) => { const t = b.mesh.geometry.morphAttributes.position![b.index]; (t.array as Float32Array).set(authored[i]); t.needsUpdate = true; });
  const shaped = shutBlinkAtClosingPoint(binds);
  assert.equal(shaped.reshaped, true, String(shaped.why));
  assert.ok(gapMm() < 0 && gapMm() > -1, `reshaped: every middle pair meets, overlapping under a millimetre (${gapMm().toFixed(2)} mm)`);
  assert.equal(shutBlinkAtClosingPoint(one.expression('blink')).point, null, 'read again she shuts at about 1');
});

/** The synthetic face with a liner over each upper lid: a separate material group, a strip from the open margin (y 1) to 0.15 above it,
 *  0.05 in front of the skin, lowered with the lid. */
function linedFace(down = 1.25) {
  const skin = eyeFace({ down }), pos = [...skin.pos], dy = [...skin.dy], index = [...skin.index], start = index.length;
  for (const x0 of [-3, 1]) {
    const row = (y: number) => { const first = pos.length / 3; for (let c = 0; c <= 6; c++) { pos.push(x0 + 2 * c / 6, y, 0.05); dy.push(-down); } return first; };
    const top = row(1.15), bottom = row(1);
    for (let c = 0; c < 6; c++) index.push(top + c, bottom + c, top + c + 1, top + c + 1, bottom + c, bottom + c + 1);
  }
  const face: LidReshapeFace = { ...faceOf({ pos, dy, index }, [{ start: 0, count: start }, { start, count: index.length - start }]), blinkDx: () => 0, blinkDz: () => 0 };
  return { face, liner: (v: number) => v >= skin.pos.length / 3, pos };
}

test('the liner is laid along the seam in front of the shut lid: its foot on the edge, its height squeezed to a third (I-281 step 2)', () => {
  const { face, liner, pos } = linedFace(), shaped = reshapeLids(face);
  assert.equal(shaped.why, 'reshaped'); assert.ok(near(shaped.closing.point, 0.8));
  const r = shaped.reshape!, edge = -UNDER, lift = LID_RESHAPE.lift * 2;
  for (let v = 0; v < face.count; v++) {
    if (!liner(v)) continue;
    const y = pos[v * 3 + 1] + r.dy[v], z = pos[v * 3 + 2] + r.dz[v], want = pos[v * 3 + 1] > 1.1 ? edge + 0.05 : edge;
    assert.ok(Math.abs(y - want) < 1e-6, `liner at ${y}, wanted ${want}`);
    assert.ok(Math.abs(z - lift) < 1e-6, `in front of the shut skin by the lift (${z})`);
  }
  assert.ok(shaped.after?.why === 'shuts-at-one', `the reshaped face reads shut at about 1 (${shaped.after?.why} ${shaped.after?.eyes})`);
});

test('a lower margin a smooth seam cannot follow is not reshaped: the blink is scaled instead', () => {
  const f = eyeFace({ down: 1.25, misread: 5 });
  const face: LidReshapeFace = { ...faceOf(f), blinkDx: () => 0, blinkDz: () => 0 };
  const shaped = reshapeLids(face);
  assert.ok(near(shaped.closing.point, 0.8)); assert.equal(shaped.why, 'seam'); assert.equal(shaped.reshape, null);
});

test('a reshape that does not itself read shut at about 1 is dropped (the self-check): the blink is scaled instead', () => {
  const face: LidReshapeFace = { ...faceOf(eyeFace({ down: 1.25 })), blinkDx: () => 0, blinkDz: () => 0 };
  const shaped = reshapeLids(face, { ...LID_RESHAPE, under: 0.2 });
  assert.equal(shaped.why, 'self-check'); assert.equal(shaped.reshape, null);
  assert.ok(shaped.after?.point !== null && shaped.after!.point! < LID_RESHAPE.selfCheckFrom, `read again ${shaped.after?.point}`);
});

test('her closed eyes are a full blink: the showcase face and the window\'s kiss and hug write 1, not 0.95', () => {
  assert.equal(faceSlots({ ...emptyShowcaseFace(), closed: 1 }).blink, 1);
  const channels = new Proxy({ closed: 1 } as Record<string, number>, { get: (t, k) => (typeof k === 'string' && k in t ? t[k] : 0) });
  const base = { slots: {}, named: {}, blush: 0, head: { pitch: 0, yaw: 0, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 },
    gaze: { yaw: 0, pitch: 0, away: 0, awayYaw: 0, awayPitch: 0 }, hands: null, blink: 0, softLids: 0 };
  assert.equal(layerCloseFrame(base, { channels, pucker: 0 } as never, 1, false).blink, 1);
});

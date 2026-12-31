/**
 * The eyes tool on the three bundled models (Gene and Mumi as PMX, One as a VRM) through the real part finder and the real layer, the eye bones
 * turned by hand:
 *  - what is found (printed): the highlight's and the iris's points per eye, how much of the highlight the eye bone already carries;
 *  - one rule for all three: the same tool, no model's name anywhere;
 *  - what it shows at its most (a wild gaze, her face full of sorrow and surprise, every knob at its top) is under the small limit, in the shader's
 *    own formula (eyes-tool.ts eyeMove) over every point it can move; it moves nothing else;
 *  - closed lids: exactly nothing; hidden or cut: nothing, no impulse; off: nothing, and the layer is idle again;
 *  - a model whose eyes are not found: its other tools are as they were, the eyes say why, the model keeps its materials and its vertex data.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Euler, Quaternion, Texture, Vector3, type Material } from 'three';
import { ALWAYS_LIMIT, defaultDeformKnobs } from '../shared/stage/deform-tuning';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { findParts, partSourceFromLoaded, partSourceFromMmd } from '../src/stage/deform/parts';
import type { ModelParts, PartSource } from '../src/stage/deform/parts';
import { boneOf } from '../src/stage/deform/space';
import { SoftLayer } from '../src/stage/deform/soft-layer';
import { EYES_KIND, eyeMove, type EyesTool } from '../src/stage/deform/eyes/eyes-tool';
import { LidReader } from '../src/stage/deform/eyes/eyes-lids';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
interface Rig { source: PartSource; parts: ModelParts; update(): void; close(): void }
const loaders: Record<string, () => Promise<Rig>> = {
  Gene: async () => { const fixture = await loadPublicGeneForTargets(), source = partSourceFromMmd(fixture.mesh); return { source, parts: findParts(source), update: () => fixture.mesh.updateMatrixWorld(true), close: () => fixture.close() }; },
  Mumi: async () => { const fixture = await loadPmxForTargets('assets/bundled/mumi/model.pmx'), source = partSourceFromMmd(fixture.mesh); return { source, parts: findParts(source), update: () => fixture.mesh.updateMatrixWorld(true), close: () => fixture.close() }; },
  One: async () => { const loaded = await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false }), source = partSourceFromLoaded(loaded); return { source, parts: findParts(source), update: () => loaded.object.updateMatrixWorld(true), close: () => undefined }; },
};

const MOST = { ...defaultDeformKnobs(), enabled: true, eyes: { enabled: true, amount: 1, lag: 2, shiver: 2, pupil: 2 } };
const USUAL = { ...defaultDeformKnobs(), enabled: true, eyes: { enabled: true, amount: 0.5, lag: 1, shiver: 1, pupil: 1 } };
const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
const toolOf = (layer: SoftLayer) => layer.tools.find(tool => tool.name === 'eyes') as EyesTool;
const norm = (v: Vector3) => v.length();

/** Turns both eyeballs (yaw about her up axis, pitch about her left axis), as her eye bones are turned by her gaze. */
const RESTS = new WeakMap<object, Quaternion>();
function look(rig: Rig, yaw: number, pitch: number): void {
  for (const slot of ['eyeLeft', 'eyeRight'] as const) {
    const bone = boneOf(rig.source, rig.source.bone(slot))!.bone;
    if (!RESTS.has(bone)) RESTS.set(bone, bone.quaternion.clone());                                                  // the bone's own rest turn (a VRM's adjuster bone has one)
    bone.quaternion.copy(RESTS.get(bone)!).multiply(new Quaternion().setFromEuler(new Euler(pitch, yaw, 0)));
  }
  rig.update();
}
const FACE = { sad: 0, surprise: 0, joy: 0, laugh: 0, stress: 0, pat: 0 };
const closed = (rig: Rig, amount: number) => {
  for (const mesh of rig.source.meshes) mesh.morphNames.forEach((name, i) => { if (/^(fcl_eye_close(?:_[lr])?|eyeblink(?:left|right)?|まばたき)$/i.test(name.normalize('NFKC'))) mesh.mesh.morphTargetInfluences![i] = amount; });
};

for (const [name, load] of Object.entries(loaders)) {
  test(`${name}: the eyes are found by the shared rules; the tool is made, off, and says what it found`, async t => {
    const rig = await load();
    try {
      assert.equal(EYES_KIND.missing({ source: rig.source, parts: rig.parts }), null);
      const hooks = rig.source.meshes.map(mesh => list(mesh.mesh.material).map(m => Object.hasOwn(m, 'onBeforeCompile')));
      const layer = new SoftLayer({ source: rig.source, parts: rig.parts }), tool = toolOf(layer);
      assert.ok(tool, 'the tool is made');
      assert.equal(tool.tier, 'always', 'it moves by itself, so it is under the small limit with the box');
      assert.equal(layer.state().status.find(entry => entry.tool === 'eyes')!.usable, true);
      const s = tool.field.sides;
      t.diagnostic(`${name}: highlight points ${s[0].highlightPoints}+${s[1].highlightPoints}, iris points ${s[0].irisPoints}+${s[1].irisPoints}, the eye bone carries ${s[0].carried.toFixed(2)} of the highlight, highlight ${s[0].highlightRadius.toFixed(3)} and iris ${s[0].irisRadius.toFixed(3)} head widths from the turning point`);
      assert.ok(s[0].highlightPoints >= 3 && s[0].highlightPoints === s[1].highlightPoints && s[0].irisPoints > 10 && s[1].irisPoints > 10);
      assert.ok(s[0].carried === 0 || s[0].carried > 0.9, 'a highlight is on the eyeball or on the head');
      assert.ok(new LidReader(rig.source).count >= 1, 'her lids can be read');
      // Off (the default): nothing is made on the model.
      layer.update({ dt: 1 / 60, view: null, pinch: null });
      assert.equal(layer.state().showing, false);
      assert.equal(layer.state().materials, 0);
      assert.ok(rig.source.meshes.every((mesh, i) => !mesh.mesh.geometry.getAttribute('shDeformEyes') && list(mesh.mesh.material).every((m, k) => Object.hasOwn(m, 'onBeforeCompile') === hooks[i][k])));
      // The tool's weights are only on the eye (no vertex has a number for it unless it is a highlight or an iris of one of the two eyes).
      let touched = 0;
      tool.attribute.values.forEach(values => { if (values) for (let v = 0; v < values.length / 4; v++) if (values.slice(v * 4, v * 4 + 4).some(w => w > 0)) touched++; });
      assert.equal(touched, s[0].highlightPoints + s[1].highlightPoints + s[0].irisPoints + s[1].irisPoints);
      // An iris point is carried by its own eye bone (half its skin weight or more), and a vertex is only ever one of the four.
      rig.source.meshes.forEach((mesh, m) => {
        const values = tool.attribute.values[m];
        if (!values) return;
        for (let v = 0; v < values.length / 4; v++) {
          assert.ok(values.slice(v * 4, v * 4 + 4).filter(w => w > 0).length <= 1, 'one vertex, one part');
          for (const side of [0, 1] as const) if (values[v * 4 + 2 + side] > 0) {
            let on = 0;
            for (let k = 0; k < 4; k++) if (mesh.bone[v * 4 + k] === s[side].bone) on += mesh.weight[v * 4 + k];
            assert.ok(on >= 0.5, `an iris point has ${on} of its weight on its eye bone`);
          }
        }
      });
    } finally { rig.close(); }
  });

  test(`${name}: at its most (a wild gaze, sorrow, surprise, every knob at the top) it is under the small limit and moves nothing but the eye; held at the middle it is exactly nothing`, async t => {
    const rig = await load();
    try {
      const layer = new SoftLayer({ source: rig.source, parts: rig.parts }), tool = toolOf(layer);
      layer.configure(MOST);
      const width = () => (layer.uniforms.shDeformCap.value as Vector3).z / ALWAYS_LIMIT;
      const eyes = rig.parts.eyes.part!;
      const weights: { m: number; v: number; w: [number, number]; side: 0 | 1 }[] = [];
      tool.attribute.values.forEach((values, m) => { if (!values) return; for (let v = 0; v < values.length / 4; v++) for (const side of [0, 1] as const) { const w: [number, number] = [values[v * 4 + side], values[v * 4 + 2 + side]]; if (w[0] > 0 || w[1] > 0) weights.push({ m, v, w, side }); } });
      assert.ok(weights.length > 20 && eyes.length === 2);
      const u = (key: string, side: 0 | 1) => tool.uniforms[`shDeformEyes${key}${side ? 'R' : 'L'}`].value as Vector3;
      const p = new Vector3(), q = new Vector3();
      const head = (layer as unknown as { head: { now(): { toWorld: import('three').Matrix4 } } }).head.now();
      // Where the vertex is drawn before the layer moves it: an iris, and a highlight the eye bone carries, go with the eyeball; a highlight on the head goes with the head.
      const eyeNow = (tool as unknown as { carried: { now(): { toWorld: import('three').Matrix4 } | null }[] }).carried.map(part => part.now()!);
      const world = ({ m, v, w, side }: { m: number; v: number; w: [number, number]; side: 0 | 1 }) => {
        const r = rig.source.meshes[m].rest, matrix = w[1] > 0 || tool.field.sides[side].carried > 0.9 ? eyeNow[side].toWorld : head.toWorld;
        return p.set(r[v * 3], r[v * 3 + 1], r[v * 3 + 2]).applyMatrix4(matrix);
      };
      const move = (entry: typeof weights[number], only: 'both' | 'highlight' | 'iris' = 'both'): number => {
        const s = entry.side, w: [number, number] = [only === 'iris' ? 0 : entry.w[0], only === 'highlight' ? 0 : entry.w[1]], shrink = (tool.uniforms.shDeformEyesShrink.value as import('three').Vector2).toArray()[s];
        void q;
        return norm(new Vector3().fromArray(eyeMove(w, world(entry).toArray(), { pivot: u('Pivot', s).toArray(), swing: u('Swing', s).toArray(), shiver: u('Shiver', s).toArray(), turn: u('Turn', s).toArray(), iris: u('Iris', s).toArray(), fwd: u('Fwd', s).toArray(), shrink })));
      };
      let most = 0, lag = 0, shrunk = 0, highlight = 0, iris = 0, shiver = 0;
      for (let i = 0; i < 360; i++) {
        const s = i / 60;
        look(rig, 0.3 * Math.sin(9 * s), 0.25 * Math.sin(7 * s + 1));
        layer.update({ dt: 1 / 60, view: null, pinch: null, box: { ...FACE, sad: 1, surprise: Math.abs(Math.sin(2 * s)), lift: 0 } });
        if (i > 30) for (const entry of weights) { most = Math.max(most, move(entry) / width()); highlight = Math.max(highlight, move(entry, 'highlight') / width()); iris = Math.max(iris, move(entry, 'iris') / width()); }
        lag = Math.max(lag, norm(u('Swing', 0))); shiver = Math.max(shiver, norm(u('Shiver', 0))); shrunk = Math.max(shrunk, (tool.uniforms.shDeformEyesShrink.value as import('three').Vector2).x);
      }
      t.diagnostic(`${name}: at its most (before the layer's own limit) the highlight moves ${(highlight * 100).toFixed(2)}% and the iris ${(iris * 100).toFixed(2)}% of her head's width, the two together ${(most * 100).toFixed(2)}% (the limit is ${ALWAYS_LIMIT * 100}%); the iris draws in by ${(shrunk * 100).toFixed(0)}%`);
      assert.ok(highlight <= ALWAYS_LIMIT && iris <= ALWAYS_LIMIT && most <= 1.3 * ALWAYS_LIMIT && most > 0.004, `${highlight} ${iris} ${most}`);
      assert.ok(shrunk > 0.1 && lag > 0 && shiver > 0, `${shrunk} ${lag} ${shiver}`);
      // Held at the middle with nothing on her face: exactly nothing (the springs have settled).
      look(rig, 0, 0);
      for (let i = 0; i < 600; i++) layer.update({ dt: 1 / 60, view: null, pinch: null, box: { ...FACE, lift: 0 } });
      let rest = 0;
      for (const entry of weights) rest = Math.max(rest, move(entry));
      assert.ok(rest / width() < 5e-4, `${rest}`); // the gaze is read back from the eye bone's matrix: at the middle it is a rounding error (a VRM's scaled root: 1e-4 of her head)
    } finally { rig.close(); }
  });

  test(`${name}: closed lids show nothing; a cut or a hide gives no impulse; off is exactly nothing and the model is as it was`, async () => {
    const rig = await load();
    try {
      const hooks = rig.source.meshes.map(mesh => list(mesh.mesh.material).map(m => Object.hasOwn(m, 'onBeforeCompile')));
      const layer = new SoftLayer({ source: rig.source, parts: rig.parts }), tool = toolOf(layer);
      layer.configure(USUAL);
      const all = () => ['Swing', 'Shiver', 'Turn'].flatMap(key => ['L', 'R'].map(side => norm(tool.uniforms[`shDeformEyes${key}${side}`].value as Vector3))).reduce((a, b) => Math.max(a, b), (tool.uniforms.shDeformEyesShrink.value as import('three').Vector2).length());
      const run = (frames: number, yaw = 0.1) => { for (let i = 0; i < frames; i++) { look(rig, yaw * Math.sin(i / 8), 0); layer.update({ dt: 1 / 60, view: null, pinch: null, box: { ...FACE, sad: 1, surprise: 1, lift: 0 } }); } };
      run(60);
      assert.ok(all() > 0, 'it shows with the lid open');
      closed(rig, 1);
      run(90);
      assert.equal(all(), 0, 'closed: exactly nothing');
      closed(rig, 0);
      run(60);
      assert.ok(all() > 0, 'and back with the lid');
      // Hidden: nothing, at once; the next frame has no memory of the lag.
      layer.hide();
      assert.equal(all(), 0);
      look(rig, 0.14, 0);
      layer.update({ dt: 1 / 60, view: null, pinch: null });
      // A highlight that rides on the eyeball has nothing to lag behind yet; one on the head is drawn where the iris is, and that is not an impulse either.
      const first = norm(tool.uniforms.shDeformEyesSwingL.value as Vector3);
      if (tool.field.sides[0].carried > 0.9) assert.ok(first < 1e-9, `shown again: it starts from where the eyes are (${first})`);
      else assert.ok(first > 0, 'on the head: it goes with the iris from the first frame');
      // Off: the knob eases out, everything is exactly 0, the layer is idle, the model has its own materials and vertex data.
      layer.configure({ ...USUAL, eyes: { ...USUAL.eyes, enabled: false } });
      run(240);
      assert.equal(all(), 0);
      // The tool itself says it shows nothing (so the layer, with another tool on, gives its materials no patch for it).
      const headNow = (layer as unknown as { head: { now(): never } }).head.now();
      assert.equal(tool.update({ dt: 1 / 60, gain: 1, head: headNow, view: null, pinch: null, breath: null, headSpin: null, pull: null, puff: null, box: null }), false);
      layer.configure({ ...USUAL, enabled: false });
      layer.update({ dt: 1 / 60, view: null, pinch: null });
      for (let i = 0; i < 40; i++) layer.update({ dt: 1 / 60, view: null, pinch: null });
      assert.equal(layer.idle, true);
      assert.ok(rig.source.meshes.every((mesh, i) => !mesh.mesh.geometry.getAttribute('shDeformEyes') && list(mesh.mesh.material).every((m, k) => Object.hasOwn(m, 'onBeforeCompile') === hooks[i][k])));
    } finally { rig.close(); }
  });

  test(`${name}: the eyes off while the box is on: the eyes put nothing on the model and 「试一下」 does not play; the box's own materials are the same without the eyes tool at all`, async () => {
    const rig = await load();
    try {
      const boxOnly = { ...defaultDeformKnobs(), enabled: true, box: { ...defaultDeformKnobs().box, enabled: true } };
      const patched = (parts: ModelParts) => {
        const layer = new SoftLayer({ source: rig.source, parts });
        layer.configure(boxOnly);
        for (let i = 0; i < 60; i++) layer.update({ dt: 1 / 60, view: null, pinch: null, box: { ...FACE, sad: 1, surprise: 1, lift: 0 } });
        const state = layer.state(), tried = layer.tryOut('eyes', 1);
        layer.hide();
        return { materials: state.materials, tried, eyes: layer.tools.some(tool => tool.name === 'eyes') };
      };
      const without = patched({ ...rig.parts, eyes: { part: null, sure: 0, why: 'none' } }), withEyes = patched(rig.parts);
      assert.equal(withEyes.eyes, true); assert.equal(without.eyes, false);
      assert.ok(without.materials > 0, 'the box is on');
      assert.equal(withEyes.materials, without.materials, 'the eyes tool is off: it asks for no material of its own');
      assert.equal(withEyes.tried, false, 'and it does not play for 「试一下」');
    } finally { rig.close(); }
  });

  test(`${name}: with the eyes not found the other tools are as they were and the eyes say why`, async () => {
    const rig = await load();
    try {
      const withEyes = new SoftLayer({ source: rig.source, parts: rig.parts });
      const without = new SoftLayer({ source: rig.source, parts: { ...rig.parts, eyes: { part: null, sure: 0, why: 'none' } } });
      assert.deepEqual(without.tools.map(tool => tool.name), withEyes.tools.map(tool => tool.name).filter(tool => tool !== 'eyes'));
      assert.deepEqual(without.state().status.find(entry => entry.tool === 'eyes'), { tool: 'eyes', usable: false, reason: 'no-eyes', ms: 0 });
      // Without an eye bone on one side: the same.
      const oneEye = { ...rig.source, bone: (slot: Parameters<PartSource['bone']>[0]) => slot === 'eyeRight' ? -1 : rig.source.bone(slot) } as PartSource;
      assert.equal(EYES_KIND.missing({ source: oneEye, parts: rig.parts }), 'no-eyes');
      assert.equal(EYES_KIND.missing({ source: rig.source, parts: { ...rig.parts, head: { part: null, sure: 0, why: 'none' } } }), 'no-head');
      // The other tools run on it as ever, and the model's data holds nothing of the eyes.
      without.configure({ ...defaultDeformKnobs(), enabled: true, box: { ...defaultDeformKnobs().box, enabled: true }, eyes: { ...USUAL.eyes } });
      for (let i = 0; i < 30; i++) without.update({ dt: 1 / 60, view: null, pinch: null });
      assert.ok(rig.source.meshes.every(mesh => !mesh.mesh.geometry.getAttribute('shDeformEyes')));
      assert.equal(without.state().tools.eyes, undefined);
    } finally { rig.close(); }
  });
}

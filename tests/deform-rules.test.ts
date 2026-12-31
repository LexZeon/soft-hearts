/**
 * The soft layer next to what she already has (docs/claude/2026-11-30-i256-i238-soft-layer-plan.md 「和已有身体物理的关系」), and what a tool
 * owes it: face copies swapped in while it shows carry the same move; one touch is one layer's; what physics moves is left alone; tools that
 * move by themselves have a limit of their own; she can do it by herself without a hand; the skin never folds; the app's settings store.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ShaderLib, Vector3, type Material } from 'three';
import { ALWAYS_LIMIT, FEELS, defaultDeformKnobs } from '../shared/stage/deform-tuning';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { defaultJellyTuning } from '../shared/stage/jelly-tuning';
import { DEFORM_SETTINGS_FILE, DeformSettingsStore } from '../electron/stage/deform-settings-store';
import { deformKey, injectDeform } from '../src/stage/deform/deform-shader';
import { grabFalloff, scaledMask, surfaceDistances } from '../src/stage/deform/grab/field';
import { foldRoom, gradients, movingTriangles } from '../src/stage/deform/grab/no-fold';
import { PinchTool } from '../src/stage/deform/grab/pinch-tool';
import { freeOfPhysics, physicsOwned } from '../src/stage/deform/owned';
import { SoftLayer, TOOLS, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import type { DeformFrame, DeformTool, DeformToolKind } from '../src/stage/deform/tool';
import { SoftJelly } from '../src/stage/jelly/soft-jelly';
import { StageJelly } from '../src/stage/jelly/stage-jelly';
import { BENCH, FrameBench } from '../src/stage/physics-lab/soft-bench';
import { HEAD_WIDTH, deformModel } from './helpers/deform-model';
import { syntheticBody } from './helpers/jelly-body';

const KNOBS = { ...defaultDeformKnobs(), enabled: true, grab: { ...defaultDeformKnobs().grab, ...FEELS.soft } };
const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
function held(format: 'mmd' | 'vrm' = 'mmd') {
  const model = deformModel(format), layer = new SoftLayer(model.context);
  layer.configure(KNOBS);
  const { x, y } = model.onCanvas(model.cheek(1)), spot = { x, y, u: 0, v: 0, width: 100 };
  const frame = (over: Partial<SoftLayerFrame> = {}) => { model.root.updateMatrixWorld(true); layer.update({ dt: 1 / 60, view: model.view, pinch: { pinching: true, x: 0.6, y: 0, spot }, ...over }); };
  for (let i = 0; i < 40; i++) frame();
  return { model, layer, frame, tool: layer.tools[0] as PinchTool };
}

for (const format of ['mmd', 'vrm'] as const) {
  test(`${format}: a blush or tears copy swapped in while she is held carries the same move on its first frame, and is put back like the rest`, () => {
    const h = held(format), mesh = h.model.meshes.at(-1)!;
    const originals = list(mesh.material), copy = originals[0].clone(), prior = originals[0].onBeforeCompile;
    copy.onBeforeCompile = (shader, renderer) => { prior.call(copy, shader, renderer); shader.fragmentShader = `// blush\n${shader.fragmentShader}`; };
    copy.customProgramCacheKey = () => 'blush';
    const own = { hook: copy.onBeforeCompile, key: copy.customProgramCacheKey };
    mesh.material = [copy, ...originals.slice(1)];
    h.frame();
    const shader = { vertexShader: ShaderLib.phong.vertexShader, fragmentShader: '', uniforms: {} } as unknown as Parameters<Material['onBeforeCompile']>[0];
    copy.onBeforeCompile(shader, null as never);
    assert.ok(shader.vertexShader.includes('shDeformBase') && shader.fragmentShader.includes('// blush'), 'the copy has both');
    assert.equal(shader.uniforms.shDeformGrabMove, h.tool.uniforms.shDeformGrabMove, 'the same numbers as the skin beside it');
    assert.equal(copy.customProgramCacheKey(), `blush${deformKey(h.layer.tools)}`);
    for (let i = 0; i < 200; i++) h.frame({ pinch: { pinching: false, x: 0, y: 0 } });
    assert.equal(h.layer.state().showing, false);
    assert.equal(copy.onBeforeCompile, own.hook); assert.equal(copy.customProgramCacheKey, own.key);
    assert.ok(originals.every(m => !Object.hasOwn(m, 'onBeforeCompile')));
  });
}

test('one touch is one layer\'s: while her cheeks are held the jelly kicks, holds and drives nothing there; let go, it has them back', () => {
  const { mesh } = syntheticBody(), jelly = new SoftJelly(mesh, false), tuning = defaultJellyTuning().soft;
  tuning.enabled = true; jelly.configure(tuning); jelly.configureTouch(true, 1);
  const cheek = jelly.regions.findIndex(r => r.kind === 'cheeks'), belly = jelly.regions.findIndex(r => r.kind === 'belly'), center = mesh.skeleton.bones[0];
  const shake = (frames: number) => { let most = [0, 0]; for (let i = 0; i < frames; i++) { center.position.x = Math.sin(i) * 0.5; mesh.updateMatrixWorld(true); jelly.update(1 / 60); const s = jelly.shownOffsets(); most = [Math.max(most[0], s[cheek].length()), Math.max(most[1], s[belly].length())]; } return most; };
  assert.ok(shake(60)[0] > 1e-3, 'her cheeks wobble when nobody holds them');
  jelly.yieldTo(new Set(['cheeks']));
  shake(40);
  const during = shake(30);
  assert.ok(during[0] < 1e-9 && during[1] > 1e-3, `held: the cheeks are still (${during[0]}), the belly is not (${during[1]})`);
  assert.equal(jelly.pressRegion(cheek, new Vector3(0, 0, -1)), -1); jelly.hold(cheek, new Vector3(1, 0, 0)); assert.equal(jelly.touchState().held, null);
  assert.equal(jelly.pressRegion(belly, new Vector3(0, 0, -1)), belly, 'elsewhere a touch is still the jelly\'s');
  jelly.yieldTo(null);
  assert.ok(shake(60)[0] > 1e-3);
  const stage = new StageJelly(); stage.configureTouch(true, 1); stage.frame(mesh, 1 / 60);
  stage.yieldCheeks(true);
  assert.equal(stage.touchPressKind('cheeks', 1, new Vector3(0, 0, -1)), -1); assert.ok(stage.touchPressKind('belly' as never, 0, new Vector3(0, 0, -1)) >= 0);
  stage.yieldCheeks(false); assert.ok(stage.touchPressKind('cheeks', 1, new Vector3(0, 0, -1)) >= 0);
  const h = held(); assert.equal(h.layer.hasCheeks, true);
  for (let i = 0; i < 200; i++) h.frame({ pinch: { pinching: false, x: 0, y: 0 } });
  assert.equal(h.layer.hasCheeks, false);
});

test('what physics moves is left alone, its physics switched on or not', () => {
  const model = deformModel(), part = model.context.source.meshes[0], physics = model.context.source.bones as unknown as { physics: boolean }[];
  const side = model.context.parts.cheeks.part![0], v = side.weights[0]!.findIndex(w => w > 0.9);
  physics[0].physics = true; // the body bone stands in for a strand
  for (const [share, left] of [[0, 1], [0.25, 0.5], [0.5, 0], [1, 0]] as const) {
    part.bone[v * 4 + 1] = 0; part.weight[v * 4] = 1 - share; part.weight[v * 4 + 1] = share;
    const owned = physicsOwned(model.context.source);
    assert.ok(Math.abs((owned[0]?.[v] ?? 0) - share) < 1e-6); assert.ok(Math.abs(freeOfPhysics(share) - left) < 1e-6);
    const tool = PinchTool.make(model.context)!;
    assert.ok(Math.abs(tool.reach[0]![v] - side.weights[0]![v] * left) < 1e-6, `share ${share}`);
  }
  let handed: unknown = null;
  new SoftLayer(model.context, [{ name: 'grab', missing: () => null, make: context => { handed = context.owned; return null; } }]);
  assert.ok(Array.isArray(handed), 'every tool is handed the mark');
});

/** A tool that moves by itself, for the tiers and the frame's readings. */
function drift(): { kind: DeformToolKind; seen: DeformFrame[] } {
  const seen: DeformFrame[] = [];
  return { seen, kind: { name: 'grab', missing: () => null, make: ({ source }) => ({ name: 'grab', tier: 'always', declare: 'uniform vec3 shDriftMove;', body: '    shDeformMove += shDriftMove * shDrift;', uniforms: { shDriftMove: { value: new Vector3(9, 0, 0) } },
    attribute: { name: 'shDrift', size: 1, values: source.meshes.map(m => new Float32Array(m.rest.length / 3).fill(1)), version: 0 }, reach: source.meshes.map(m => new Float32Array(m.rest.length / 3).fill(1)),
    configure() {}, update: f => { seen.push(f); return true; }, cut() {}, tryOut: () => false, state: () => ({}) } as DeformTool) } };
}

test('two limits: the tools that move by themselves are held to their own, before the hand\'s, inside the one total; the readings for later tools are there', () => {
  const { kind, seen } = drift(), model = deformModel(), layer = new SoftLayer(model.context, [kind, ...TOOLS]);
  layer.configure(KNOBS);
  const spin = new Vector3(1, 2, 3), pull = { grip: {}, x: 1, y: 2 };
  layer.update({ dt: 1 / 60, view: null, pinch: null, breath: 0.4, headSpin: spin, pull });
  layer.update({ dt: 1 / 60, view: null, pinch: null });
  assert.deepEqual([seen[0].breath, seen[0].headSpin, seen[0].pull], [0.4, spin, pull]);
  assert.deepEqual([seen[1].breath, seen[1].headSpin, seen[1].pull], [null, null, null]);
  const cap = layer.uniforms.shDeformCap.value as Vector3;
  assert.ok(Math.abs(cap.z - ALWAYS_LIMIT * HEAD_WIDTH) < 1e-6 && cap.z < 0.11 * cap.x);
  const text = injectDeform(ShaderLib.phong.vertexShader, layer.tools)!;
  const places = ['shDriftMove * shDrift', 'shDeformCap.z * tanh(', 'shDeformGrabMove[0] * shDeformGrab', 'length(shDeformSum)', 'transformed = shDeformBase'].map(s => text.indexOf(s));
  assert.ok(places.every(p => p > 0)); assert.deepEqual(places, [...places].sort((a, b) => a - b));
  assert.equal(injectDeform(ShaderLib.phong.vertexShader, [layer.tools[1]])!.includes('shDeformCap.z * tanh('), false, 'a held tool has its own limit, not this one');
  assert.equal(layer.tools[1].tier, 'held');
});

test('try it out: she does it by herself, no hand and no view; your hand takes over; off it does nothing; a cut ends it', () => {
  const model = deformModel(), layer = new SoftLayer(model.context), tool = layer.tools[0] as PinchTool, size = () => Math.max(...tool.shown().map(v => Math.hypot(...v)));
  const step = (frames: number, over: Partial<SoftLayerFrame> = {}) => { let most = 0; for (let i = 0; i < frames; i++) { model.root.updateMatrixWorld(true); layer.update({ dt: 1 / 60, view: null, pinch: null, ...over }); most = Math.max(most, size()); } return most; };
  assert.equal(layer.tryOut('grab'), false, 'off');
  layer.configure(KNOBS); step(30);
  assert.equal(layer.tryOut('grab', -1), true); assert.equal(layer.tryOut('grab', 1), false, 'one at a time');
  assert.ok(step(60) > 0.08 * HEAD_WIDTH, 'pulled out');
  assert.ok(tool.uniforms.shDeformGrabMove.value.every(v => v.x <= 1e-9), 'her right cheek, to her right');
  step(200); assert.equal(size(), 0); assert.equal(layer.state().showing, false);
  layer.tryOut('grab', 1); step(30);
  const { x, y } = model.onCanvas(model.cheek(1));
  step(30, { view: model.view, pinch: { pinching: true, x: 0, y: -0.6, spot: { x, y, u: 0, v: 0, width: 100 } } });
  assert.equal(tool.state().held, 1); assert.ok(tool.uniforms.shDeformGrabMove.value.some(v => v.y > 0.02), 'the hand\'s way now');
  layer.hide(); step(60); layer.tryOut('grab', 1); step(20); layer.hide();
  assert.equal(step(60), 0, 'a cut ends it');
});

test('a tap on her cheek: a small give that rings back by itself, far less than a pull; off: nothing', () => {
  const model = deformModel(), layer = new SoftLayer(model.context), tool = layer.tools[0] as PinchTool;
  const run = (frames: number) => { let most = 0; for (let i = 0; i < frames; i++) { model.root.updateMatrixWorld(true); layer.update({ dt: 1 / 60, view: null, pinch: null } as SoftLayerFrame); most = Math.max(most, ...tool.shown().map(v => Math.hypot(...v))); } return most; };
  assert.equal(layer.poke(1), false, 'off');
  layer.configure(KNOBS); run(30);
  assert.equal(layer.poke(1), true); const poked = run(120); assert.ok(poked > 0.01 * HEAD_WIDTH, `it gives (${(poked / HEAD_WIDTH).toFixed(3)})`); run(120); assert.equal(run(1), 0, 'and is still again');
  layer.tryOut('grab', 1); const pulled = run(60); assert.ok(pulled > 2 * poked, `${(pulled / HEAD_WIDTH).toFixed(3)} against ${(poked / HEAD_WIDTH).toFixed(3)}`);
});

test('never folded: as drawn until a triangle runs out of room, then eased, never turned over; the same answer whatever the triangles\' order', () => {
  // A strip along x whose weight falls from 1 to 0: pushed toward +x it is squeezed, pulled toward -x it is stretched.
  const rest = [0, 0, 0, 0, 1, 0, 0.5, 0, 0, 0.5, 1, 0], weight = [1, 1, 0, 0], index = { count: 6, getX: (i: number) => [0, 2, 1, 1, 2, 3][i] };
  const triangles = movingTriangles(index, 4, weight), grads: number[] = [];
  gradients(rest, triangles, v => weight[v], 3, 2, grads);
  const g = Float32Array.from(grads);
  assert.equal(foldRoom([-2, 0, 0], g), 1, 'stretched: as it is');
  assert.equal(foldRoom([0.2, 0, 0], g), 1, 'squeezed a little: as it is');
  let last = 0;
  for (let x = 0.01; x < 3; x += 0.01) { const drawn = x * foldRoom([x, 0, 0], g); assert.ok(drawn >= last - 1e-12 && drawn < 0.5 * 0.83, `${x}: ${drawn}`); last = drawn; }
  assert.equal(foldRoom([5, 5, 5], new Float32Array(0)), 1);
  const needle: number[] = []; gradients([0, 0, 0, 1, 0, 0, 0.5, 1e-9, 0], Uint32Array.from([0, 1, 2]), v => v, 3, 2, needle);
  assert.equal(needle.length, 0, 'a needle of a triangle has no say');
  assert.deepEqual([...movingTriangles(null, 6, [0, 0, 0, 0, 0, 1])], [3, 4, 5]);
});

test('how it fades: 1 at the spot, ever less, and at the edge the value, the slope and the second derivative are 0; the mask scaled by the spot', () => {
  const R = 0.5, h = 1e-4, at = (d: number) => grabFalloff(d, R);
  assert.equal(at(0), 1); assert.equal(at(R), 0); assert.equal(at(2 * R), 0); assert.equal(grabFalloff(0.1, 0), 0);
  for (let d = 0; d < R; d += R / 400) assert.ok(at(d + R / 400) <= at(d), `rises at ${d}`);
  for (const d of [0, R]) {
    const slope = (at(d + h) - at(Math.abs(d - h))) / (2 * h), bend = (at(d + h) - 2 * at(d) + at(Math.abs(d - h))) / (h * h);
    if (d) { assert.ok(Math.abs(slope) < 1e-3, `slope ${slope}`); assert.ok(Math.abs(bend) < 0.2, `bend ${bend}`); }
  }
  assert.equal(scaledMask(0.4, 0.4), 1); assert.equal(scaledMask(0.9, 0.4), 1, 'never more than the spot'); assert.equal(scaledMask(0, 0.4), 0);
  assert.ok(scaledMask(0.05, 0.05) < 0.3 && scaledMask(0.9, 0.05) === scaledMask(0.05, 0.05), 'a spot that hardly gives is not made to give all, and nothing around it more than it');
  assert.ok(Math.abs((scaledMask(0.4, 0.4) - scaledMask(0.4 - 1e-4, 0.4)) / 1e-4) < 1e-2, 'level where it meets 1');
});

test('distances go along the face: across a gap they go around', () => {
  // A strip folded back on itself: the end lies just above the start.
  const n = 21, pos: number[] = [], index: number[] = [];
  for (let i = 0; i < n; i++) { const s = i / (n - 1), x = s <= 0.5 ? 2 * s : 2 - 2 * s, z = s <= 0.5 ? 0 : 0.05; for (const y of [0, 0.2]) pos.push(x, y, z); if (i) { const a = 2 * i; index.push(a - 2, a - 1, a, a, a - 1, a + 1); } }
  const adj = new Map<number, Set<number>>(); for (let t = 0; t < index.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const i = index[t + a], j = index[t + b]; (adj.get(i) ?? adj.set(i, new Set()).get(i)!).add(j); (adj.get(j) ?? adj.set(j, new Set()).get(j)!).add(i); }
  const start = [0]; const list: number[] = []; for (let g = 0; g < 2 * n; g++) { list.push(...adj.get(g)!); start.push(list.length); }
  const prep = { groups: 2 * n, adjStart: start, adjList: list, groupPos: (g: number, out: [number, number, number]) => { out[0] = pos[3 * g]; out[1] = pos[3 * g + 1]; out[2] = pos[3 * g + 2]; return out; } };
  const far = surfaceDistances(prep as never, [0, 0, 0], 1, 0.01);
  assert.equal(far.get(0), 0); assert.ok(Math.abs(far.get(10)! - 0.5) < 0.02);
  assert.ok((far.get(2 * n - 2) ?? Infinity) > 1.9, 'the end just above the start is a long way round');
});

test('the settings store: off until saved, a part keeps the rest, every number bounded, junk and other versions are off, nothing made by reading', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'deform-settings-'));
  try {
    const store = new DeformSettingsStore(dir);
    assert.deepEqual(await store.load(), defaultDeformSettings()); assert.deepEqual(await readdir(dir), []);
    await store.persist({ enabled: true, tools: { grab: { amount: 9 } }, path: 'C:x' });
    await store.persist({ softness: 0.2 });
    const stored = JSON.parse(await readFile(path.join(dir, DEFORM_SETTINGS_FILE), 'utf8'));
    assert.deepEqual(stored, { version: 1, enabled: true, softness: 0.2, tools: { ...defaultDeformSettings().tools, grab: { enabled: true, feel: 'real', amount: 0.3, rebound: 0.5 } } });
    const again = new DeformSettingsStore(dir); assert.deepEqual(await again.load(), stored);
    for (const junk of ['not json', '[]', '{"version":2,"enabled":true}', `{"version":1,"enabled":true,"x":"${'y'.repeat(70_000)}"}`]) {
      await writeFile(path.join(dir, DEFORM_SETTINGS_FILE), junk);
      assert.equal((await new DeformSettingsStore(dir).load()).enabled, false, junk.slice(0, 20));
    }
    const failing = new DeformSettingsStore(dir, async () => { throw new Error('disk'); });
    await assert.rejects(failing.persist({ enabled: true })); assert.equal(failing.current.enabled, false, 'a failed write changes nothing');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the lab\'s comparison: off and on in turns, the start of a turn not counted, medians and p95 of each', () => {
  const bench = new FrameBench(); let frames = 0;
  while (!bench.done && frames < 10_000) { const first = frames % BENCH.block < BENCH.skip; bench.add(first ? 500 : bench.on ? 3 : 2); frames++; }
  assert.equal(frames, BENCH.block * BENCH.turns * 2); assert.equal(bench.left, 0);
  assert.deepEqual(bench.result(), { frames: 2 * BENCH.turns * (BENCH.block - BENCH.skip), offMedian: 2, offP95: 2, onMedian: 3, onP95: 3 });
});



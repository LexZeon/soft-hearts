/**
 * The soft layer's press (贴, src/stage/deform/press/) by itself, and its half in the director (src/unbound/director/close-press.ts):
 *  - the shape: a smooth clamp of what is past the glass to [0, depth] whose slope stays in [0, 1] (nothing folds), never toward the viewer,
 *    the spread along the glass only; the front is the exact largest; how much closer she may come keeps a point pressed in part behind it;
 *  - the tool in the layer on the real Gene: off (the press, or the layer) installs nothing, every number exactly zero, the cache keys as
 *    before; on, never past what is allowed, eased in and back to exactly zero; the same at 30, 60 and 144 frames a second; a hard cut, hidden,
 *    another model: zero at once and no kick after; the press switched off while another tool is on leaves that tool's numbers alone;
 *  - 「试一下」: only when it is on, a lean in and back for her figure, no event;
 *  - the director's half: off, every distance exactly as before; never nearer than the clip guard; what shows never more than how much closer
 *    she is by the reach; switched off midway, her stop eases back out; a hug never asks.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, type Bone, type Material, type SkinnedMesh } from 'three';
import { DEFORM_BOUNDS, PRESS_AMOUNT, PRESS_SPREAD, defaultDeformKnobs, type DeformKnobs } from '../shared/stage/deform-tuning';
import { defaultDeformSettings, deformOff, normalizeDeformSettings, resolveDeform } from '../shared/stage/deform-settings';
import { SOFT_TOOL_TEXT, softAmountPercents, softSettingPatch, softSettingValue, softToolPatch } from '../shared/stage/deform-page';
import { findSoftParts } from '../src/stage/deform/find';
import { STILL_FACE } from '../src/stage/deform/box/box-drive';
import { LEAST_CLOSER, PRESS_KIND, PRESS_TRIAL, type PressTool } from '../src/stage/deform/press/press-tool';
import { PRESS_SLACK, allowedDepth, flatOf, frontOf, pressMove, ramp } from '../src/stage/deform/press/press-shape';
import { SoftLayer, TOOLS, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import { ClosePress, PRESS_FOLLOW, PRESS_MOST_M, pressAsked, pressShare, pressedDistance, pressesIn } from '../src/unbound/director/close-press';
import { loadPublicGeneForTargets } from './public-gene-fixture';

// ---- the shape ------------------------------------------------------------------------------------------------------------------------

test('the shape: a smooth clamp to [0, depth], slope in [0, 1], never toward the viewer, the spread along the glass; the front exact; the allowed depth', () => {
  const depth = 1, w = 0.3;
  let last = flatOf(-2, depth, w), lastSlope = 0;
  for (let pen = -2; pen <= 3; pen += 0.001) {
    const f = flatOf(pen, depth, w), slope = (f - last) / 0.001;
    assert.ok(f >= 0 && f <= depth + 1e-12, `${pen}: ${f}`);
    const clamp = Math.min(Math.max(pen, 0), depth);
    assert.ok(Math.abs(f - clamp) <= 0.16 * w + 1e-9, `${pen}: within 0.16 w of the clamp (${f})`);
    if (pen <= -w || pen >= w && pen <= depth - w || pen >= depth + w) assert.ok(Math.abs(f - clamp) < 1e-12, `${pen}: exactly the clamp away from the corners (${f})`);
    if (pen > -2 + 0.0015) { assert.ok(slope >= -1e-6 && slope <= 1 + 1e-6, `slope ${slope} at ${pen}`); assert.ok(Math.abs(slope - lastSlope) < 0.02, `no kink at ${pen}`); }
    last = f; lastSlope = slope;
  }
  assert.equal(flatOf(-w, depth, w), 0); assert.equal(flatOf(5, depth, w), depth); assert.equal(flatOf(0.5, 0, w), 0); assert.equal(flatOf(Number.NaN, 1, w), 0);
  assert.equal(ramp(-1, 0, 1), 0); assert.ok(Math.abs(ramp(1, 0, 1) - 0.5) < 1e-12 && Math.abs(ramp(2, 0, 1) - 1.5) < 1e-12);
  const toward = [0.6, 0, 0.8], out = pressMove([1, 2, 3], 0.7, toward, 2, 0.5, 0.1, 0.3, 0.2, [0, 2, 2]);
  const along = out[0] * toward[0] + out[1] * toward[1] + out[2] * toward[2], flat = 0.7 * flatOf(1 * 0.6 + 3 * 0.8 - 2, 0.5, 0.1);
  assert.ok(Math.abs(along + flat) < 1e-12, 'back along the view by exactly its share of the flat');
  assert.ok(along <= 0);
  const side = out.map((v, i) => v + toward[i] * flat), sideLength = Math.hypot(...side);
  assert.ok(sideLength > 0 && sideLength <= 0.3 * flat + 1e-12, 'the spread, along the glass, at most spread × flat');
  assert.deepEqual(pressMove([0, 2, 2], 1, [0, 0, 1], 1, 0.5, 0.1, 0.3, 0.2, [0, 2, 2]).map(v => Math.abs(v) < 1e-12 ? 0 : v), [0, 0, -0.5], 'at the centre: no spread');
  const at = [0, 0, 0], points = [0, 0, 1, 0, 0, 3, 0, 0, 2.999];
  assert.equal(frontOf(points, [0, 0, 1], 0.01, at), 3, 'the exact largest');
  assert.ok(at[2] > 2.99 && at[2] <= 3);
  assert.equal(frontOf([], [0, 0, 1], 0.01), -Infinity);
  // A point pressed in part, `behind` the front: it allows behind + slack / (1 − w); wholly pressed: anything; not at all: behind + slack.
  assert.equal(allowedDepth([3, 2.5], [1, 1], 3, 0.1), Infinity);
  assert.ok(Math.abs(allowedDepth([3, 2.5], [1, 0.5], 3, 0.1) - 0.7) < 1e-12);
  assert.ok(Math.abs(allowedDepth([3, 2.5, 2.9], [1, 0.5, 0], 3, 0.1) - 0.2) < 1e-12);
  // And it holds: such a point ends no more than the slack nearer than the front was before she came closer.
  for (const [behind, weight] of [[0.05, 0], [0.2, 0.5], [0.1, 0.9]] as const) {
    const d = allowedDepth([behind ? 3 - behind : 3, 3], [weight, 1], 3, 0.02), glass = 3 - d, end = (3 - behind) - weight * flatOf(3 - behind - glass, d, 1e-9);
    assert.ok(end <= glass + 0.02 + 1e-9, `${behind}, ${weight}: ends ${end - glass} past where the front was`);
  }
});

// ---- the tool in the layer, on the real Gene ------------------------------------------------------------------------------------------

const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
const knobs = (change: (k: DeformKnobs) => void = () => {}): DeformKnobs => { const k = defaultDeformKnobs(); k.enabled = true; k.grab.enabled = false; k.press = { ...k.press, enabled: true }; change(k); return k; };
async function gene(k: DeformKnobs | null = knobs()) {
  const fx = await loadPublicGeneForTargets(), mesh = fx.mesh as SkinnedMesh, context = findSoftParts(mesh)!, layer = new SoftLayer(context);
  layer.configure(k);
  const head = mesh.skeleton.bones.find(b => b.name === '頭') as Bone;
  const frame = (over: Partial<SoftLayerFrame> = {}, dt = 1 / 60) => { mesh.updateMatrixWorld(true); layer.update({ dt, view: null, pinch: null, ...over }); };
  const tool = layer.tools.find(t => t.name === 'press') as PressTool;
  const hooked = () => list(mesh.material).some(m => Object.hasOwn(m, 'onBeforeCompile'));
  const keys = () => list(mesh.material).map(m => m.customProgramCacheKey());
  return { mesh, layer, frame, tool, head, hooked, keys, close: () => { layer.dispose(); fx.close(); } };
}
const asked = (depth: number) => ({ press: { depth, camera: null } });
const size = (tool: PressTool) => tool.uniforms.shDeformPressSize.value;

test('the spread (press v2, A): half the pressed depth along the glass by default, inside the bounds', () => {
  assert.equal(PRESS_SPREAD, 0.5, 'was 0.3 in the first version; deform-press-real: no triangle turns over at it on Gene, Mumi and One (One starts to at about 1.0)');
  assert.equal(resolveDeform(normalizeDeformSettings({ enabled: true, tools: { press: { enabled: true } } })).press.spread, PRESS_SPREAD);
  assert.ok(PRESS_SPREAD <= DEFORM_BOUNDS.press.spread[1]);
});

test('the press: on the list right after the box, off by default and in every channel; its words; a model without a head has none', () => {
  assert.equal(TOOLS[TOOLS.findIndex(kind => kind.name === 'box') + 1], PRESS_KIND, 'the tools made later (eyes, sway) come after it');
  const base = defaultDeformSettings();
  assert.equal(base.tools.press.enabled, false); assert.equal(base.tools.press.amount, PRESS_AMOUNT);
  assert.ok(deformOff({ ...base, enabled: true, tools: { ...base.tools, grab: { ...base.tools.grab, enabled: false } } }), 'the press alone being off: the layer stays off');
  assert.deepEqual(DEFORM_BOUNDS.press.amount, [0.02, 0.08]);
  const k = resolveDeform(normalizeDeformSettings({ enabled: true, tools: { press: { enabled: true, amount: 0.5 } } }));
  assert.ok(k.press.enabled && k.press.amount <= 0.08 + 1e-12, `bounded: ${k.press.amount}`);
  assert.ok(SOFT_TOOL_TEXT.press.title && SOFT_TOOL_TEXT.press.amount);
  assert.deepEqual(softAmountPercents('press'), { min: 2, max: 8 });
  assert.deepEqual(softSettingPatch('soft_press_amount', 6), softToolPatch('press', { amount: 0.06 }));
  for (const bad of [1, 9, 5.5, '5', null]) assert.equal(softSettingPatch('soft_press_amount', bad), null, `${String(bad)}`);
  assert.deepEqual(softSettingPatch('soft_press', true), softToolPatch('press', { enabled: true }));
  assert.equal(softSettingValue('soft_press_amount', normalizeDeformSettings(softSettingPatch('soft_press_amount', 7)!, base)), 7);
  assert.equal(PRESS_KIND.missing({ source: null as never, parts: { head: { part: null, sure: 0, why: 'none' } } as never }), 'no-head');
});

test('Gene: off (the press, or the layer) installs nothing and every number stays exactly zero, and asks the director for nothing; on and off again: as before', async () => {
  for (const k of [knobs(k => { k.press.enabled = false; k.grab.enabled = true; }), knobs(k => { k.enabled = false; }), null]) {
    const g = await gene(k);
    try {
      const keys = g.keys();
      for (let i = 0; i < 120; i++) g.frame(asked(10));
      assert.equal(g.hooked(), false); assert.deepEqual(g.keys(), keys);
      assert.equal(size(g.tool).x, 0); assert.equal(g.layer.pressReach(), 0);
    } finally { g.close(); }
  }
  const g = await gene();
  try {
    const keys = g.keys(), attributes = Object.keys(g.mesh.geometry.attributes).sort();
    for (let i = 0; i < 60; i++) g.frame(asked(0));
    assert.equal(g.hooked(), false, 'on, but nothing asked: nothing installed');
    assert.ok(g.layer.pressReach() > 0, 'on: the director may ask');
    for (let i = 0; i < 120; i++) g.frame(asked(10));
    assert.equal(g.hooked(), true);
    g.layer.configure(knobs(k => { k.enabled = false; }));
    assert.equal(g.layer.pressReach(), 0, 'the layer switched off (the press still ticked): the director asks nothing from that moment');
    g.layer.configure(knobs(k => { k.press.enabled = false; k.grab.enabled = true; }));
    for (let i = 0; i < 240; i++) g.frame(asked(10));
    assert.equal(g.hooked(), false); assert.deepEqual(g.keys(), keys); assert.deepEqual(Object.keys(g.mesh.geometry.attributes).sort(), attributes);
    assert.equal(size(g.tool).x, 0); assert.equal(g.layer.pressReach(), 0);
  } finally { g.close(); }
});

test('Gene: never more than allowed whatever is asked; eased in, held, back to exactly zero', async () => {
  const g = await gene();
  try {
    for (let i = 0; i < 60; i++) g.frame(asked(0));
    const reach = g.layer.pressReach(), width = g.tool.state().allowed;
    assert.ok(reach > 0 && width > 0);
    let most = 0, step = 0, last = 0, first = -1;
    for (let i = 0; i < 180; i++) { g.frame(asked(i < 120 ? 100 : Number.NaN)); const d = size(g.tool).x; if (first < 0) first = d; most = Math.max(most, d); step = Math.max(step, Math.abs(d - last)); last = d; }
    assert.ok(most <= reach + 1e-9 && most > 0.9 * reach, `${most} of ${reach}`);
    // Asked all at once (the director never does: it eases what it asks), the 6 Hz critically damped spring moves at most ω/e of it a second.
    assert.ok(first < 0.05 * reach && step < 2 * Math.PI * 6 / Math.E / 60 * reach * 1.05, `eased: the first frame ${first / reach}, the largest step ${step / reach} of it`);
    for (let i = 0; i < 120; i++) g.frame(asked(0));
    assert.equal(size(g.tool).x, 0); assert.equal(g.hooked(), false, 'back to nothing: the patch goes');
  } finally { g.close(); }
});

test('Gene: 30, 60 and 144 frames a second show the same press', async () => {
  const g = await gene();
  try {
    // What the director asks is eased (close-press.ts), so the asked curve is smooth here too: in over 0.4 s, held, out over 0.4 s.
    const s = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
    const curve = (t: number) => s((t - 0.3) / 0.4) - s((t - 1.5) / 0.4), series: Record<number, [number, number][]> = {};
    for (let i = 0; i < 60; i++) g.frame(asked(0));
    const reach = g.layer.pressReach();
    for (const fps of [30, 60, 144]) {
      g.layer.hide(); for (let i = 0; i < 30; i++) g.frame(asked(0), 1 / 60);
      const out: [number, number][] = [[0, 0]];
      for (let i = 1; i <= 3 * fps; i++) { g.frame(asked(curve(i / fps) * reach), 1 / fps); out.push([i / fps, size(g.tool).x]); }
      series[fps] = out;
    }
    /** The press at `t` s, between the frames either side. */
    const at = (fps: number, t: number) => { const list = series[fps], i = Math.min(list.length - 2, Math.floor(t * fps)), [t0, a] = list[i], [t1, b] = list[i + 1]; return a + (b - a) * (t - t0) / (t1 - t0); };
    let worst = 0;
    for (let k = 1; k <= 29; k++) for (const fps of [30, 144]) { const gap = Math.abs(at(fps, k / 10) - at(60, k / 10)); worst = Math.max(worst, gap / reach); assert.ok(gap < 0.03 * reach, `${fps} fps at ${k / 10} s: ${at(fps, k / 10)} vs ${at(60, k / 10)}`); }
    assert.ok(Math.max(...series[60].map(p => p[1])) > 0.9 * reach, `it pressed (${worst} of it apart at most)`);
  } finally { g.close(); }
});

test('Gene: a hard cut, hidden, another model: zero at once and no kick after', async () => {
  const g = await gene();
  try {
    for (let i = 0; i < 120; i++) g.frame({ ...asked(1), resetSerial: 1 });
    assert.ok(size(g.tool).x > 0);
    g.frame({ ...asked(1), resetSerial: 2 });
    const afterCut = size(g.tool).x;
    assert.ok(afterCut < 0.2 * g.layer.pressReach(), `the guard reset her: nothing owed (${afterCut})`);
    for (let i = 0; i < 120; i++) g.frame({ ...asked(1), resetSerial: 2 });
    g.layer.hide();
    assert.equal(size(g.tool).x, 0); assert.equal(g.hooked(), false);
    g.frame({ ...asked(1), resetSerial: 2 });
    assert.ok(size(g.tool).x < 0.2 * g.layer.pressReach(), 'from zero again, eased');
    g.frame({ ...asked(1), resetSerial: 2 }, 3);
    assert.ok(size(g.tool).x < 0.2 * g.layer.pressReach(), 'a pause is a cut');
  } finally { g.close(); }
  const other = await gene();
  try { other.frame(asked(1)); assert.ok(size(other.tool).x < 0.2 * other.layer.pressReach(), 'another model starts from nothing'); } finally { other.close(); }
});

test('Gene: the press switched off while the box is on leaves the box exactly as it is without the press', async () => {
  const run = async (press: boolean) => {
    const g = await gene(knobs(k => { k.box = { ...k.box, enabled: true, amount: 1, breath: 1 }; k.press.enabled = press; }));
    try {
      const states: string[] = [];
      for (let i = 0; i < 240; i++) {
        g.head.rotation.y = 0.4 * Math.sin(i / 20); g.frame({ ...asked(press ? 1 : 0), breath: 0.4 * Math.sin(i / 30), box: { ...STILL_FACE, lift: 0 } });
        const box = g.layer.tools.find(t => t.name === 'box')!;
        states.push(JSON.stringify([box.state(), Object.values(box.uniforms).map(u => (u.value as { toArray?: () => number[] }).toArray?.() ?? u.value)]));
      }
      return states;
    } finally { g.close(); }
  };
  assert.deepEqual(await run(true), await run(false));
});

test('Gene: 「试一下」 only while it is on: she leans in and back for her figure, the glass comes and goes, no event', async () => {
  const off = await gene(knobs(k => { k.press.enabled = false; k.grab.enabled = true; }));
  try { off.frame(); assert.equal(off.layer.tryOut('press'), false); } finally { off.close(); }
  const g = await gene();
  try {
    for (let i = 0; i < 60; i++) g.frame(asked(0));
    assert.equal(g.layer.tryOut('press'), true); assert.equal(g.layer.tryOut('press'), false, 'not again while it plays');
    let lean = 0, depth = 0;
    const seconds = PRESS_TRIAL.inS + PRESS_TRIAL.holdS + PRESS_TRIAL.outS;
    for (let i = 0; i < 60 * (seconds + 1.5); i++) { g.frame(asked(0)); lean = Math.max(lean, g.layer.trialLean); depth = Math.max(depth, size(g.tool).x); }
    assert.ok(Math.abs(lean - PRESS_TRIAL.leanRad) < 1e-9 && depth > 0.8 * g.layer.pressReach(), `${lean}, ${depth}`);
    assert.equal(g.layer.trialLean, 0); assert.equal(size(g.tool).x, 0); assert.equal(g.layer.tryOut('press'), true, 'and again');
  } finally { g.close(); }
});

// ---- the director's half --------------------------------------------------------------------------------------------------------------

test('the director: off, every distance exactly as before; never nearer than the clip guard; a page cannot ask more than the most', () => {
  for (const d of [0.15, 0.2487, 0.3]) assert.equal(pressedDistance(d, 0.1, 0), d);
  assert.equal(pressedDistance(0.105, 0.1, 0.015), 0.1, 'the guard decides');
  assert.ok(Math.abs(pressedDistance(0.2, 0.1, 0.015) - 0.185) < 1e-12);
  assert.equal(pressAsked(1), PRESS_MOST_M); assert.equal(pressAsked(-1), 0); assert.equal(pressAsked(Number.NaN), 0); assert.equal(pressAsked('0.01'), 0); assert.equal(pressAsked(0.01), 0.01);
  assert.equal(pressesIn('kiss'), true); assert.equal(pressesIn('hug'), false); assert.equal(pressesIn('shy'), false);
  const off = new ClosePress(0.25, 0);
  for (const framed of [0.25, 0.26, 0.31]) { assert.equal(off.arriveM(framed), framed); assert.equal(off.frame(1 / 60, 0.01, framed, 1), 0); }
});

test('the director: what shows is never more than how much closer she is by the reach; switched off midway, her stop eases back out', () => {
  for (let r = 0; r <= 1; r += 0.01) { assert.ok(pressShare(r) <= r + 1e-12); if (r <= 0.5) assert.equal(pressShare(r), 0); }
  assert.equal(pressShare(1), 1);
  const p = new ClosePress(0.25, 0.015);
  assert.ok(Math.abs(p.arriveM(0.235) - 0.235) < 1e-12, 'with the press, the checked (pressed) distance');
  for (let i = 0; i <= 60; i++) { const reach = i / 60, shown = p.frame(1 / 60, 0.015, 0.235, reach); assert.ok(shown <= 0.015 * reach + 1e-12, `${reach}: ${shown}`); }
  assert.ok(Math.abs(p.shown - 0.015) < 1e-12);
  assert.ok(Math.abs(p.frame(1 / 60, 0.015, 0.245, 1) - 0.005) < 1e-12, 'the check holds her farther out: only what is left shows');
  let last = p.arriveM(0.235), most = 0;
  for (let i = 0; i < 120; i++) { p.frame(1 / 60, 0, 0.235, 1); const now = p.arriveM(0.235); most = Math.max(most, now - last); assert.ok(now >= last - 1e-12); last = now; }
  assert.ok(Math.abs(last - 0.25) < 0.015 * Math.exp(-2 / PRESS_FOLLOW.easeS) + 1e-9, `back out to the usual stop: ${last}`);
  assert.ok(most < 0.015 * (1 / 60) / PRESS_FOLLOW.easeS + 1e-9, `eased: ${most} m a frame at most`);
  assert.ok(p.shown < 1e-5);
});

test('the layer reads the press through the world: pressReach is the allowed depth, under the setting', async () => {
  const g = await gene(knobs(k => { k.press.amount = 0.08; }));
  try {
    for (let i = 0; i < 30; i++) g.frame(asked(0));
    const state = g.tool.state(), share = g.layer.pressReach() / (g.tool as unknown as { worldWidth: number }).worldWidth;
    assert.ok(share > 0.04 && share <= Math.min(0.08, state.allowed) + 1e-9, `${share} of her head's width (allowed ${state.allowed})`);
    assert.ok(state.allowed > 2 * PRESS_SLACK, 'Gene, straight on: room to come closer');
    // Seen from a camera turned 75° (a hug's turn): the corner of her eye leads, about a millimetre is allowed, so she may not come closer at all.
    const camera = new PerspectiveCamera();
    camera.rotation.y = 75 * Math.PI / 180;
    for (let i = 0; i < 30; i++) g.frame({ press: { depth: 0, camera } });
    assert.ok(g.tool.state().allowed < LEAST_CLOSER, `turned: ${g.tool.state().allowed} of her head's width allowed`);
    assert.equal(g.layer.pressReach(), 0, 'turned so far: none');
    camera.rotation.y = 0;
    for (let i = 0; i < 30; i++) g.frame({ press: { depth: 0, camera } });
    assert.ok(Math.abs(g.layer.pressReach() / (g.tool as unknown as { worldWidth: number }).worldWidth - share) < 1e-6, 'straight on through the camera: as without one');
  } finally { g.close(); }
});

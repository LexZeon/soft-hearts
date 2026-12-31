/**
 * The press's glass fog (贴 v2 B, src/stage/deform/press/press-fog.ts; the window's drawing src/unbound/press-fog-view.ts):
 *  - the numbers: it forms in about a second while she is pressed, clears in two to three after, stays where it formed while it clears, follows
 *    her while she is pressed, is thicker for a deeper press, differs a little from kiss to kiss, and is gone at once when the press or the layer
 *    is switched off, at a hard cut, when hidden or the model changes, and fast when she is interrupted;
 *  - the tool on the real Gene: only a kiss's press (a depth shown) gives a spot (a hug never asks a depth, so never one), off (the press, the
 *    layer) gives none, a hard cut changes the epoch, the spot is in front of her face and follows her head;
 *  - the window: the element takes no mouse and nothing of it reaches the hit test, it sits over the nose and mouth in head widths, outside the
 *    fog the window is as before.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3, type Bone, type Material, type SkinnedMesh } from 'three';
import { defaultDeformKnobs, type DeformKnobs } from '../shared/stage/deform-tuning';
import { PRESS_FOG, PressFog, fogThickness, type FogInput, type FogSpot } from '../src/stage/deform/press/press-fog';
import { LEAST_CLOSER, type PressTool } from '../src/stage/deform/press/press-tool';
import { findSoftParts } from '../src/stage/deform/find';
import { SoftLayer, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import { PressFogView, fogSpotOnWindow } from '../src/unbound/press-fog-view';
import { FakeDocument } from './helpers/pet-window-dom'; // no-pet-ok: the test helper's own file name
import { loadPublicGeneForTargets } from './public-gene-fixture';

const spot = (over: Partial<FogSpot> = {}): FogSpot => ({ x: 400, y: 300, rx: 60, ry: 48, share: 0.05, ...over });
const input = (over: Partial<FogInput> = {}): FogInput => ({ on: true, epoch: 0, spot: spot(), ...over });
const run = (fog: PressFog, seconds: number, make: () => FogInput, dt = 1 / 60) => { let last = null as ReturnType<PressFog['frame']>; for (let t = 0; t < seconds - 1e-9; t += dt) last = fog.frame(dt, make()); return last; };

// ---- the numbers ----------------------------------------------------------------------------------------------------------------------

test('it forms in about a second while pressed and clears in two to three after; nothing before, nothing at the end', () => {
  for (const [r, rise, fade] of [[0, 0.8, 2], [0.5, 1, 2.5], [1, 1.2, 3]] as const) {
    const fog = new PressFog(() => r);
    assert.equal(fog.frame(1 / 60, input({ spot: null })), null, 'not pressed: nothing');
    const early = run(fog, 0.1, () => input())!, full = run(fog, rise - 0.1 + 1 / 60, () => input())!;
    assert.ok(early.alpha < 0.2 * full.alpha, `forming: ${early.alpha} then ${full.alpha}`);
    const again = run(fog, 0.5, () => input())!;
    assert.ok(Math.abs(again.alpha - full.alpha) < 0.02 * full.alpha, `full at ${rise} s: ${full.alpha} stays ${again.alpha}`);
    // She is gone: clears in `fade`, in place, never up again.
    let last = full.alpha, seconds = 0;
    for (let t = 0; t < 5; t += 1 / 60) { const draw = fog.frame(1 / 60, input({ spot: null })); if (!draw) break; assert.ok(draw.alpha <= last + 1e-12, 'only thinner'); assert.equal(draw.x, full.x); assert.equal(draw.y, full.y); last = draw.alpha; seconds = t; }
    assert.ok(seconds <= fade + 0.05 && seconds > fade - 0.3, `cleared after ${seconds} s (wanted ${fade}; the last hair of it is under the least that is drawn)`);
    assert.equal(fog.showing, false); assert.equal(fog.frame(1 / 60, input({ spot: null })), null);
  }
});

test('each kiss forms its own way, within the ranges; a deeper press is thicker up to a ceiling', () => {
  const rises = new Set<number>(), peaks = new Set<number>();
  for (let n = 0; n < 12; n++) {
    let k = 0; const fog = new PressFog(() => ((n * 0.37 + k++ * 0.61) % 1));
    const full = run(fog, 2, () => input())!;
    peaks.add(Math.round(full.alpha * 1000)); rises.add(Math.round(run(new PressFog(() => (n * 0.37) % 1), 0.5, () => input())!.alpha * 1000));
    assert.ok(full.alpha > 0.2 && full.alpha < 0.75, `peak ${full.alpha}`);
  }
  assert.ok(peaks.size > 6 && rises.size > 4, `${peaks.size} different peaks, ${rises.size} different rises over 12 kisses`);
  assert.ok(fogThickness(0.01) > 0.2 && fogThickness(0.01) < fogThickness(0.03) && fogThickness(0.03) < fogThickness(0.06), 'a barely begun press: a faint breath; deeper: more');
  assert.equal(fogThickness(0.5), fogThickness(PRESS_FOG.fullAt), 'a ceiling');
  assert.ok(Number.isFinite(fogThickness(Number.NaN)) && fogThickness(Number.NaN) === PRESS_FOG.thin);
});

test('while pressed it follows her face, smoothed; while it clears it stays where it was', () => {
  const fog = new PressFog(() => 0.5);
  run(fog, 1.5, () => input());
  const moved = run(fog, 0.05, () => input({ spot: spot({ x: 480 }) }))!, settled = run(fog, 1, () => input({ spot: spot({ x: 480 }) }))!;
  assert.ok(moved.x > 400 && moved.x < 480, `smoothed: ${moved.x}`); assert.ok(Math.abs(settled.x - 480) < 0.5, `arrived: ${settled.x}`);
  const gone = run(fog, 1, () => input({ spot: null }))!;
  assert.equal(gone.x, settled.x); assert.equal(gone.y, settled.y);
  // Pressed again while it still shows: it goes on from there, not from nothing.
  const back = fog.frame(1 / 60, input())!;
  assert.ok(back.alpha > 0.5 * gone.alpha, `${back.alpha} after ${gone.alpha}`);
});

test('wiped at once: the press or the layer off, a hard cut, clear(); and quickly when she is interrupted', () => {
  const formed = () => { const fog = new PressFog(() => 0.5); run(fog, 2, () => input()); return fog; };
  let fog = formed(); assert.ok(fog.showing);
  assert.equal(fog.frame(1 / 60, input({ on: false })), null); assert.equal(fog.showing, false, 'the press (or the layer) switched off');
  assert.equal(fog.frame(1 / 60, input({ spot: null })), null, 'and it does not come back by itself');
  fog = formed(); assert.equal(fog.frame(1 / 60, input({ epoch: 1, spot: null })), null, 'a hard cut');
  assert.equal(fog.showing, false);
  fog = formed(); const again = fog.frame(1 / 60, input({ epoch: 7 }))?.alpha ?? 0; assert.ok(again < 0.05, `a cut while pressed: from nothing again (${again})`);
  fog = formed(); fog.clear(); assert.equal(fog.showing, false); assert.equal(fog.frame(1 / 60, input({ spot: null })), null, 'hidden, another model');
  fog = formed(); let seconds = 0; for (let t = 0; t < 3; t += 1 / 60) { if (!fog.frame(1 / 60, input({ spot: null, interrupted: true }))) break; seconds = t; }
  assert.ok(seconds < 0.6 && seconds > 0.2, `interrupted: gone in ${seconds} s`);
  fog = new PressFog(); assert.equal(fog.frame(Number.NaN, input()), null, 'a bad step is no step');
});

// ---- the tool, on the real Gene -------------------------------------------------------------------------------------------------------

const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
const knobs = (change: (k: DeformKnobs) => void = () => {}): DeformKnobs => { const k = defaultDeformKnobs(); k.enabled = true; k.grab.enabled = false; k.press = { ...k.press, enabled: true }; change(k); return k; };
async function gene(k: DeformKnobs = knobs()) {
  const fx = await loadPublicGeneForTargets(), mesh = fx.mesh as SkinnedMesh, layer = new SoftLayer(findSoftParts(mesh)!);
  layer.configure(k);
  const head = mesh.skeleton.bones.find(b => b.name === '頭') as Bone;
  const frame = (over: Partial<SoftLayerFrame> = {}, dt = 1 / 60) => { mesh.updateMatrixWorld(true); layer.update({ dt, view: null, pinch: null, ...over }); };
  return { mesh, layer, frame, head, tool: layer.tools.find(t => t.name === 'press') as PressTool, list, close: () => { layer.dispose(); fx.close(); } };
}
const asked = (depth: number) => ({ press: { depth, camera: null } });

test('Gene: a spot only while a press shows (a kiss); a hug asks no depth and has none; off (the press, the layer): none; a hard cut: a new epoch', async () => {
  const g = await gene();
  try {
    for (let i = 0; i < 60; i++) g.frame(asked(0));
    assert.equal(g.layer.pressFog()!.spot, null, 'nothing pressed (a hug: the director asks the tool for no depth): no fog');
    const reach = g.layer.pressReach();
    for (let i = 0; i < 120; i++) g.frame(asked(reach));
    const read = g.layer.pressFog()!, width = g.tool.state().depth;
    assert.ok(read.spot && read.spot.share >= LEAST_CLOSER && Math.abs(read.spot.share - width) < 1e-6, `${JSON.stringify(read.spot)} share ${width}`);
    assert.ok(read.spot!.at.every(Number.isFinite) && read.spot!.width > 0);
    // In front of her face: between her head joint and the camera-less front (+z of her head); below her nose's tip, not past her chin.
    const joint = g.head.getWorldPosition(new Vector3()), w = read.spot!.width;
    assert.ok(Math.hypot(read.spot!.at[0] - joint.x, read.spot!.at[1] - joint.y, read.spot!.at[2] - joint.z) < 1.5 * w, 'near her head');
    // It follows her head.
    const before = [...read.spot!.at]; g.head.position.x += 0.3 * w; for (let i = 0; i < 30; i++) g.frame(asked(reach));
    const after = g.layer.pressFog()!.spot;
    assert.ok(after && Math.hypot(after.at[0] - before[0], after.at[1] - before[1], after.at[2] - before[2]) > 0.05 * w, 'it moved with her');
    g.layer.configure(knobs(k => { k.press.enabled = false; k.grab.enabled = true; }));
    assert.equal(g.layer.pressFog(), null, 'the press off: wipe');
    g.layer.configure(knobs(k => { k.enabled = false; }));
    assert.equal(g.layer.pressFog(), null, 'the layer off: wipe');
    g.layer.configure(knobs());
    const epoch = g.layer.pressFog()!.epoch;
    g.frame({ ...asked(reach), resetSerial: 5 }); g.frame({ ...asked(reach), resetSerial: 6 });
    assert.notEqual(g.layer.pressFog()!.epoch, epoch, 'a hard cut');
    assert.equal(g.layer.pressFog()!.spot, null, 'and nothing is pressed at that moment');
  } finally { g.close(); }
});

// ---- the window -----------------------------------------------------------------------------------------------------------------------

function camera(): PerspectiveCamera { const c = new PerspectiveCamera(40, 16 / 9, 0.1, 100); c.position.set(0, 0, 5); c.lookAt(0, 0, 0); c.updateMatrixWorld(true); return c; }

test('the window: over her nose and mouth, in head widths on screen; behind the camera or far off the window: none', () => {
  const c = camera(), here = fogSpotOnWindow({ at: [0, 0, 0], width: 1, share: 0.05 }, c, 1600, 900)!;
  assert.ok(Math.abs(here.x - 800) < 1 && Math.abs(here.y - 450) < 1, `the middle: ${here.x},${here.y}`);
  const head = 2 * 5 * Math.tan(20 * Math.PI / 180) / 1; // metres seen over the height at 5 away: 1 unit is 900 / that many px
  const px = 900 / head;
  assert.ok(Math.abs(here.rx - PRESS_FOG.rx * px) < 0.02 * here.rx && Math.abs(here.ry - PRESS_FOG.ry * px) < 0.02 * here.ry, `half widths ${here.rx}, ${here.ry} (head ${px})`);
  const nearer = fogSpotOnWindow({ at: [0, 0, 2.5], width: 1, share: 0.05 }, c, 1600, 900)!;
  assert.ok(nearer.rx > 1.9 * here.rx, 'nearer to the camera: bigger on the window');
  assert.equal(fogSpotOnWindow({ at: [0, 0, 8], width: 1, share: 0.05 }, c, 1600, 900), null, 'behind the camera');
  assert.equal(fogSpotOnWindow({ at: [40, 0, 0], width: 1, share: 0.05 }, c, 1600, 900), null, 'off the window');
  assert.equal(fogSpotOnWindow(null, c, 1600, 900), null); assert.equal(fogSpotOnWindow({ at: [0, 0, 0], width: 0, share: 1 }, c, 1600, 900), null);
});

test('the window: the fog takes no mouse and is no part of what is hit; it is hidden when there is none; wiped by clear() and by a hidden window', () => {
  const doc = new FakeDocument({} as never), root = doc.createElement('div');
  const view = new PressFogView(root as unknown as HTMLElement, () => 0.5), node = view.element as unknown as { style: Record<string, string>; hidden: boolean; listeners?: unknown };
  const c = camera(), read = { epoch: 0, spot: { at: [0, 0, 0], width: 1, share: 0.05 } };
  assert.equal(node.hidden, true, 'nothing at the start'); assert.equal(node.style.pointerEvents, 'none');
  for (let i = 0; i < 120; i++) view.frame(1 / 60, read, c, 1600, 900);
  assert.equal(node.hidden, false); assert.equal(node.style.pointerEvents, 'none', 'it takes no mouse while it shows either');
  assert.ok(Number(node.style.opacity) > 0.2 && Number(node.style.opacity) < 0.8, `a half-clear white: ${node.style.opacity}`);
  assert.ok(String(node.style.background).includes('radial-gradient') && String(node.style.background).includes('rgba(') && /,\s*rgba\([^)]*,\s*0\)/.test(String(node.style.background)), 'soft: it ends in nothing at its edge');
  assert.ok(view.shown);
  // Over her nose and mouth only: a small element, not the window.
  assert.ok(parseFloat(node.style.width) < 0.25 * 1600 && parseFloat(node.style.height) < 0.25 * 900, `${node.style.width} x ${node.style.height}`);
  // The press off: gone this frame. Back on: from nothing. Hidden window: gone.
  view.frame(1 / 60, null, c, 1600, 900); assert.equal(node.hidden, true);
  for (let i = 0; i < 120; i++) view.frame(1 / 60, read, c, 1600, 900);
  view.frame(1 / 60, read, c, 1600, 900, false, false); assert.equal(node.hidden, true); assert.equal(view.shown, false);
  for (let i = 0; i < 120; i++) view.frame(1 / 60, read, c, 1600, 900);
  view.clear(); assert.equal(node.hidden, true); assert.equal(view.shown, false);
  // Never leaves a trace for the next kiss: the first frame of a new one is faint.
  view.frame(1 / 60, read, c, 1600, 900); assert.ok(node.hidden || Number(node.style.opacity) < 0.05);
  // She left: it clears in place and is gone.
  for (let i = 0; i < 120; i++) view.frame(1 / 60, read, c, 1600, 900);
  for (let i = 0; i < 60 * 3.2; i++) view.frame(1 / 60, { epoch: 0, spot: null }, c, 1600, 900);
  assert.equal(node.hidden, true); assert.equal(view.shown, false);
});

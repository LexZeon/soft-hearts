/**
 * The press (贴) in her real full-screen kiss and hug (tests/helpers/unbound-arrival.ts: the real frame loop, the director, the floor framing,
 * the near plane following her), Gene and the synthetic VRM, 60 and 30 frames a second, the press at its most against the same run with it off:
 *  - off (the layer on, the press off; or no soft layer at all): she stops exactly where she always did, every bone of every frame the same;
 *  - on: she stops `pressM` closer (never nearer than the clip guard), and her face's skin, pressed as the shader draws it, is never nearer the
 *    camera than it was with the press off (within a millimetre or two of the glass's rounded corner); nothing the camera shows comes nearer
 *    than the near plane plus its margin, nothing passes the viewer's eye plane;
 *  - the host hears the same reports in the same order (phases, cancels, arms): the press is no event, no reward, no record;
 *  - no teleport, no jolt (R29's unexpected step), at the I-192 levels;
 *  - flattened depth and its cost printed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type SkinnedMesh } from 'three';
import { defaultDeformSettings, type DeformSettings } from '../shared/stage/deform-settings';
import { DEFORM_BOUNDS } from '../shared/stage/deform-tuning';
import { ARRIVAL_KNOBS } from '../shared/unbound/arrival';
import { pressMove } from '../src/stage/deform/press/press-shape';
import type { PressTool } from '../src/stage/deform/press/press-tool';
import type { SoftLayer } from '../src/stage/deform/soft-layer';
import { UNITS_PER_M, type UnboundFigure } from '../src/unbound/figure';
import { boneSurprises, max, pointSurprises, runArrival, type ArrivalModel, type ArrivalRun } from './helpers/unbound-arrival';

const base = defaultDeformSettings();
const PRESS_OFF: DeformSettings = { ...base, enabled: true, tools: { ...base.tools, grab: { ...base.tools.grab, enabled: true }, press: { enabled: false, amount: DEFORM_BOUNDS.press.amount[1] } } };
const PRESS_ON: DeformSettings = { ...base, enabled: true, tools: { ...base.tools, grab: { ...base.tools.grab, enabled: false }, press: { enabled: true, amount: DEFORM_BOUNDS.press.amount[1] } } };
const U = UNITS_PER_M, NEAR_MARGIN = 0.005;

interface Pressed { t: number; phase: string | null; skin: number; depth: number; ms: number }
/** Her face's skin as the shader draws it with the press (CPU skinning, then the press's own formula on the tool's uniforms): its nearest ahead of the camera (m). */
function pressedSkin(figure: UnboundFigure, cameraZ: number): { skin: number; depth: number; ms: number } | null {
  const layer = (figure as unknown as { soft: { layer: SoftLayer | null } }).soft.layer, tool = layer?.tools.find(t => t.name === 'press') as PressTool | undefined;
  if (!layer || !tool) return null;
  const g = tool.uniforms.shDeformPressGlass.value, size = tool.uniforms.shDeformPressSize.value, at = tool.uniforms.shDeformPressAt.value;
  const toward = [g.x, g.y, g.z], centre = [at.x, at.y, at.z], out = [0, 0, 0], p = new Vector3();
  let skin = Infinity;
  for (const { mesh, at: m } of (layer as unknown as { drawn: { mesh: SkinnedMesh; at: number }[] }).drawn) {
    const w = tool.attribute.values[m];
    if (!w) continue;
    for (let v = 0; v < w.length; v++) {
      if (!(w[v] > 0)) continue;
      mesh.getVertexPosition(v, p).applyMatrix4(mesh.matrixWorld);
      if (size.x > 0) { pressMove([p.x, p.y, p.z], w[v], toward, g.w, size.x, size.y, size.z, size.w, centre, out); p.x += out[0]; p.y += out[1]; p.z += out[2]; }
      skin = Math.min(skin, (cameraZ - p.z) / U);
    }
  }
  const ms = layer.state().status.find(s => s.tool === 'press')?.ms ?? 0;
  return { skin, depth: size.x / U, ms };
}

async function run(model: ArrivalModel, fps: number, kind: 'kiss' | 'hug', deform: DeformSettings | null) {
  const pressed: Pressed[] = [], reports: unknown[] = [];
  const r = await runArrival(model, fps, kind, { reports, ...(deform ? { deform } : {}), inspect: (frame, _mesh, camera, figure) => {
    if (frame.phase !== 'lean' && frame.phase !== 'hold' && frame.phase !== 'back') return;
    const s = pressedSkin(figure, camera.position.z);
    if (s) pressed.push({ t: frame.t, phase: frame.phase, ...s });
  } });
  const performance = r.target as { distanceM: number; framedM?: number } | null;
  return { r, pressed, reports, distanceM: performance?.distanceM ?? null };
}

function numbers(r: ArrivalRun) {
  const near = r.frames.filter(f => f.nearest);
  return {
    viewMargin: Math.min(...near.map(f => f.nearest!.view - f.nearM)), nearestView: Math.min(...near.map(f => f.nearest!.view)), nearestAll: Math.min(...near.map(f => f.nearest!.all)),
    rootCm: max(pointSurprises(r.frames.map(f => f.root))), headCm: max(pointSurprises(r.frames.map(f => f.head))),
    torsoDeg: max(boneSurprises(r.frames, r.boneNames.flatMap((n, i) => /^(センター|上半身2?|首|頭)$/.test(n) ? [i] : []))),
  };
}
const holdMin = (list: Pressed[]) => Math.min(...list.filter(p => p.phase === 'hold').map(p => p.skin));

test('Gene 60 fps, kiss: with the soft layer on and the press off she stops exactly where she does with no soft layer, every bone of every frame the same', async () => {
  const none = await run('Gene', 60, 'kiss', null), off = await run('Gene', 60, 'kiss', PRESS_OFF);
  assert.equal(off.distanceM, none.distanceM);
  assert.equal(off.r.frames.length, none.r.frames.length);
  off.r.frames.forEach((frame, i) => frame.rotations.forEach((q, k) => assert.ok(q.equals(none.r.frames[i].rotations[k]), `frame ${i}, bone ${off.r.boneNames[k]}`)));
  assert.deepEqual(off.reports, none.reports);
  assert.ok(off.pressed.length > 0 && off.pressed.every(p => p.depth === 0), 'the press tool is there and shows nothing');
});

/** Where her eyes are in the second half of the hold (m along the axis, the median). */
const heldAlong = (r: ArrivalRun) => { const hold = r.frames.filter(f => f.phase === 'hold' && f.eyesAlong !== null), late = hold.slice(Math.floor(hold.length / 2)).map(f => f.eyesAlong!).sort((a, b) => a - b); return late[Math.floor(late.length / 2)]; };

const CASES: [ArrivalModel, 'kiss' | 'hug', number][] = [['Gene', 'kiss', 60], ['Gene', 'kiss', 30], ['VRM', 'kiss', 60], ['VRM', 'kiss', 30], ['Gene', 'hug', 60], ['VRM', 'hug', 30]];
for (const [model, kind, fps] of CASES) {
  test(`${model} ${fps} fps, ${kind}, the press at its most: ${kind === 'kiss' ? 'a little closer' : 'not asked (her face turned away: the corner of her eye leads)'}, her skin no nearer than before, nothing into the camera, the same reports, no jolt`, async t => {
    const off = await run(model, fps, kind, PRESS_OFF), on = await run(model, fps, kind, PRESS_ON);
    const plannedMm = (off.distanceM! - on.distanceM!) * 1000, closerMm = (heldAlong(off.r) - heldAlong(on.r)) * 1000, flatMm = max(on.pressed.map(p => p.depth)) * 1000;
    const skinOff = holdMin(off.pressed), skinOn = holdMin(on.pressed), nOff = numbers(off.r), nOn = numbers(on.r);
    const ms = max(on.pressed.map(p => p.ms));
    t.diagnostic(`${model} ${kind} ${fps} fps: planned ${plannedMm.toFixed(1)} mm closer (${(off.distanceM! * 100).toFixed(1)} → ${(on.distanceM! * 100).toFixed(1)} cm), her eyes held ${closerMm.toFixed(1)} mm closer; pressed ${flatMm.toFixed(1)} mm deep at most; her face's skin in the hold ${(skinOff * 100).toFixed(2)} cm off, ${(skinOn * 100).toFixed(2)} cm on; near plane margin ${(nOff.viewMargin * 100).toFixed(2)} → ${(nOn.viewMargin * 100).toFixed(2)} cm, nearest shown ${(nOff.nearestView * 100).toFixed(2)} → ${(nOn.nearestView * 100).toFixed(2)} cm; unexpected step root ${nOff.rootCm.toFixed(3)} → ${nOn.rootCm.toFixed(3)} cm, head ${nOff.headCm.toFixed(3)} → ${nOn.headCm.toFixed(3)} cm, torso ${nOff.torsoDeg.toFixed(3)} → ${nOn.torsoDeg.toFixed(3)}°; the press ${ms.toFixed(3)} ms a frame`);
    assert.deepEqual(on.reports, off.reports, 'the same reports in the same order');
    if (kind === 'kiss') {
      assert.ok(plannedMm > 4 && plannedMm <= 30.0001 && Math.abs(closerMm - plannedMm) < 2.5, `closer by ${closerMm} mm (planned ${plannedMm})`);
      assert.ok(flatMm > 3 && flatMm <= plannedMm + 0.01, `pressed ${flatMm} mm, never more than she came closer (${plannedMm})`);
    } else {
      assert.equal(on.distanceM, off.distanceM, 'a hug stops where it always did');
      assert.ok(flatMm === 0 && Math.abs(closerMm) < 0.5, `nothing pressed (${flatMm} mm), held where she always is (${closerMm} mm)`);
    }
    assert.ok(skinOn >= skinOff - 0.003, `her skin ${skinOn} m, without the press ${skinOff} m`);
    assert.ok(nOn.viewMargin > NEAR_MARGIN && nOn.nearestView > ARRIVAL_KNOBS.minClearM - 0.01 && nOn.nearestAll > 0, `beyond the near plane (+${nOn.viewMargin}), out of the camera (${nOn.nearestView}), never past the eye plane (${nOn.nearestAll})`);
    const k = 60 / fps;
    assert.ok(nOn.rootCm < 0.1 * k * k && nOn.headCm < 0.35 * k * k && nOn.torsoDeg < 0.3 * k * k, `no teleport, no jolt (${nOn.rootCm}, ${nOn.headCm}, ${nOn.torsoDeg})`);
    assert.ok(on.pressed.at(-1)!.depth < 1e-4 / U, 'eased back out with the moment');
  });
}

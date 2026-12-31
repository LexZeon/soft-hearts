/**
 * The soft layer's sway (src/stage/deform/sway/), by itself, on numbers and on a synthetic model:
 *  - the drive: the tips trail the head and swing back, the same at 30, 60 and 144 frames a second; nothing any point can do passes the limit,
 *    however hard the head is thrown or whatever number arrives; it stops and is then exactly zero (and invisible); a cut gives no impulse;
 *    its own drift is slow (0.15..0.40 Hz), small, and gone when its knob is 0;
 *  - the field: strictly nothing at and under the hips, none for what a physics bone carries, none at the fixed end of a piece;
 *  - the tool in the layer: off installs nothing; on, only the materials that draw hair are patched; a turned head moves the tips late, the other
 *    way, and back; hard cuts clear it; 「试一下」; the shader text is the formula, in the small limit's tier, and with the sway absent every other
 *    tool's text is the same.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderLib, Vector3, type Material } from 'three';
import { ALWAYS_LIMIT, defaultDeformKnobs, defaultDeformTuning, SWAY_FOLLOW, type DeformKnobs } from '../shared/stage/deform-tuning';
import { defaultDeformSettings, normalizeDeformSettings, resolveDeform } from '../shared/stage/deform-settings';
import { injectDeform } from '../src/stage/deform/deform-shader';
import { SoftLayer, TOOLS, type SoftLayerFrame } from '../src/stage/deform/soft-layer';
import { DRIFT_HZ, DRIFT_SHARE, SwayDrive, TRIAL_SECONDS, trialTurn, type SwayStep } from '../src/stage/deform/sway/sway-drive';
import { swayField, swayMove } from '../src/stage/deform/sway/sway-field';
import { SWAY_KIND, type SwayTool } from '../src/stage/deform/sway/sway-tool';
import { HEAD_REST, HEAD_WIDTH, deformModel, type DeformModel } from './helpers/deform-model';

const LIMIT = 0.05;
const base = (over: Partial<SwayStep> = {}): SwayStep => ({ dt: 1 / 60, move: [0, 0, 0], turn: [0, 0, 0], arm: 2, limit: LIMIT, width: 2, on: true, spring: SWAY_FOLLOW, drift: 0, ...over });
const size = (v: readonly number[]) => Math.hypot(v[0], v[1], v[2]);
/** The most any point could be moved by what is shown: the lag plus the angle's lag at the longest arm. */
const reachOf = (d: SwayDrive, arm = 2) => size(d.shown.lin) + size(d.shown.rot) * arm;

// ---- the drive --------------------------------------------------------------------------------------------------------------------------

test('the tips trail a head that moved and a head that turned, the other way, and come back; the same at 30, 60 and 144 frames a second', () => {
  const at: Record<number, { t: number; lin: number[]; rot: number[] }[]> = {};
  for (const fps of [30, 60, 144]) {
    const d = new SwayDrive(), seen: { t: number; lin: number[]; rot: number[] }[] = at[fps] = [];
    for (let i = 1; i <= 3 * fps; i++) {
      const t = i / fps, moving = t <= 1 + 1e-9;
      d.step(base({ dt: 1 / fps, move: moving ? [0.2 / fps, 0, 0] : [0, 0, 0], turn: moving ? [0, 1.5 / fps, 0] : [0, 0, 0] }));
      if (Math.abs(t - 0.5) < 1e-9 || Math.abs(t - 1) < 1e-9 || Math.abs(t - 1.5) < 1e-9 || Math.abs(t - 3) < 1e-9) seen.push({ t, lin: [...d.shown.lin], rot: [...d.shown.rot] });
    }
  }
  const [first] = at[30];
  assert.ok(first.lin[0] < -1e-4, `behind a head that went +x: ${first.lin[0]}`);
  assert.ok(first.rot[1] < -1e-4, `behind a head that turned +y: ${first.rot[1]}`);
  for (const fps of [60, 144]) at[fps].forEach((entry, i) => {
    for (let k = 0; k < 3; k++) { assert.ok(Math.abs(entry.lin[k] - at[30][i].lin[k]) < 1e-9, `${fps} fps lin ${entry.t}`); assert.ok(Math.abs(entry.rot[k] - at[30][i].rot[k]) < 1e-9, `${fps} fps rot ${entry.t}`); }
  });
  assert.ok(size(at[30][3].lin) < 1e-3 && size(at[30][3].rot) < 1e-3, 'two seconds after it stopped it is back');
});

test('nothing any point can do passes the limit, whatever is thrown at it: a huge step, a pause, a number that is none, a limit of zero', () => {
  const d = new SwayDrive(() => 0.3);
  let worst = 0, state = 1;
  const random = () => { state = (state * 16807) % 2147483647; return state / 2147483647 - 0.5; };
  for (let i = 0; i < 4000; i++) {
    const loud = i % 7 === 0 ? 1e3 : 1;
    d.step(base({ dt: i % 97 === 0 ? 5 : 1 / 60, move: [random() * 3 * loud, random() * 3 * loud, random() * 3], turn: [random() * 2 * loud, random() * 2, random() * 2 * loud], drift: 1 }));
    worst = Math.max(worst, reachOf(d));
    assert.ok([...d.shown.lin, ...d.shown.rot].every(Number.isFinite));
  }
  assert.ok(worst <= LIMIT * (1 + 1e-12), `${worst} against ${LIMIT}`);
  assert.ok(worst > 0.6 * LIMIT, `a hard throw does show (${worst})`);
  const poisoned = new SwayDrive();
  poisoned.step(base({ move: [NaN, 0, 0], turn: [0, Infinity, 0] })); poisoned.step(base({ dt: NaN })); poisoned.step(base({ width: NaN }));
  assert.ok([...poisoned.shown.lin, ...poisoned.shown.rot].every(Number.isFinite));
  d.step(base({ limit: 0 })); assert.equal(d.visible, false); assert.deepEqual([...d.shown.lin, ...d.shown.rot], [0, 0, 0, 0, 0, 0]);
});

test('when the head stops, it comes to exactly nothing and is no longer shown; with its drift on it stays, small, until it is switched off', () => {
  const d = new SwayDrive();
  for (let i = 0; i < 30; i++) d.step(base({ move: [0.01, 0, 0.004], turn: [0.01, 0.03, 0] }));
  assert.ok(d.visible && reachOf(d) > 1e-4);
  let frames = 0;
  while (d.visible && frames < 60 * 10) { d.step(base()); frames++; }
  assert.ok(frames < 60 * 4, `still after ${frames} frames`);
  assert.equal(d.visible, false);
  assert.deepEqual([...d.shown.lin, ...d.shown.rot], [0, 0, 0, 0, 0, 0]);
  assert.equal(d.state().lin + d.state().rot, 0, 'and no history');
  // The drift: on by itself, never passing what it is allowed, and the whole thing goes when it is off.
  let most = 0;
  for (let i = 0; i < 60 * 40; i++) { d.step(base({ drift: 1 })); most = Math.max(most, reachOf(d)); }
  assert.ok(d.visible && most > 0.1 * LIMIT && most < DRIFT_SHARE * LIMIT * 1.5, `drift up to ${most}`);
  for (let i = 0; i < 60 * 20 && d.visible; i++) d.step(base({ on: false }));
  assert.equal(d.visible, false); assert.deepEqual([...d.shown.lin, ...d.shown.rot], [0, 0, 0, 0, 0, 0]);
  // Drift 0: she is exactly still, not almost.
  for (let i = 0; i < 600; i++) { d.step(base({ drift: 0 })); assert.equal(d.visible, false); }
});

test('the drift is slow (0.15..0.40 Hz) and chosen when she is made: two of her do not move in step', () => {
  for (const [value, hz] of [[0, DRIFT_HZ[0]], [1, DRIFT_HZ[1]]] as const) assert.deepEqual(new SwayDrive(() => value).hz, [hz, hz, hz]);
  const a = new SwayDrive(), b = new SwayDrive();
  for (const hz of [...a.hz, ...b.hz]) assert.ok(hz >= DRIFT_HZ[0] && hz <= DRIFT_HZ[1], `${hz} Hz`);
  assert.notDeepEqual([...a.hz], [...b.hz], 'her own random');
  const d = new SwayDrive(() => 0.5); // 0.275 Hz on every axis
  let crossings = 0, last = 0;
  for (let i = 0; i < 60 * 40; i++) { d.step(base({ drift: 1, dt: 1 / 60 })); if (i > 60 * 5) { const x = d.shown.lin[0]; if (last !== 0 && Math.sign(x) !== Math.sign(last)) crossings++; if (x !== 0) last = x; } }
  assert.ok(crossings >= 2 * 0.275 * 35 - 3 && crossings <= 2 * 0.275 * 35 + 3, `${crossings} zero crossings in 35 s`);
});

test('a hard cut gives no impulse: what was swinging is gone at once and the next still frame is exactly nothing', () => {
  const d = new SwayDrive();
  for (let i = 0; i < 20; i++) d.step(base({ move: [0.05, 0, 0], turn: [0, 0.1, 0] }));
  assert.ok(reachOf(d) > 0.01);
  d.cut();
  assert.equal(d.visible, false); assert.equal(reachOf(d), 0);
  d.step(base());
  assert.equal(reachOf(d), 0, 'no velocity was left behind');
});

test('「试一下」: two quick small head turns, each end in nothing, smooth', () => {
  let left = 0, right = 0, last = 0, most = 0;
  for (let t = 0; t <= TRIAL_SECONDS + 0.5; t += 1 / 60) { const turn = trialTurn(t); left = Math.max(left, turn); right = Math.min(right, turn); most = Math.max(most, Math.abs(turn - last)); last = turn; }
  assert.ok(left > 0.15 && right < -0.15 && last === 0 && most < 0.04 && trialTurn(0) === 0 && trialTurn(-1) === 0 && trialTurn(TRIAL_SECONDS) === 0);
});

// ---- the model: hair on the synthetic head ------------------------------------------------------------------------------------------------

const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
/**
 * The synthetic head with hair no physics carries: an MMD's second copy of the face points, raised (the 'hair' material), hanging from y 13 to 11;
 * a VRM's lower part of the face (a lock of hair on it). `physics` marks the head bone as a physics bone (then nothing is loose).
 */
function haired(format: 'mmd' | 'vrm', over: { physics?: boolean; hips?: number } = {}): DeformModel {
  const model = deformModel(format), { source, parts } = model.context, head = parts.head.part!, k = head.frame.size / HEAD_WIDTH;
  const hang = source.meshes.map(m => {
    if (m.bone[0] !== 1) return null;
    const out = new Float32Array(m.rest.length / 3);
    for (let v = 0; v < out.length; v++) {
      const y = m.rest[v * 3 + 1] / k;
      out[v] = format === 'mmd' ? (y > 11 ? Math.min(1, Math.max(0, (13 - y) / 2)) : 0) : (y < 9.8 ? Math.min(1, Math.max(0, (9.8 - y) / 0.8)) : 0);
    }
    return out;
  });
  const loose = { part: [{ kind: 'hair' as const, frame: head.frame, weights: hang, hang }], sure: 1, why: 'synthetic' };
  // Her head carries all of what is on its bone, so the box (the other tool of the small limit) exists on this model too.
  const carried = source.meshes.map(m => m.bone[0] === 1 ? new Float32Array(m.rest.length / 3).fill(1) : null);
  const withHead = { ...parts.head, part: { ...head, weights: carried, hang: carried.map(() => null) } } as never;
  const bones = source.bones.map((bone, i) => ({ ...bone, physics: over.physics === true && i === 1, rest: i === 0 && over.hips !== undefined ? [0, over.hips, 0] as const : bone.rest })) as typeof source.bones;
  const bone = over.hips === undefined ? source.bone : (slot: string) => slot === 'lowerBody' ? 0 : slot === 'head' ? 1 : -1;
  return { ...model, context: { source: { ...source, bones, bone } as typeof source, parts: { ...parts, head: withHead, loose } as never } };
}
const swayKnobs = (change: (t: DeformKnobs) => void = () => {}): DeformKnobs => {
  const t = defaultDeformKnobs(); t.enabled = true; t.grab.enabled = false; t.sway = { ...t.sway, enabled: true, amount: 1, drift: 0 }; change(t); return t;
};
function harness(format: 'mmd' | 'vrm', fps: number, knobs: DeformKnobs | null = swayKnobs()) {
  const model = haired(format), layer = new SoftLayer(model.context);
  layer.configure(knobs);
  const frame = (over: Partial<SoftLayerFrame> = {}, dt = 1 / fps) => { model.root.updateMatrixWorld(true); layer.update({ dt, view: model.view, pinch: null, ...over }); };
  const tool = layer.tools.find(t => t.name === 'sway') as SwayTool | undefined;
  const vec = (name: 'Lin' | 'Rot' | 'Pivot') => tool!.uniforms[`shDeformSway${name}`].value as Vector3;
  return { model, layer, frame, tool: tool!, vec };
}
const hooked = (model: DeformModel) => model.meshes.flatMap(mesh => list(mesh.material)).map(m => Object.hasOwn(m, 'onBeforeCompile'));

test('the field: nothing at the fixed end, strictly nothing at the hips and under them, none for what physics carries, a smooth rise between', () => {
  const model = haired('mmd'), { source, parts } = model.context, none = source.meshes.map(() => null);
  const field = swayField(source, parts, none)!, rest = source.meshes[0].rest, share = field.attribute[0]!;
  let carried = 0;
  for (let v = 0; v < share.length; v++) {
    const y = rest[v * 3 + 1];
    if (y <= 11) assert.equal(share[v], 0, `not hair: ${y}`);
    if (y >= 12.99) assert.ok(share[v] < 1e-3, `the fixed end: ${share[v]}`);
    if (share[v] > 0) carried++;
  }
  assert.ok(carried > 100, `${carried} points`);
  // The hips: raise them into the hair; everything at and under them is exactly 0 and what is above still moves.
  const hipped = haired('mmd', { hips: 12 }), over = swayField(hipped.context.source, hipped.context.parts, none)!;
  let kept = 0;
  for (let v = 0; v < share.length; v++) { const y = rest[v * 3 + 1]; if (y <= 12) assert.equal(over.attribute[0]![v], 0, `y ${y}`); else if (over.attribute[0]![v] > 0) kept++; }
  assert.ok(kept > 20 && kept < carried);
  // Physics: a vertex a physics bone carries from half its weight on has nothing; one it carries a little is left alone (and rises smoothly from the others over the surface: tests/deform-sway-real.test.ts).
  const owned = source.meshes.map(m => { const out = new Float32Array(m.rest.length / 3); for (let v = 0; v < out.length; v++) out[v] = v % 3 === 0 ? 1 : v % 3 === 1 ? 0.5 : 0.2; return out; });
  const tied = swayField(source, parts, owned)!;
  let some = 0;
  for (let v = 0; v < share.length; v++) {
    if (v % 3 !== 2) assert.equal(tied.attribute[0]![v], 0, `physics carries ${owned[0]![v]}`);
    else if (share[v] > 0) { assert.ok(tied.attribute[0]![v] <= share[v] && tied.attribute[0]![v] > 0); some++; }
  }
  assert.ok(some > 10);
  assert.equal(swayField(source, { ...parts, loose: { part: [{ ...parts.loose.part![0], kind: 'skirt' as const }], sure: 1, why: '' } }, none), null, 'a skirt is not hair, and not moved by this tool');
});

test('off installs nothing and stays exactly zero; on, only what draws hair; a turned head: the tips late and back; off again: as before', () => {
  for (const fps of [60, 30]) {
    for (const knobs of [null, swayKnobs(t => { t.sway.enabled = false; t.grab.enabled = true; }), swayKnobs(t => { t.enabled = false; })]) {
      const h = harness('mmd', fps, knobs);
      for (let i = 0; i < fps; i++) { h.model.head.rotation.y = Math.sin(i / 5); h.frame(); }
      assert.ok(!hooked(h.model).some(Boolean) && h.layer.state().showing === false);
      for (const name of ['Lin', 'Rot'] as const) assert.equal(h.vec(name).length(), 0, name);
    }
    const h = harness('mmd', fps), keys = h.model.meshes.flatMap(mesh => list(mesh.material)).map(m => m.customProgramCacheKey()), attributes = h.model.meshes.map(mesh => Object.keys(mesh.geometry.attributes).sort());
    h.model.head.rotation.y = 0; for (let i = 0; i < fps; i++) h.frame();
    assert.ok(!hooked(h.model).some(Boolean), 'a head that stays still shows nothing, so nothing is installed');
    let behind = 0, after = 0, step = 0, peak = 0, last = new Vector3();
    for (let i = 1; i <= 4 * fps; i++) {
      const t = i / fps;
      const u = Math.min(1, t / 0.6);
      h.model.head.rotation.y = 0.5 * u * u * u * (u * (u * 6 - 15) + 10); // a turn that starts and ends gently, as hers do
      h.frame();
      const now = h.vec('Rot').clone();
      if (t <= 0.6) behind = Math.min(behind, now.y);
      if (t > 3.5) after = Math.max(after, now.length());
      step = Math.max(step, now.distanceTo(last)); peak = Math.max(peak, now.length()); last = now;
    }
    assert.ok(behind < -1e-4, `late, and the other way: ${behind}`); assert.equal(after, 0, 'back, exactly');
    assert.equal(h.layer.state().showing, false, 'and gone again');
    assert.ok(!hooked(h.model).some(Boolean), 'her materials are as before');
    assert.deepEqual(h.model.meshes.flatMap(mesh => list(mesh.material)).map(m => m.customProgramCacheKey()), keys);
    assert.deepEqual(h.model.meshes.map(mesh => Object.keys(mesh.geometry.attributes).sort()), attributes);
    assert.ok(step < 0.3 * peak, `nothing jumps: a step of ${step} in a swing of ${peak}`);
  }
  // While it shows, only the material that draws hair is patched (hair is a small part of her), and the outline's would be.
  const h = harness('mmd', 60);
  for (let i = 1; i <= 20; i++) { h.model.head.rotation.y = 0.02 * i; h.frame(); }
  assert.deepEqual(h.model.meshes[0].material instanceof Array ? h.model.meshes[0].material.map(m => Object.hasOwn(m, 'onBeforeCompile')) : [], [false, true]);
  const v = harness('vrm', 60);
  for (let i = 1; i <= 20; i++) { v.model.head.rotation.y = 0.02 * i; v.frame(); }
  assert.ok(hooked(v.model).some(Boolean), 'a VRM goes the same way');
});

test('the drawn vectors are the drive\'s times the layer\'s fade; the pivot is her head\'s joint in the world, whatever the root\'s scale', () => {
  for (const format of ['mmd', 'vrm'] as const) {
    const h = harness(format, 60);
    for (let i = 1; i <= 120; i++) { h.model.head.rotation.y = 0.4 * Math.sin(i / 9); h.model.head.position.x += 0.01; h.frame(); }
    const gain = h.layer.state().gain, shown = h.tool.drive.shown;
    assert.equal(gain, 1);
    assert.ok(h.vec('Lin').distanceTo(new Vector3(...shown.lin)) < 1e-12 && h.vec('Rot').distanceTo(new Vector3(...shown.rot)) < 1e-12);
    const joint = new Vector3(...h.tool.field.pivot).applyMatrix4((h.layer as unknown as { head: { now(): { toWorld: import('three').Matrix4 } } }).head.now().toWorld);
    assert.ok(h.vec('Pivot').distanceTo(joint) < 1e-9, format);
    assert.ok(h.vec('Pivot').distanceTo(new Vector3().setFromMatrixPosition(h.model.head.matrixWorld)) < 1e-6, 'the head bone\'s own place');
  }
});

for (const fps of [30, 144]) test(`${fps} fps: the same swing as at 60 for the same motion of her head (a path of straight runs)`, () => {
  const at = (rate: number) => {
    const h = harness('mmd', rate), out: number[][] = [];
    for (let i = 0; i < rate / 2; i++) h.frame(); // she is on and still for half a second first (the first frame ever has nothing to compare with)
    for (let i = 1; i <= 3 * rate; i++) {
      const t = i / rate;
      h.model.head.rotation.y = 0.9 * Math.min(t, 1); h.model.head.position.x = 0.3 * Math.min(t, 1);
      h.frame();
      if (Math.abs(t - 0.5) < 1e-9 || Math.abs(t - 1) < 1e-9 || Math.abs(t - 1.5) < 1e-9) out.push([...h.vec('Lin').toArray(), ...h.vec('Rot').toArray()]);
    }
    return out;
  };
  const one = at(60), other = at(fps);
  assert.equal(other.length, 3);
  other.forEach((row, i) => row.forEach((x, k) => assert.ok(Math.abs(x - one[i][k]) < 1e-6, `${i} ${k}: ${x} against ${one[i][k]}`)));
  assert.ok(one.some(row => row.some(x => Math.abs(x) > 1e-4)), 'and it is something');
});

test('a hard cut, a pause, a teleport, hidden: nothing is owed; the guard\'s reset clears it', () => {
  const h = harness('mmd', 60);
  for (let i = 0; i < 90; i++) { h.model.head.rotation.y = Math.sin(i / 6) * 0.5; h.frame({ resetSerial: 1 }); }
  assert.ok(h.vec('Rot').length() > 1e-4);
  h.model.head.rotation.y = 2; h.frame({ resetSerial: 2 });
  assert.equal(h.vec('Rot').length() + h.vec('Lin').length(), 0, 'the guard reset her');
  h.model.head.rotation.y = -2; h.frame({ resetSerial: 2 }, 3);
  assert.equal(h.vec('Rot').length() + h.vec('Lin').length(), 0, 'a pause');
  h.model.head.rotation.y = 2; h.frame({ resetSerial: 2 });
  assert.equal(h.vec('Rot').length(), 0, 'a turn faster than any motion is a cut');
  h.layer.hide();
  assert.ok(!hooked(h.model).some(Boolean));
});

// 12-04 (Codex C-459): the layer looked for a teleport at the model's origin as her head carries it. Under a head that only turns that place
// swings fast (this model's head is 5 head widths up, a real one's about 8), so a quick nod was cut like a teleport, at its fastest.
test('a quick nod is motion, not a teleport: the swing it makes is never dropped; a head that jumps is still cut', () => {
  for (const format of ['mmd', 'vrm'] as const) {
    const h = harness(format, 60), peak = 14, hz = 2.5, reach = peak / (2 * Math.PI * hz); // 14 rad/s: under the tools' own 20, and 70 head widths a second down at the origin
    let dropped = 0, most = 0;
    for (let i = 0; i < 120; i++) {
      h.model.head.rotation.x = reach * Math.sin(2 * Math.PI * hz * i / 60);
      h.frame({ resetSerial: 1 });
      const swing = h.vec('Rot').length();
      most = Math.max(most, swing);
      if (i > 30 && swing === 0) dropped++; // a cut leaves exactly nothing; a swing passing through its middle does not
    }
    assert.equal(dropped, 0, `${format}: the swing was cut in ${dropped} frames of a nod`);
    assert.ok(most > 1e-3, `${format}: and it is a swing (${most})`);
    h.model.head.position.x += 30; h.frame({ resetSerial: 1 });
    assert.equal(h.vec('Rot').length() + h.vec('Lin').length(), 0, `${format}: 15 head widths in one frame is a teleport`);
  }
});

// 12-04 (Codex C-458): cutting the tools alone left the last swing in the shader, on a patch that stayed installed, while the matrix stayed unreadable.
test('a head that cannot be read (a matrix that is not finite, or flat): nothing of the layer is drawn until it can be; then it starts from nothing', () => {
  for (const broken of [[NaN, 1, 1], [0, 1, 1]] as const) {
    const h = harness('mmd', 60);
    for (let i = 0; i < 90; i++) { h.model.head.rotation.y = Math.sin(i / 6) * 0.5; h.frame(); }
    assert.ok(h.vec('Rot').length() > 1e-4 && hooked(h.model).some(Boolean), 'swinging, and installed');
    h.model.head.scale.set(broken[0], broken[1], broken[2]);
    for (let i = 0; i < 3; i++) {
      h.frame();
      assert.ok(!hooked(h.model).some(Boolean), `${broken}: her materials are her own again`);
      assert.equal(h.layer.state().showing, false);
    }
    h.model.head.scale.set(1, 1, 1); h.frame();
    assert.equal(h.vec('Rot').length() + h.vec('Lin').length(), 0, `${broken}: readable again, and nothing of the old swing is owed`);
    for (let i = 0; i < 30; i++) { h.model.head.rotation.y += 0.03; h.frame(); }
    assert.ok(h.vec('Rot').length() > 1e-4 && hooked(h.model).some(Boolean), 'and it swings again when she turns');
  }
});

test('through the layer: only when on, once at a time; her figure is asked for two head turns, and the hair shows them', () => {
  const off = harness('mmd', 60, swayKnobs(t => { t.sway.enabled = false; t.grab.enabled = true; }));
  off.frame(); assert.equal(off.layer.tryOut('sway'), false);
  const h = harness('mmd', 60);
  for (let i = 0; i < 60; i++) h.frame();
  assert.equal(h.layer.trialTurn, 0);
  assert.equal(h.layer.tryOut('sway'), true); assert.equal(h.layer.tryOut('sway'), false, 'not again while it plays');
  let turn = 0;
  for (let i = 0; i < 60 * (TRIAL_SECONDS + 0.2); i++) { h.frame(); turn = Math.max(turn, Math.abs(h.layer.trialTurn)); }
  assert.ok(turn > 0.15);
  assert.equal(h.layer.trialTurn, 0); assert.equal(h.layer.tryOut('sway'), true, 'and again');
});

test('the shader text is the formula, in the small limit\'s tier with the box; with the sway absent every other tool\'s text is the same', () => {
  const model = haired('mmd'), layer = new SoftLayer(model.context), without = new SoftLayer(model.context, TOOLS.filter(kind => kind !== SWAY_KIND));
  assert.ok(layer.tools.some(tool => tool.name === 'sway') && !without.tools.some(tool => tool.name === 'sway'));
  const tool = layer.tools.find(t => t.name === 'sway')!, text = injectDeform(ShaderLib.phong.vertexShader, layer.tools)!, plain = injectDeform(ShaderLib.phong.vertexShader, without.tools)!;
  const order = ['cross(shDeformBoxTurn, shDeformBoxQ)', 'cross(shDeformSwayRot, shDeformSwayAt - shDeformSwayPivot)', 'shDeformCap.z * tanh(', 'shDeformActed * tanh(', 'length(shDeformSum)'].map(s => text.indexOf(s));
  assert.ok(order.every(p => p > 0), order.join(', ')); assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(tool.tier, 'always'); assert.ok(ALWAYS_LIMIT === 0.03);
  assert.equal((tool.body.match(/shDeformMove \+=/g) ?? []).length, 1);
  assert.ok(tool.body.includes('shDeformBase'));
  const own = `attribute float shDeformSway;\n${tool.declare}\n`, block = `\n    {\n${tool.body}\n    }`;
  assert.ok(text.includes(own) && text.includes(block));
  const stripped = text.replace(own, '').replace(block, ''), at = [...stripped].findIndex((c, i) => c !== plain[i]);
  assert.equal(stripped, plain, `the sway is one declaration and one block; nothing else of the shader changed (first difference at ${at}: ${JSON.stringify(stripped.slice(at - 40, at + 40))} against ${JSON.stringify(plain.slice(at - 40, at + 40))})`);
  // The formula, in numbers.
  assert.deepEqual(swayMove(1, [0.1, 0, 0], [0, 0, 0], [3, 4, 5]).map(x => x + 0), [0.1, 0, 0]);
  assert.deepEqual(swayMove(0, [1, 1, 1], [1, 1, 1], [1, 2, 3]).map(x => x + 0), [0, 0, 0]);
  const m = swayMove(0.5, [0, 0.2, 0], [0, 0, 1], [1, 0, 0]);
  assert.ok(Math.abs(m[0]) < 1e-12 && Math.abs(m[1] - 0.5 * (0.2 + 1)) < 1e-12 && Math.abs(m[2]) < 1e-12, m.join());
});

test('with the box on too, the two stay in one small limit: each alone is under it, and the shader holds their sum to it', () => {
  const h = harness('mmd', 60, swayKnobs(t => { t.box = { ...t.box, enabled: true, amount: 1 }; }));
  const cap = ALWAYS_LIMIT * h.model.context.parts.head.part!.frame.size;
  for (let i = 1; i <= 240; i++) { h.model.head.rotation.y = 1.2 * Math.sin(i / 7); h.model.head.position.x = 0.5 * Math.sin(i / 5); h.frame({ breath: 1 }); }
  const box = h.layer.tools.find(t => t.name === 'box')!;
  assert.ok((box.uniforms.shDeformBoxTurn.value as Vector3).length() > 1e-4 && h.vec('Rot').length() > 1e-4, 'both are moving');
  const field = h.tool.field, rest = h.model.context.source.meshes[0].rest;
  const joint = h.vec('Pivot'), lin = h.vec('Lin'), rot = h.vec('Rot'), scale = 1;
  let worst = 0;
  for (let v = 0; v < field.attribute[0]!.length; v++) {
    const share = field.attribute[0]![v];
    if (!(share > 0)) continue;
    const arm = new Vector3(rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]).multiplyScalar(scale).sub(joint);
    worst = Math.max(worst, size(swayMove(share, lin.toArray(), rot.toArray(), arm.toArray())));
  }
  assert.ok(worst <= cap, `${worst} against ${cap}`);
});

test('the soft settings: off by default; the amount and the drift are bounded; a drift of 0 is a drift of 0; one model\'s tuning scales them', () => {
  assert.equal(defaultDeformSettings().tools.sway.enabled, false);
  assert.equal(defaultDeformKnobs().sway.enabled, false);
  assert.ok(TOOLS.some(kind => kind.name === 'sway'));
  const knobs = resolveDeform(normalizeDeformSettings({ enabled: true, softness: 1, tools: { sway: { enabled: true, amount: 1, rebound: 1 } } }));
  assert.ok(knobs.sway.enabled && knobs.sway.amount === 1 && knobs.sway.follow.hz <= 4, 'bounded once more whatever the softness');
  const tuning = defaultDeformTuning(); tuning.sway.driftScale = 0;
  assert.equal(resolveDeform(normalizeDeformSettings({ enabled: true, tools: { sway: { enabled: true } } }), tuning).sway.drift, 0);
  assert.ok(resolveDeform(normalizeDeformSettings({ enabled: true, tools: { sway: { enabled: true } } })).sway.drift > 0);
  assert.equal(SWAY_KIND.missing({ ...haired('mmd').context, parts: { ...haired('mmd').context.parts, head: { part: null, sure: 0, why: '' } } }), 'no-head');
  const bare = haired('vrm');
  assert.equal(SWAY_KIND.missing(bare.context), null, 'hair no physics bone carries');
  assert.equal(SWAY_KIND.missing(haired('vrm', { physics: true }).context), 'no-loose-hair', 'every point carried by physics: the grey row says so');
  const fixed = { ...bare.context, parts: { ...bare.context.parts, loose: { part: null, sure: 0 as const, why: 'none' } } };
  assert.equal(SWAY_KIND.missing(fixed), 'no-loose-hair');
  assert.equal(new SoftLayer(fixed).state().status.find(s => s.tool === 'sway')!.reason, 'no-loose-hair');
});

// The earlier hard-cut case started the fast turn with a spring already cleared by a pause.
function turnTrace(format: 'mmd' | 'vrm', fps: number, scene: 'cut' | 'jump' | 'stop' | 'pause') {
  const h = harness(format, fps);
  const out: { moved: number; spin: number; dx: number }[] = [];
  const record = () => out.push({ moved: h.tool.state().moved, spin: h.vec('Rot').z, dx: h.vec('Lin').x });
  for (let i = 0; i <= fps / 2; i++) {
    h.model.head.rotation.z = i * 2 / fps;
    h.frame();
  }
  record();
  if (scene !== 'stop') h.model.head.rotation.z += 2.2;
  if (scene === 'jump') h.model.head.position.x += h.model.context.parts.head.part!.frame.size / 8;
  h.frame({}, scene === 'pause' ? .4 : 1 / fps);
  record();
  for (let i = 0; i < fps * 2; i++) { h.frame(); record(); }
  return out;
}

for (const format of ['mmd', 'vrm'] as const) {
  test(format + ' fast turn clears an already moving strand, including a simultaneous translation', () => {
    for (const fps of [10, 20, 60]) for (const scene of ['cut', 'jump'] as const) {
      const samples = turnTrace(format, fps, scene);
      assert.ok(samples[0].moved > .001);
      assert.equal(Math.max(...samples.slice(1).map(v => v.moved)), 0);
    }
  });
  test(format + ' normal settling and long pauses stay unchanged', () => {
    for (const fps of [10, 20, 60]) for (const scene of ['stop', 'pause'] as const) {
      const samples = turnTrace(format, fps, scene);
      if (scene === 'stop') assert.ok(samples[1].moved > 0);
      else assert.equal(samples[1].moved, 0);
      assert.ok(samples.at(-1)!.moved < .0001);
      assert.ok(samples.every(s => s.moved <= ALWAYS_LIMIT));
    }
  });
}

test('skirt and cloth stay outside automatic hair sway', () => {
  const { source, parts } = haired('mmd').context;
  for (const kind of ['skirt', 'cloth'] as const) {
    const loose = { ...parts.loose, part: parts.loose.part!.map(piece => ({ ...piece, kind })) };
    assert.equal(swayField(source, { ...parts, loose }, source.meshes.map(() => null)), null);
  }
});

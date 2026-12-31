// DeepSeek c600 #1 (docs/claude/2026-12-15-arm-finger-root-mouth-cover.md, section C): you take her hand while it is in a V sign and let go
// a frame later, with one zero-length frame in between. The handoff counted a zero-length frame as its last interval, so it stopped being
// "ready" while the takeover's offset still ran; the let-go then failed to begin its own handoff, the arm layer did not notice, and the old
// offset (measured against the hold) went on over the pose underneath: the wrist jumped 3.5 units (about 28 cm) in one frame. Now a frame
// that takes no time (0, NaN, negative) is the same instant drawn again (history and readiness unchanged, a carry waits for a frame that
// moves), a very long one counts as the springs count it (at most MAX_FRAME_DELTA), a failed begin leaves nothing running, and a let-go
// with nothing to carry on from eases the hand out by its weight. Synthetic standard-skeleton body (neutral MMD names), real ArmReach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Quaternion, SphereGeometry, Vector3, type SkinnedMesh } from 'three';
import { standardMesh } from '../src/unbound/model/standard-skeleton';
import { ArmReach, type HandTarget } from '../src/unbound/arm-reach';
import { HandHandoff } from '../src/unbound/arm-handoff';
import { substeps } from '../src/unbound/dynamics';

const AIM = { upper: { x: -0.3, y: -0.7, z: 0.4 }, fore: { x: -0.1, y: 0.2, z: 1 }, hand: { x: 0, y: 0.1, z: 1 }, palm: { x: 0.9, y: -0.3, z: 0 } };

function body(): { mesh: SkinnedMesh; wrist: Bone } {
  const specs: Parameters<typeof standardMesh>[0][number][] = [];
  const bone = (name: string, parent: number, x: number, y: number, z = 0) => {
    specs.push({ name, slot: null, finger: null, parent, position: new Vector3(x, y, z) } as never);
    return specs.length - 1;
  };
  bone('上半身', -1, 0, 13); bone('頭', 0, 0, 16); // ui-zh-ok: MMD bone names
  for (const [side, d] of [['左', 1], ['右', -1]] as const) { // ui-zh-ok: MMD bone names
    const upper = bone(`${side}腕`, 0, 1.65 * d, 14);
    const elbow = bone(`${side}ひじ`, upper, 4 * d, 12.5);
    const wrist = bone(`${side}手首`, elbow, 6 * d, 11);
    ['人', '中', '薬', '小'].forEach((finger, i) => { // ui-zh-ok: MMD bone names
      let parent = wrist;
      ['１', '２', '３'].forEach((n, j) => { parent = bone(`${side}${finger}指${n}`, parent, (6.6 + 0.23 * j) * d, 10.55 - 0.14 * j, (i - 1.5) * 0.19); });
    });
  }
  const mesh = standardMesh(specs, []);
  const geometry = new SphereGeometry(1, 24, 16).translate(0, 16, 0);
  const skin = Array.from({ length: geometry.attributes.position.count }, () => [1, 0, 0, 0]).flat();
  for (const key of ['skinIndex', 'skinWeight']) geometry.setAttribute(key, new Float32BufferAttribute(skin, 4));
  mesh.geometry = geometry; mesh.updateMatrixWorld(true);
  return { mesh, wrist: mesh.skeleton.bones.find(b => b.name === '右手首')! }; // ui-zh-ok: MMD bone name
}

/**
 * A V sign until frame 55, her hand held on 55 and 56, let go from 57; `odd` frames get `dt` instead of 1/60 (handed to the reach as the
 * frame loop hands it: advance per sub-step, apply with the frame's time). The largest one-frame wrist step from the takeover on (units).
 */
function run(odd: Record<number, number> = {}, fps = 60): { worst: number; finite: boolean } {
  const { mesh, wrist } = body(), reach = new ArmReach(mesh), path: Vector3[] = [];
  const at = (f60: number) => Math.round(f60 * fps / 60);
  try {
    for (let f = 0; f <= at(120); f++) {
      const right: HandTarget | null = f < at(55) ? { pose: 'vsign', weight: 1, wave: 0 }
        : f < at(57) ? { pose: 'aim', hold: true, held: true, weight: 1, wave: 0, aim: AIM } as HandTarget : null;
      reach.set({ left: null, right });
      const { h, count } = substeps(f in odd ? odd[f] : 1 / fps);
      for (let i = 0; i < count; i++) reach.advance(h);
      const saved = new Map<Bone, Quaternion>();
      mesh.updateMatrixWorld(true);
      if (reach.active) reach.apply(bone => { if (!saved.has(bone)) saved.set(bone, bone.quaternion.clone()); });
      mesh.updateMatrixWorld(true);
      path.push(wrist.getWorldPosition(new Vector3()));
      for (const [bone, q] of saved) bone.quaternion.copy(q);
    }
  } finally { mesh.geometry.dispose(); mesh.skeleton.dispose(); }
  let worst = 0;
  for (let f = at(55); f < path.length; f++) worst = Math.max(worst, path[f].distanceTo(path[f - 1]));
  return { worst, finite: path.every(p => Number.isFinite(p.x + p.y + p.z)) };
}

test('c600 #1: a zero-length frame just before letting go does not throw the hand down in one frame (60 and 30 fps)', () => {
  for (const fps of [60, 30]) {
    const zero = Math.round(56 * fps / 60), plain = run({}, fps), withZero = run({ [zero]: 0 }, fps);
    assert.ok(plain.worst < 1, `@${fps}: the ordinary path steps smoothly (${plain.worst.toFixed(3)} units)`);
    assert.ok(withZero.worst < plain.worst * 1.5 + 0.05, `@${fps}: the hand jumped ${withZero.worst.toFixed(3)} units in one frame (ordinary path ${plain.worst.toFixed(3)})`);
  }
});

test('c600 #1: every dt edge around the takeover and the let-go: 0 twice, NaN, negative, very large', () => {
  const plain = run();
  const cases: [string, Record<number, number>][] = [
    ['0 on the takeover', { 55: 0 }], ['0 twice', { 55: 0, 56: 0 }], ['0 on the let-go', { 57: 0 }], ['0 three times', { 56: 0, 57: 0, 58: 0 }],
    ['NaN', { 56: Number.NaN }], ['NaN on the let-go', { 57: Number.NaN }], ['negative', { 56: -0.02 }], ['very large', { 56: 5 }], ['infinite', { 57: Infinity }],
  ];
  for (const [name, odd] of cases) {
    const r = run(odd);
    assert.ok(r.finite, `${name}: every frame drawn with finite numbers`);
    assert.ok(r.worst < Math.max(1, plain.worst * 2), `${name}: the largest one-frame step is ${r.worst.toFixed(3)} units (ordinary path ${plain.worst.toFixed(3)})`);
  }
});

test('c600 #1: the handoff itself: a frame that takes no time leaves it ready; a begin that cannot start changes nothing', () => {
  const bone = new Bone(), handoff = new HandHandoff([bone], bone, 0.01);
  handoff.frame(1 / 60, () => {}); handoff.frame(1 / 60, () => {});
  assert.equal(handoff.ready, true);
  handoff.frame(0, () => {}); handoff.frame(Number.NaN, () => {}); handoff.frame(-1, () => {});
  assert.equal(handoff.ready, true, 'still ready after frames that took no time');
  assert.equal(handoff.begin(), true);
  bone.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 0.3);
  const phase = () => (handoff as unknown as { phase: string | null }).phase;
  handoff.frame(0, () => {});
  assert.equal(phase(), 'carry', 'a zero-length frame does not advance the carry');
  for (let i = 0; i < 3; i++) handoff.frame(1 / 60, () => {});
  assert.equal(phase(), 'decay');
  handoff.frame(Number.NaN, () => {});
  assert.ok(Number.isFinite(bone.quaternion.w) && handoff.running, 'a NaN frame while the offset decays: finite, still decaying');
  handoff.frame(1e9, () => {});
  assert.ok(Number.isFinite(bone.quaternion.w), 'a huge frame: finite');
  const fresh = new Bone(), never = new HandHandoff([fresh], fresh, 0.01);
  assert.equal(never.begin(), false, 'no drawn frames: no handoff');
  assert.equal(never.running, false);
  // One that cannot begin while another runs (forced here: no frame order leaves it unready any more) changes nothing: the running one goes on.
  const forced = handoff as unknown as { recorded: number; accel: number };
  forced.recorded = 0;
  const budget = forced.accel;
  assert.equal(handoff.begin(true, budget * 3), false);
  assert.ok(handoff.running && forced.accel === budget, 'a failed begin leaves the running handoff as it was');
});

test('c600 #1: a let-go whose handoff cannot begin eases the hand out instead of dropping it (forced: the history made unusable)', () => {
  const { mesh, wrist } = body(), reach = new ArmReach(mesh), path: Vector3[] = [];
  try {
    for (let f = 0; f <= 90; f++) {
      const right: HandTarget | null = f < 55 ? { pose: 'vsign', weight: 1, wave: 0 } : f < 57 ? { pose: 'aim', hold: true, held: true, weight: 1, wave: 0, aim: AIM } as HandTarget : null;
      reach.set({ left: null, right });
      if (f === 57) for (const side of (reach as unknown as { sides: { handoff: { recorded: number } }[] }).sides) side.handoff.recorded = 0;
      const { h, count } = substeps(1 / 60);
      for (let i = 0; i < count; i++) reach.advance(h);
      const saved = new Map<Bone, Quaternion>();
      mesh.updateMatrixWorld(true);
      if (reach.active) reach.apply(bone => { if (!saved.has(bone)) saved.set(bone, bone.quaternion.clone()); });
      mesh.updateMatrixWorld(true);
      path.push(wrist.getWorldPosition(new Vector3()));
      for (const [bone, q] of saved) bone.quaternion.copy(q);
    }
  } finally { mesh.geometry.dispose(); mesh.skeleton.dispose(); }
  let worst = 0;
  for (let f = 56; f < path.length; f++) worst = Math.max(worst, path[f].distanceTo(path[f - 1]));
  assert.ok(worst < 1, `the hand eased out (largest step ${worst.toFixed(3)} units)`);
});

test('c600 #1: a zero-length frame keeps the hand\'s own turn rate (the takeover carries it on as it moved)', () => {
  const bone = new Bone(), handoff = new HandHandoff([bone], bone, 0.01), z = new Vector3(0, 0, 1);
  for (const angle of [0, 0.1, 0.2]) { bone.quaternion.setFromAxisAngle(z, angle); handoff.frame(1 / 60, () => {}); }
  handoff.frame(0, () => {}); // the same instant drawn again
  assert.equal(handoff.begin(), true);
  bone.quaternion.identity(); // the new target
  handoff.frame(1 / 60, () => {});
  const angle = 2 * Math.atan2(bone.quaternion.z, bone.quaternion.w);
  assert.ok(Math.abs(angle - 0.3) < 1e-6, `the hand goes on turning 0.1 rad a frame (drawn at ${angle.toFixed(3)} rad)`);
});

// Which way her face points (docs/claude/2026-12-06-i284-vrm-model-profile.md, "脸朝哪边"): the blush probe and the pinch's fallback cheeks once
// decided "forward" by "her eyes are in front of the head bone's origin". On a head whose pivot is about as deep as her eyes, or whose own
// axes are turned, that guess flips: the cheeks face backwards, the pinch's screening throws both away (cheeks: []), and the painted blush
// is drawn the wrong way round. Now the sign comes from the model's own frame (src/stage/face-frame.ts): she faces her root's +Z, her
// screen-left at -X, whatever the head bone's local axes are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Object3D, PerspectiveCamera, ShaderMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, UniformsUtils, Vector3 } from 'three';
import { MMDToonShader } from 'three/examples/jsm/shaders/MMDToonShader.js';
import { probeBlushAnchors } from '../src/stage/procedural-blush';
import { WindowBlush, type BlushSurface } from '../src/unbound/window-mode/window-blush';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { StandardBody } from '../src/unbound/model/standard-body';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { projectCheekRegions } from '../src/mood/cheek-pinch-region';
import type { BlushAnchors } from '../src/stage';
import { inertTextures } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { turnHead } from './helpers/turned-head-vrm';

/** Her head's pivot forward by this much (metres): her eyes are 0.05 m in front of the unmoved pivot, so 0.05 puts the pivot at eye depth. */
const DEPTHS = [0, 0.02, 0.05, 0.08, 0.2];

async function measure(bytes: Uint8Array) {
  const standard = StandardBody.of(await parseVrmModel(bytes, { textureLoader: inertTextures, relaxArms: false }));
  const measured = measureWindowModel(standard.mesh, standard, false, null, null);
  measured.painter?.build(null, true);
  return { standard, measured };
}

/** From a camera in front of her (+Z, looking back at her), what the pinch can reach. */
function regionsFrom(anchors: BlushAnchors, standard: StandardBody) {
  const camera = new PerspectiveCamera(30, 1, 0.05, 20);
  standard.head!.updateWorldMatrix(true, false); // the stage is not in metres: the camera stands as far in front of her head as a window's does
  camera.position.copy(new Vector3().setFromMatrixPosition(standard.head!.matrixWorld)).add(new Vector3(0, 0, 10)); camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
  return projectCheekRegions(anchors, standard.head!, camera, 400, 400, 400);
}

/** The anchors' left normal and forward, in the world. */
function worldDirections(anchors: BlushAnchors, standard: StandardBody) {
  standard.head!.updateWorldMatrix(true, false);
  const turn = (tuple: readonly number[]) => new Vector3(...tuple).transformDirection(standard.head!.matrixWorld);
  return { normal: turn(anchors.leftNormal), forward: turn(anchors.forward), right: turn(anchors.right) };
}

for (const depth of DEPTHS) {
  test(`face forward · a head turned 180 degrees about Y, its pivot ${depth} m forward: both cheek sets face her front, the pinch reaches both, left is on the screen's left`, async () => {
    const { standard, measured } = await measure(turnHead(syntheticVrm({ face: 'full', body: 'full' }), depth));
    try {
      const probe = measured.painter?.cheeks ?? null, fallback = measured.profile?.cheekAnchors ?? null;
      assert.ok(probe, 'the blush probe found her face'); assert.ok(fallback, 'the check-up has fallback cheeks');
      for (const [name, anchors] of [['probe', probe], ['fallback', fallback]] as const) {
        const { normal, forward, right } = worldDirections(anchors, standard);
        assert.ok(normal.z > 0.25, `${name}: the left cheek's normal ${JSON.stringify(normal.toArray().map(n => +n.toFixed(2)))} faces the front camera`);
        assert.ok(forward.z > 0.9, `${name}: forward ${JSON.stringify(forward.toArray().map(n => +n.toFixed(2)))} is her +Z`);
        assert.ok(right.x > 0.9, `${name}: right ${JSON.stringify(right.toArray().map(n => +n.toFixed(2)))} is her +X`);
        const regions = regionsFrom(anchors, standard);
        assert.equal(regions.length, 2, `${name}: the pinch reaches both cheeks from the front`);
        const left = regions.find(region => region.side === 'left')!, rightSide = regions.find(region => region.side === 'right')!;
        assert.ok(left.x < rightSide.x, `${name}: 'left' (${left.x.toFixed(0)}) is the screen's left of 'right' (${rightSide.x.toFixed(0)}), as on the bundled models`);
      }
    } finally { standard.dispose(); measured.painter?.dispose(); }
  });
}

for (const depth of [0, 0.2]) {
  test(`face forward · the VRM painter's own fallback cheeks (no face the probe can use), head turned, pivot ${depth} m forward: they face her front too`, async () => {
    const { standard, measured } = await measure(turnHead(syntheticVrm(), depth)); // the few-triangle face: the probe finds no cheek surface
    try {
      const cheeks = measured.painter?.cheeks ?? null;
      assert.ok(cheeks, 'the painter keeps the check-up cheeks for the pinch'); assert.equal(cheeks.eyeReference, 'model-profile', 'they are the fallback of the painter, not a probe');
      const { forward, right } = worldDirections(cheeks, standard);
      assert.ok(forward.z > 0.5 && right.x > 0.9, `forward ${JSON.stringify(forward.toArray().map(n => +n.toFixed(2)))} right ${JSON.stringify(right.toArray().map(n => +n.toFixed(2)))}`);
      assert.equal(regionsFrom(cheeks, standard).length, 2, 'the pinch reaches both cheeks from the front');
    } finally { standard.dispose(); measured.painter?.dispose(); }
  });
}

test('face forward · a head with its own axes as authored is unchanged (the turned and the untouched model give the same cheeks in the world)', async () => {
  const plain = await measure(syntheticVrm({ face: 'full', body: 'full' }));
  const turned = await measure(turnHead(syntheticVrm({ face: 'full', body: 'full' }), 0.05));
  try {
    const world = (anchors: BlushAnchors, standard: StandardBody, side: 'leftCheek' | 'rightCheek') => {
      standard.head!.updateWorldMatrix(true, false);
      return new Vector3(...anchors[side]).applyMatrix4(standard.head!.matrixWorld);
    };
    for (const set of ['painter', 'profile'] as const) for (const side of ['leftCheek', 'rightCheek'] as const) {
      const a = set === 'painter' ? plain.measured.painter!.cheeks! : plain.measured.profile!.cheekAnchors!;
      const b = set === 'painter' ? turned.measured.painter!.cheeks! : turned.measured.profile!.cheekAnchors!;
      assert.ok(world(a, plain.standard, side).distanceTo(world(b, turned.standard, side)) < 1e-3, `${set} ${side} is in the same place in the world`);
    }
  } finally { plain.standard.dispose(); turned.standard.dispose(); plain.measured.painter?.dispose(); turned.measured.painter?.dispose(); }
});

test('face forward · a VRM 0.x with a full face: the probe (its face primitives sit in a node turned half a circle) still faces her front, left on the screen\'s left', async () => {
  const { standard, measured } = await measure(syntheticVrm({ version: '0.x', face: 'full', body: 'full' }));
  try {
    const probe = measured.painter?.cheeks ?? null;
    assert.ok(probe && probe.eyeReference !== 'model-profile', 'the blush probe measured her face');
    const { normal, forward, right } = worldDirections(probe, standard);
    assert.ok(normal.z > 0.25 && forward.z > 0.9 && right.x > 0.9, `normal ${JSON.stringify(normal.toArray().map(n => +n.toFixed(2)))} forward ${JSON.stringify(forward.toArray().map(n => +n.toFixed(2)))}`);
    const regions = regionsFrom(probe, standard);
    assert.equal(regions.length, 2);
    assert.ok(regions.find(region => region.side === 'left')!.x < regions.find(region => region.side === 'right')!.x);
  } finally { standard.dispose(); measured.painter?.dispose(); }
});

test('face forward · a VRM 0.x (faces -Z in its file) and a VRM 1.0 give the same left and the same front', async () => {
  const one = await measure(syntheticVrm({ face: 'full', body: 'full' }));
  const old = await measure(syntheticVrm({ version: '0.x' }));
  try {
    for (const { standard, measured } of [one, old]) {
      const set = measured.profile?.cheekAnchors;
      if (!set) continue;
      const { forward, right } = worldDirections(set, standard);
      assert.ok(forward.z > 0.5 && right.x > 0.9, `forward ${JSON.stringify(forward.toArray().map(n => +n.toFixed(2)))} right ${JSON.stringify(right.toArray().map(n => +n.toFixed(2)))}`);
    }
  } finally { one.standard.dispose(); old.standard.dispose(); one.measured.painter?.dispose(); old.measured.painter?.dispose(); }
});


/** A small face (a bulging sheet facing +Z of its own mesh, eyes and mouth in front of the head bone) inside a group turned half a circle about Y. */
function turnedFace() {
  const geometry = new BufferGeometry(), positions: number[] = [], normals: number[] = [], indices: number[] = [], weights: number[] = [];
  for (let row = 0; row < 32; row++) for (let column = 0; column < 42; column++) {
    const x = column / 41 * 2.5 - 1.25, y = row / 31 * 1.9 - 0.5;
    positions.push(x, y, 1 - x * x * 0.08 - (y - 0.5) ** 2 * 0.03);
    normals.push(...new Vector3(x * 0.16, (y - 0.5) * 0.06, 1).normalize().toArray()); indices.push(0, 0, 0, 0); weights.push(1, 0, 0, 0);
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3)); geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(indices, 4)); geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4)); geometry.addGroup(0, positions.length / 3, 0);
  const material = new ShaderMaterial({ vertexShader: MMDToonShader.vertexShader, fragmentShader: MMDToonShader.fragmentShader, uniforms: UniformsUtils.clone(MMDToonShader.uniforms) });
  material.name = 'face-skin';
  const mesh = new SkinnedMesh(geometry, material), head = new Bone(), left = new Bone(), right = new Bone(); head.name = 'head'; left.name = 'l'; right.name = 'r';
  left.position.set(-0.5, 1, 1.1); right.position.set(0.5, 1, 1.1);
  head.add(left, right); mesh.add(head); mesh.bind(new Skeleton([head, left, right]));
  const outer = new Group(); outer.rotation.y = Math.PI; outer.add(mesh); outer.updateMatrixWorld(true);
  return { mesh, head, eyes: [left, right], outer };
}

test('face forward · the probe takes her front from the root it is given: a face turned in its group is found by the frame of that group, not by another', () => {
  const f = turnedFace();
  const own = probeBlushAnchors(f.mesh, f.head, f.eyes), turnedToo = probeBlushAnchors(f.mesh, f.head, f.eyes, undefined, {}, undefined, f.outer);
  assert.equal(own.supported, true, own.reason); assert.equal(turnedToo.supported, true, turnedToo.reason);
  const unturned = probeBlushAnchors(f.mesh, f.head, f.eyes, undefined, {}, undefined, new Object3D()); // a root that faces the other way: the sheet is her back
  assert.equal(unturned.supported, false, 'seen from a root that is turned the other way, there is no front surface');
});

test('face forward · a VRM painter passes its surface frame to the probe (the face primitives of a VRM 0.x sit in a turned node, her root does not)', () => {
  const f = turnedFace(), bones = [f.head, ...f.eyes];
  const surface = (frame: Object3D): BlushSurface => ({ bones, meshes: [f.mesh], prepare: () => { f.mesh.updateWorldMatrix(true, true); }, paintOn: () => null, frame, fallbackCheeks: null });
  const same = new WindowBlush(f.mesh, f.head, f.eyes, null, surface(f.outer)); same.build(null, false);
  assert.ok(same.cheeks, 'her frame is the turned group: the sheet is her front');
  const other = new WindowBlush(f.mesh, f.head, f.eyes, null, surface(new Object3D())); other.build(null, false);
  assert.equal(other.cheeks, null, 'her frame is unturned: the same sheet faces her back, no cheeks (the painter used that frame, not the own frame of the mesh)');
});

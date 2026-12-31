// The press-time hair check (src/stage/cheek-occlusion.ts, hair-alpha.ts), Codex C-520 T-770 round 5: it must be right, and a press must not
// do the work that made the first one slow (reading a picture, making per-vertex memory). The guards count work, never milliseconds:
// a loaded machine changes the clock, not what a press does.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, OrthographicCamera, Raycaster, Texture, Vector2, type SkinnedMesh } from 'three';
import { alphaStats, setAlphaReader } from '../src/stage/hair-alpha';
import { hairAtPress, hairPressStats, opaqueHairAt, warmHairPress } from '../src/stage/cheek-occlusion';
import { H, W, loadRig, pressGrid } from './helpers/hair-press-rig';

const camera = () => { const c = new OrthographicCamera(-1, 1, 1, -1, .1, 20); c.position.z = 5; c.updateMatrixWorld(); return c; };
/** A hair triangle over the middle of the picture, uv (0,0)-(1,1) across it, with a 4x4 picture whose alpha is given row by row from the top. */
function hairWithPicture(alphaRows: number[][]) {
  const image = { width: 4, height: 4 };
  const reads: number[] = [];
  setAlphaReader(() => { reads.push(1); return Uint8Array.from(alphaRows.flat()); });
  const geometry = new BufferGeometry(), material = new MeshBasicMaterial({ name: 'hair' });
  geometry.setAttribute('position', new Float32BufferAttribute([-.9, -.9, 0, .9, -.9, 0, 0, .9, 0], 3));
  geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, .5, 1], 2));
  const map = new Texture(image as never);
  map.flipY = false; // a glTF/ImageBitmap picture: row 0 is v = 0
  material.map = map;
  return { mesh: new Mesh(geometry, material), reads };
}
test.afterEach(() => setAlphaReader(null));

test('Hair texture: after the warm-up the press looks the alpha up from memory read once; a see-through texel under the press lets it through', async () => {
  const opaque = Array(4).fill(255), transparent = Array(4).fill(0);
  const full = hairWithPicture([opaque, opaque, opaque, opaque]);
  await warmHairPress([full.mesh]);
  assert.equal(hairAtPress(camera(), [full.mesh], 100, 100, 50, 50), true);
  assert.equal(hairAtPress(camera(), [full.mesh], 100, 100, 50, 52), true);
  assert.equal(full.reads.length, 1, 'the picture is read once, by the warm-up, and kept');
  const holes = hairWithPicture([transparent, transparent, transparent, transparent]);
  await warmHairPress([holes.mesh]);
  assert.equal(hairAtPress(camera(), [holes.mesh], 100, 100, 50, 50), false, 'a see-through texel does not cover her cheek');
});

test('Hair texture: a press before the warm-up reads nothing and lets the press through; after it, no press reads or makes anything', async () => {
  const opaque = Array(4).fill(255);
  const hair = hairWithPicture([opaque, opaque, opaque, opaque]);
  assert.equal(hairAtPress(camera(), [hair.mesh], 100, 100, 50, 50), false, 'picture not read yet: the press passes, as before the check existed');
  assert.equal(hair.reads.length, 0, 'a press never reads a picture');
  const before = alphaStats.reads;
  await warmHairPress([hair.mesh]);
  assert.equal(alphaStats.reads - before, 1, 'the warm-up reads the hair picture');
  const builds = hairPressStats.scratchBuilds;
  for (let i = 0; i < 6; i++) assert.equal(hairAtPress(camera(), [hair.mesh], 100, 100, 40 + i * 4, 50), true);
  assert.equal(hair.reads.length, 1, 'no press read the picture again');
  assert.equal(hairPressStats.scratchBuilds, builds, 'no press made per-vertex memory');
});

test('Hair texture: a picture that cannot be read, or is not loaded yet, never blocks a press', async () => {
  const pending = hairWithPicture([[255, 255, 255, 255]]);
  (pending.mesh.material as MeshBasicMaterial).map!.image = { width: 0, height: 0 };
  await warmHairPress([pending.mesh]);
  assert.equal(hairAtPress(camera(), [pending.mesh], 100, 100, 50, 50), false);
  const refused = hairWithPicture([]);
  setAlphaReader(() => null);
  await warmHairPress([refused.mesh]);
  assert.equal(hairAtPress(camera(), [refused.mesh], 100, 100, 50, 50), false);
});

test('Hair: a nearer face in front of the hair covers it (the press is on her face, not on the hair)', () => {
  const hair = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ name: 'hair' }));
  hair.geometry.setAttribute('position', new Float32BufferAttribute([-.9, -.9, 0, .9, -.9, 0, 0, .9, 0], 3));
  const face = new Mesh(hair.geometry, new MeshBasicMaterial({ name: 'face' }));
  face.position.z = .3; face.updateMatrixWorld();
  assert.equal(hairAtPress(camera(), [hair], 100, 100, 50, 50), true);
  assert.equal(hairAtPress(camera(), [hair, face], 100, 100, 50, 50), false);
  face.position.z = -.3; face.updateMatrixWorld(); // behind the hair: the hair covers
  assert.equal(hairAtPress(camera(), [hair, face], 100, 100, 50, 50), true);
});

// ---- the three bundled models (inert textures: the geometry and the skin are real) ---------------------------------------------------------------
for (const name of ['Gene', 'Mumi', 'One'] as const) {
  test(`${name}: the check agrees with Three's own nearest-hit ray on every press, and after the warm-up a press makes nothing`, async () => {
    const rig = await loadRig(name);
    for (const mesh of rig.meshes) for (const material of ([] as MeshBasicMaterial[]).concat(mesh.material as never)) if (/髪|hair/i.test(material.name)) material.map = null; // no pixels in a test: the geometry is what is compared
    await warmHairPress(rig.meshes);
    const builds = hairPressStats.scratchBuilds, reads = alphaStats.reads;
    const ray = new Raycaster();
    let blocked = 0, passed = 0;
    for (const yaw of [38, -38]) {
      const cam = rig.camera(yaw);
      for (const p of pressGrid()) {
        const got = hairAtPress(cam, rig.meshes, W, H, p.x, p.y);
        ray.setFromCamera(new Vector2(p.x / W * 2 - 1, 1 - p.y / H * 2), cam);
        const hit = ray.intersectObjects(rig.meshes, false)[0];
        const materials = hit && ([] as MeshBasicMaterial[]).concat((hit.object as SkinnedMesh).material as never);
        const material = hit && materials![materials!.length > 1 ? hit.face!.materialIndex : 0];
        const expected = !!material && /髪|hair/i.test(material.name) && opaqueHairAt(material, hit.uv);
        assert.equal(got, expected, `${name} ${yaw} at ${p.x.toFixed(0)},${p.y.toFixed(0)} (${material?.name ?? 'nothing'})`);
        if (got) blocked++; else passed++;
      }
    }
    assert.ok(blocked > 0 && passed > 0, `both kinds of press are on the grid (${blocked} on hair, ${passed} not)`);
    assert.equal(hairPressStats.scratchBuilds, builds, 'no press made per-vertex memory after the warm-up');
    assert.equal(alphaStats.reads, reads, 'no press read a picture after the warm-up');
  });
}

// ---- the window stage's part: prepares in the background after the model is up, answers with the camera as it is, fails open -------------------
import { Group } from 'three';
import { WindowPressHair } from '../src/unbound/window-mode/window-press-hair';

test('Window stage: after attach the hair picture is read in the background, the first press reads and makes nothing, and a failing check lets the press through', async () => {
  const opaque = Array(4).fill(255), hair = hairWithPicture([opaque, opaque, opaque, opaque]);
  const root = new Group(); root.add(hair.mesh); root.updateMatrixWorld(true);
  const view = { camera: camera(), width: 100, height: 100 };
  const press = new WindowPressHair();
  assert.equal(press.blocks(view, 50, 50), false, 'nothing attached: nothing blocks');
  const builds = hairPressStats.scratchBuilds;
  press.attach(root, () => true, () => view);
  assert.equal(hair.reads.length, 0, 'attach itself reads nothing: it is background work');
  await waitUntil(() => hair.reads.length > 0);
  await waitUntil(() => hairPressStats.scratchBuilds !== builds);
  assert.equal(hair.reads.length, 1);
  await new Promise(resolve => setTimeout(resolve, 200)); // the dry press, if it has not run yet
  const after = hairPressStats.scratchBuilds;
  assert.equal(press.blocks(view, 50, 50), true, 'a press on opaque hair is refused');
  assert.equal(hairPressStats.scratchBuilds, after);
  assert.equal(hair.reads.length, 1, 'the press read nothing');
  assert.equal(press.blocks({ ...view, get camera(): never { throw new Error('boom'); } } as never, 50, 50), false, 'a check that throws lets the press through');
  hair.mesh.visible = false;
  assert.equal(press.blocks(view, 50, 50), false, 'hair that is not shown blocks nothing');
  press.clear();
  assert.equal(press.blocks(view, 50, 50), false);
});

// ---- DeepSeek C-540 findings 1 and 3: a hidden window keeps its hair check; a picture that is ready late is read late ------------------------------
import { Scene } from 'three';
import { WindowStageTools } from '../src/unbound/window-mode/window-stage-tools';
import { until as waitUntil } from './helpers/until';

const settle = async (done: () => boolean, ms = 60_000) => { for (let waited = 0; !done() && waited < ms; waited += 20) await new Promise(resolve => setTimeout(resolve, 20)); };
const opaqueRows = () => { const o = Array(4).fill(255); return [o, o, o, o]; };

test('C-540 finding 1: hide then show: the hair check still stops a press on hair; only the model going clears it', async () => {
  const hair = hairWithPicture(opaqueRows());
  const root = new Group(); root.add(hair.mesh); root.updateMatrixWorld(true);
  const view = { camera: camera(), width: 100, height: 100 };
  const tools = new WindowStageTools(new Scene(), null, null as never, undefined, () => false);
  tools.pressHair.attach(root, () => true, () => view);
  await settle(() => hair.reads.length > 0); await waitUntil(() => tools.pressHair.blocks(view, 50, 50), 'her hair is loaded');
  assert.equal(tools.pressHair.blocks(view, 50, 50), true, 'loaded: a press on hair is refused');
  tools.modelGone(); // the window hid (visibilityChanged(false) and the document.hidden handler call this)
  assert.equal(tools.pressHair.blocks(view, 50, 50), true, 'hidden then shown again: the model is still there, so is its hair check');
  tools.modelCleared(); // the model itself went
  assert.equal(tools.pressHair.blocks(view, 50, 50), false, 'a cleared model has no hair to check');
});

test('C-540 finding 1: a clear (or a newer attach) ends the older attach\'s background preparing', async () => {
  const hair = hairWithPicture(opaqueRows());
  const root = new Group(); root.add(hair.mesh); root.updateMatrixWorld(true);
  const view = { camera: camera(), width: 100, height: 100 };
  const press = new WindowPressHair();
  press.attach(root, () => true, () => view);
  press.clear();
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(hair.reads.length, 0, 'the old queue stopped: nothing was read for a model that is gone');
});

test('C-540 finding 3: a hair picture that is decoded after the warm-up passed is read when it is ready, and the press is stopped after that', async () => {
  const hair = hairWithPicture(opaqueRows());
  const map = (hair.mesh.material as MeshBasicMaterial).map!;
  const image = map.image as { width: number; height: number };
  image.width = 0; image.height = 0; // not decoded yet when the model's textures were raced against the clock
  const root = new Group(); root.add(hair.mesh); root.updateMatrixWorld(true);
  const view = { camera: camera(), width: 100, height: 100 };
  const press = new WindowPressHair();
  press.attach(root, () => true, () => view);
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(press.blocks(view, 50, 50), false, 'not decoded: nothing to look at, the press passes');
  assert.equal(hair.reads.length, 0);
  image.width = 4; image.height = 4; // decoded now
  await settle(() => press.blocks(view, 50, 50));
  assert.equal(press.blocks(view, 50, 50), true, 'read late: the press on hair is refused');
  assert.equal(hair.reads.length, 1);
});

test('C-540 finding 3: a read that fails once is not kept as "cannot be read"; the next look reads it', async () => {
  const hair = hairWithPicture(opaqueRows());
  let calls = 0;
  setAlphaReader(() => { calls++; return calls === 1 ? null : Uint8Array.from(opaqueRows().flat()); });
  const root = new Group(); root.add(hair.mesh); root.updateMatrixWorld(true);
  const view = { camera: camera(), width: 100, height: 100 };
  const press = new WindowPressHair();
  press.attach(root, () => true, () => view);
  await settle(() => press.blocks(view, 50, 50));
  assert.equal(press.blocks(view, 50, 50), true);
  assert.ok(calls >= 2, 'the first, failed read was tried again');
});

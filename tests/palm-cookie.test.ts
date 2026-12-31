import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Float32BufferAttribute, Mesh, Scene, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import { buildGiveRig, GivePerformance } from '../src/initiative/give-performance';

function fixture(plain: boolean, height = .12, wrong = false, down = false, sloped = false, frames = 120) {
  const scene = new Scene(), mesh = new SkinnedMesh(), bones: Bone[] = [];
  scene.add(mesh);
  const add = (name: string, x: number, y: number, z: number, parent: Bone | SkinnedMesh = mesh) => {
    const bone = new Bone(); bone.name = name; bone.position.set(x, y, z);
    parent.add(bone); bones.push(bone); return bone;
  };
  const chest = add('上半身', 0, 0, 0);
  const arm = add('右腕', -1, .5, -2, chest);
  const elbow = add('右ひじ', 0, -.8, 1, arm);
  const wrist = add('右手首', 0, .3, 1, elbow);
  add('右中指１', 0, 0, 1, wrist);
  add('右人指１', -.35, 0, 1, wrong ? chest : wrist);
  add('右小指１', .35, 0, 1, wrist);
  add('helper', 0, -100, 0);
  const pos: number[] = [], index: number[] = [], weights: number[] = [];
  for (const x of [-1.5, -1, -.5]) for (const z of [.92, 1.32, 1.72]) {
    pos.push(x, sloped && x < -1 ? height + .2 : height, z); index.push(bones.indexOf(wrist), 0, 0, 0); weights.push(1, 0, 0, 0);
  }
  mesh.geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  mesh.geometry.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
  mesh.geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  mesh.geometry.setIndex([0,1,4,0,4,3,1,2,5,1,5,4,3,4,7,3,7,6,4,5,8,4,8,7]);
  scene.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  if (down) wrist.rotateX(Math.PI / 2);
  const p = new GivePerformance(scene);
  p.start({ id: 't', stage: 'hand', prop: 'snack', picture: null, playful: false, waitMs: 8000 });
  if (!plain) (p as unknown as { seat: unknown }).seat = null; // the old route, for comparison
  for (let i = 0; i < frames; i++) { mesh.updateMatrixWorld(true); p.frame(1 / 60, mesh); p.place(null); }
  const prop = scene.getObjectByName('give-snack')!;
  const dough = prop.children[0] as Mesh;
  dough.geometry.computeBoundingBox();
  return { p, prop, wrist, mesh, bottom: prop.position.y + dough.geometry.boundingBox!.min.y * prop.scale.y };
}
for (const h of [.06, .18]) test('rests on the skin at ' + h + ', unaffected by a distant helper bone', () => {
  const { prop, bottom, p } = fixture(true, h);
  assert.equal(prop.visible, true);
  assert.ok(Math.abs(bottom - h) < .002, String(bottom));
  assert.equal(p.take(), true);
  assert.equal(p.take(), false);
});
test('fall back to the old offer if the wrist is down or the finger is not hers', () => {
  for (const f of [fixture(true, .12, false, true), fixture(true, .12, true)]) {
    assert.equal(f.prop.visible, true);
    assert.ok(f.bottom > .9);
    assert.equal(f.p.take(), true);
  }
});
test('without the palm seat the old offset remains (a picture or pillow offer never gets one)', () => {
  assert.ok(fixture(false).bottom > .9);
});
test('support includes the rising edge between palm vertices', () => {
  // Centre x = -1 + .7 * .12, bottom radius = .52 * .96.
  // The leftmost vertex sits outside the footprint; the slope crosses it.
  const f = fixture(true, .1, false, false, true);
  assert.ok(Math.abs(f.bottom - (.1 + (.52 * .96 - .7 * .12) * .4)) < .002, String(f.bottom));
});
test('lost support returns smoothly to one fallback and stays there until a fresh offer', () => {
  const { p, prop, wrist, mesh } = fixture(true);
  const tick = (down: boolean) => {
    wrist.rotation.x = down ? Math.PI / 2 : 0;
    mesh.updateMatrixWorld(true); p.frame(1 / 60, mesh); p.place(null);
    return prop.position.y;
  };
  const start = prop.position.y;
  let last = start;
  for (let i = 0; i < 45; i++) {
    const now = tick(i % 2 === 0);
    assert.ok(prop.visible);
    assert.ok(now >= last - 1e-7 && now - last < .15);
    last = now;
  }
  assert.ok(last > .95 && start < .35);
  assert.ok(p.take()); assert.ok(!p.take());
  for (let i = 0; i < 300; i++) tick(false);
  p.start({ id: 'next', stage: 'hand', prop: 'snack', picture: null, playful: false, waitMs: 8000 });
  for (let i = 0; i < 120; i++) tick(false);
  assert.ok(Math.abs(prop.position.y - start) < .001);
});


test('only plain hand snacks use the bounded span, independently of scale and translation', () => {
  for (const scale of [.05, 1, 3]) for (const extra of [-100, 110, 20]) {
    const bones = ['上半身', '頭', '左足首', '右足首', 'toe', 'hair', 'helper'].map((name, i) => {
      const b = new Bone(); b.name = name; b.position.y = 37 + scale * [12, 17, 1, 1, 0, 20, extra][i]; b.updateMatrixWorld(); return b;
    });
    const mesh = new SkinnedMesh(); mesh.bind(new Skeleton(bones));
    const rig = buildGiveRig(mesh)!;
    assert.ok(Math.abs(rig.height - scale * (Math.max(20, extra) - Math.min(0, extra))) < 1e-5);
    assert.ok(Math.abs(rig.snackHeight! - scale * 20) < 1e-5);
    bones[1].name = 'unknown';
    assert.equal(buildGiveRig(mesh)!.snackHeight, rig.height);
  }
});
test('same early take window for a supported, unsupported and unmodified snack', () => {
  for (const down of [false, true]) {
    const first = (on: boolean) => {
      const { p, mesh } = fixture(on, .12, false, down, false, 0);
      for (let i = 1; i <= 140; i++) {
        mesh.updateMatrixWorld(true); p.frame(1 / 60, mesh); p.place(null);
        if (p.take()) return i;
      }
      return -1;
    };
    assert.ok(first(false) > 0);
    assert.equal(first(true), first(false));
  }
});
function retract(fps: number, down = false, interrupt = false) {
  const { p, prop, mesh } = fixture(true, .12, false, down);
  const opacity = () => prop.visible ? ((prop.children[0] as Mesh).material as { opacity: number }).opacity : 0;
  assert.equal(opacity(), 1);
  p.withdraw(interrupt ? 'interrupted' : 'not-taken');
  assert.equal(p.take(), false);
  const values = [opacity()];
  for (let i = 0; i < fps * 3; i++) {
    mesh.updateMatrixWorld(true); p.frame(1 / fps, mesh); p.place(null); values.push(opacity());
  }
  return values;
}
for (const fps of [30, 60]) test('an unanswered palm offer fades once before the wrist drops at ' + fps, () => {
  const values = retract(fps);
  assert.ok(values[Math.round(.15 * fps)] > .8);
  assert.equal(values[Math.round(.65 * fps)], 0);
  for (let i = 1; i < values.length; i++) {
    assert.ok(values[i] <= values[i - 1] + 1e-6);
    assert.ok(values[i - 1] - values[i] < .25);
  }
});
test('fallback and interrupted offers keep the old timing', () => {
  for (const values of [retract(60, true), retract(60, false, true)]) {
    assert.ok(values[39] > .95);
    assert.equal(values.at(-1), 0);
  }
});
test('only the plain snack on a hand gets a palm seat', () => {
  const seat = (cue: object) => { const p = new GivePerformance(new Scene()); p.start({ id: 't', waitMs: 8000, playful: false, ...cue } as never); return (p as unknown as { seat: unknown }).seat; };
  assert.ok(seat({ stage: 'hand', prop: 'snack', picture: null }));
  assert.equal(seat({ stage: 'hand', prop: 'snack', picture: 'data:image/png;base64,AAAA' }), null);
  assert.equal(seat({ stage: 'hand', prop: 'pillow', picture: null }), null);
  assert.equal(seat({ stage: 'push', prop: 'pillow', picture: null }), null);
});

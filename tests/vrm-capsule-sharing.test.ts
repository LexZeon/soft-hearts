// C-860. Place under tests/. Synthetic only, no timing thresholds or global spies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Skeleton, SkinnedMesh } from 'three';
import { measureOwnBoneCapsules } from '../src/foundation/body-capsules';

// Old fit reads all 96 rows once for each primitive regardless of its indices.
// Model that population with 16 physically independent, fully indexed copies.
function fixture(independent: boolean, translated = 0) {
  const frame = new Group(), bone = new Bone();
  frame.add(bone);
  const skeleton = new Skeleton([bone]), xyz: number[] = [], faces: number[][] = [];
  for (let i = 0; i < 16; i++) {
    const a = xyz.length / 3;
    for (const [y,z] of [[1,0],[.5,1],[-.5,1],[-1,0],[-.5,-1],[.5,-1]]) xyz.push(i / 16, y, z);
    faces.push([a,a+1,a+2, a,a+2,a+3, a,a+3,a+4, a,a+4,a+5]);
  }
  const pos = new Float32BufferAttribute(xyz, 3);
  const index = new Float32BufferAttribute(new Float32Array(pos.count * 4), 4);
  const weight = new Float32BufferAttribute(Float32Array.from({length: pos.count * 4}, (_, i) => +(i % 4 === 0)), 4);
  const meshes = faces.map((triangles,i) => {
    const g = new BufferGeometry().setAttribute('position', independent ? pos.clone() : pos)
      .setAttribute('skinIndex', independent ? index.clone() : index)
      .setAttribute('skinWeight', independent ? weight.clone() : weight)
      .setIndex(independent ? faces.flat() : triangles);
    const mesh = new SkinnedMesh(g);
    frame.add(mesh);
    mesh.bind(skeleton, new Matrix4().makeTranslation(i < translated ? 8 : 0, 0, 0));
    return mesh;
  });
  const reads = { x: 0, weights: 0, world: 0 };
  const x = pos.getX.bind(pos), component = weight.getComponent.bind(weight), world = frame.updateWorldMatrix.bind(frame);
  pos.getX = i => { reads.x++; return x(i); };
  weight.getComponent = (i,k) => { reads.weights++; return component(i,k); };
  frame.updateWorldMatrix = (...args) => { reads.world++; world(...args); };
  function measure() {
    const caps = measureOwnBoneCapsules(meshes, frame);
    assert.equal(caps.length, 1);
    const [{bone: owner, a, b, r, reach}] = caps;
    assert.equal(owner === bone, true);
    return {a: a.toArray(), b: b.toArray(), r, reach: reach.map(p => p.toArray())};
  }
  return { measure, reads, rows: pos.count };
}

test('VRM capsule fit: splitting indexed primitives does not multiply vertex visits', () => {
  const split = fixture(false);
  const expected = fixture(true).measure(), actual = split.measure();
  assert.ok(expected.r > .05 && expected.reach.length > 1);
  assert.ok(split.reads.world <= 1, JSON.stringify(split.reads));
  // With the original getX/getComponent loops: 1536 / 6144 vs 96 / 384.
  // Upper bounds permit equivalent direct array reads. No claim about elapsed ms.
  assert.ok(split.reads.x <= split.rows && split.reads.weights <= 4 * split.rows, JSON.stringify(split.reads));
  assert.deepEqual(actual, expected);
});

test('shared attributes keep unequal bind multiplicities including unreferenced points', () => {
  const expected = fixture(true,4).measure(), actual = fixture(false,4).measure();
  assert.deepEqual(actual, expected);
  // Four translated copies and twelve identity copies. An index-only fit
  // would omit the translated maximum. Blind dedup also changes the mean.
  assert.deepEqual(actual.a,[0,0,0]);
  assert.deepEqual(actual.b,[2 + 15/32,0,0]);
  // floor(.9 * 1536) = 1382: translated row group 9, off-axis squared distance 1.25.
  assert.ok(Math.abs(actual.r - Math.hypot(8 + 9/16 - actual.b[0], .5, 1)) < 1e-10);
  const xs = actual.reach.map(p => p[0]);
  assert.equal(Math.min(...xs), 0);
  assert.equal(Math.max(...xs), 8 + 15/16);
});

for (const split of ['owner','inverse','weight','index'] as const) {
  test('different '+split+' must not be merged by shared position', () => {
    const root=new Group(), left=new Bone(), right=new Bone();
    root.add(left,right);
    const pos=new Float32BufferAttribute(Array.from({length:12},(_,i)=>[i+1,1,0]).flat(),3);
    const idx=new Float32BufferAttribute(Array.from({length:12},()=>[0,1,0,0]).flat(),4);
    const w=new Float32BufferAttribute(Array.from({length:12},()=>[1,0,0,0]).flat(),4);
    const meshes=[0,1].map(i=>{
      const other=i===1, g=new BufferGeometry();
      g.setAttribute('position',pos);
      g.setAttribute('skinIndex',other&&split==='index'?new Float32BufferAttribute(Array.from({length:12},()=>[1,0,0,0]).flat(),4):idx);
      g.setAttribute('skinWeight',other&&split==='weight'?new Float32BufferAttribute(Array.from({length:12},()=>[0,1,0,0]).flat(),4):w);
      const rig=new Skeleton(other&&split==='owner'?[right,left]:[left,right]);
      if(other&&split==='inverse') rig.boneInverses[0].makeTranslation(10,0,0);
      const mesh=new SkinnedMesh(g);
      mesh.bind(rig,new Matrix4());root.add(mesh);
      return mesh;
    });
    const caps=measureOwnBoneCapsules(meshes,root);
    if(split==='inverse'){
      assert.equal(caps.length,1);assert.equal(caps[0].b.x,11.5);
    }else{
      assert.equal(caps.length,2);
      assert.ok(caps[0].bone===left&&caps[1].bone===right);
    }
  });
}

test('even a tiny primitive contributes to the original minimum across its copies', () => {
  const bone=new Bone(), rig=new Skeleton([bone]), g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute([1,0,0,2,0,0,3,0,0],3));
  for(const key of ['skinIndex','skinWeight'])
    g.setAttribute(key,new Float32BufferAttribute(Array.from({length:3},()=>[+(key==='skinWeight'),0,0,0]).flat(),4));
  const m=new SkinnedMesh(g);m.bind(rig,new Matrix4());
  assert.equal(measureOwnBoneCapsules([m],bone).length,0);
  assert.equal(measureOwnBoneCapsules([m,m],bone).length,1);
});

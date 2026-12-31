import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Skeleton, SkinnedMesh } from 'three';
import { ContactOwner, type BodyRig } from '../src/unbound/contact';
import type { FootState } from '../src/unbound/gait';

function trial() {
  const phase = "planted";
  const mesh = new SkinnedMesh(), root = new Bone();
  mesh.add(root);
  const legs = [0, 1].map(() => {
    const hip = new Bone(), knee = new Bone(), ankle = new Bone(), ik = new Bone();
    root.add(hip, ik); hip.add(knee); knee.add(ankle);
    return { hip, knee, ankle, ik, toe: null, toeIk: null };
  });
  const bones: Bone[] = [];
  root.traverse(node => { if (node instanceof Bone) bones.push(node); });
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  const rig = { mesh, legs, toeRest: [null, null] } as unknown as BodyRig;
  let calls = 0, solves = 0;
  const owner = new ContactOwner(rig, 10, { update: () => { solves++; } }, { update: () => { calls++; root.position.x += .02; } });
  const feet: FootState[] = [{ x: -.1, z: .3, pitch: 0, lift: 0, yaw: .1, phase }, { x: .1, z: .4, pitch: .2, lift: .03, yaw: 0, phase: 'planted' }];

  let samples = 0;
  function frame(y: number, state: FootState['phase'] = 'planted', u: number | null = null, hop = false) {
    const input = { lowestM: (k: number) => { if (!k) samples++; return k ? 0 : y; },
      step: (k: number) => k ? null : u, hopping: hop };
    feet[0].phase = state;
    owner.writeAndSolve(feet,.09,input);
    assert.equal(solves, calls);
    return owner.report()[0].target.y/10-.09;
  }
  return { frame, owner, count:()=>[solves,calls,samples] };
}
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8, a+' != '+b);
test('apply only the last support residual and solve once per frame',()=>{
  const { frame, count }=trial();
  near(frame(-.01),0);
  near(frame(0),.01);
  near(frame(.004),.01);
  near(frame(.01),.006);
  near(frame(0),0);
  assert.deepEqual(count(),[5,5,5]);
});
test('one smooth lift-off, no swing feedback or inherited lift on landing',()=>{
  const {frame,count}=trial();
  frame(-.01); frame(0);
  near(frame(-.02,'swing',0),.01);
  near(frame(-.02,'swing',.25),.005);
  near(frame(-.02,'swing',.5),0);
  near(frame(-.02,'swing',.9),0);
  near(frame(0),0);
  assert.deepEqual(count(),[7,7,3]);
});
test('hop, missing geometry, invalid samples, raised or airborne clear history',()=>{
  for(const phase of ['air','raised'] as const){const {frame}=trial();frame(-.01);near(frame(-.01,phase),0);near(frame(0),0);}
  const {frame}=trial();
  frame(-.01); near(frame(-.01,'planted',null,true),0); near(frame(0),0);
  for(const bad of [NaN,Infinity,-.1,.1]){frame(bad);near(frame(0),0);}
});
test('motion takes ownership and drops any pending lift',()=>{
  const {frame,owner}=trial();frame(-.01);owner.mode='motion';frame(-.01);owner.mode='ground';near(frame(0),0);
});

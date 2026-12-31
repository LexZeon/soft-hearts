// T-2097. Synthetic mixed material.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferGeometry, DoubleSide, Float32BufferAttribute, MeshBasicMaterial, OrthographicCamera, Skeleton, SkinnedMesh } from 'three';
import { HairPinch } from '../src/stage/hair-pinch';

type Case = 'shared-geometry' | 'other-mesh' | 'clip-mesh' | 'extra' | 'edge' | 'cap' | 'neck' | 'clip' | 'plain' | 'rgb' | 'rgba' | 'shader' | 'named' | 'covered' | 'coincident' | 'faint' | 'chin' | 'inside' | 'off';
function fixture(mode: Case) {
  const xyz: number[] = [], ids: number[] = [], indices: number[] = [], g = new BufferGeometry();
  const vertex = (x: number, y: number, z: number, bone = 0) => { ids.push(bone); xyz.push(x,y,z); return ids.length - 1; };
  const group = (material: number, draw: () => void) => {
    const start = indices.length; draw(); g.addGroup(start, indices.length - start, material);
  };
  const patch = (x: number, y: number, z: number, r: number) =>
    indices.push(vertex(x-r,y-r,z),vertex(x+r,y-r,z),vertex(x,y+r,z));
  const cx = mode === 'chin' ? .12 : mode === 'inside' ? .15 : .53;
  const cy = mode === 'chin' ? -.51 : mode === 'inside' ? .14 : .45;
  const cz = mode === 'chin' ? .52 : .12;
  // A front hemisphere, a disjoint 24-triangle rounded tuft, and a fixed pin all use material 0.
  group(0, () => {
    for (let j=0;j<=32;j++) for (let i=0;i<=40;i++) {
      const a=(i/40-.5)*Math.PI, b=(j/32-.5)*Math.PI;
      const v=vertex(.5*Math.sin(a)*Math.cos(b),-.6*Math.sin(b),.53*Math.cos(a)*Math.cos(b));
      if (i && j) indices.push(v-42,v-1,v-41,v-41,v-1,v);
    }
    const front=vertex(cx,cy,cz+.12,1), back=vertex(cx,cy,cz-.12,1);
    const ring=Array.from({length:12},(_,i)=>vertex(cx+.12*Math.cos(i*Math.PI/6),cy+.12*Math.sin(i*Math.PI/6),cz,1));
    ring.forEach((a,i)=>{const b=ring[(i+1)%12]; indices.push(front,a,b,back,b,a);});
    patch(.66,.43,.16,.012);
    if (mode==='extra') indices.push(vertex(.5,.4,.2,1),vertex(.51,.41,.2,1),vertex(.52,.4,.2,1));
    if (mode==='edge') indices.push(front,ring[0],vertex(.67,.4,.2));
  });
  group(1,()=>patch(.17,.08,.56,.055));
  group(2,()=>patch(.49,.01,.25,.06));
  if (mode==='named') group(3,()=>patch(-.62,.38,.2,.11));
  if (mode==='covered') group(2,()=>patch(cx,cy,.7,.1));
  if (mode==='coincident') group(2,()=>{
    // Copy the front facet under the probe, separate vertices, different ownership.
    const a=ids.indexOf(1);
    for (const i of [a,a+2,a+3]) indices.push(vertex(xyz[3*i],xyz[3*i+1],xyz[3*i+2]));
  });
  g.setIndex(indices);
  g.setAttribute('position',new Float32BufferAttribute(xyz,3));
  g.setAttribute('skinIndex',new Float32BufferAttribute(ids.flatMap(i=>[i,0,0,0]),4));
  g.setAttribute('skinWeight',new Float32BufferAttribute(ids.flatMap(()=>[1,0,0,0]),4));
  const mats=(mode==='named'?['Mixed Face','Eye','Ear','Hair']:['Mixed Face','Eye','Ear'])
    .map(name=>new MeshBasicMaterial({name,side:DoubleSide}));
  if (mode==='rgb'||mode==='rgba'||mode==='shader') {
    const size=mode==='rgba'?4:3;
    g.setAttribute('color',new Float32BufferAttribute(new Float32Array(ids.length*size).fill(.8),size));
    mats[0].vertexColors=true;
    if (mode==='shader') mats[0].onBeforeCompile=()=>{};
  }
  if (mode==='faint') { mats[0].opacity=.2; mats[0].transparent=true; }
  if(mode==='cap') mats[0].name='Cap';
  const head=new Bone(), tuft=new Bone(), mesh=new SkinnedMesh(g,mats);
  head.name='Head'; tuft.name='HairBall_L'; tuft.position.set(cx,cy,cz); if(mode==='clip') tuft.name='HairClip_L';
  if(mode==='neck') mesh.add(tuft); else head.add(tuft);
  mesh.add(head);
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton([head,tuft]));
  if (mode==='clip-mesh') mesh.name='HairClip';
  if (mode==='shared-geometry') {
    const twin=new SkinnedMesh(g,mats), base=new Bone(), detail=new Bone();
    twin.add(base); base.add(detail); twin.position.x=-2.5;
    mesh.add(twin); mesh.updateMatrixWorld(true); twin.bind(new Skeleton([base,detail]));
  }
  if (mode==='other-mesh') {
    const detail=new BufferGeometry();
    detail.setAttribute('position',new Float32BufferAttribute([.5,.4,.2, .51,.41,.2, .52,.4,.2],3));
    for(const key of ['skinIndex','skinWeight']) detail.setAttribute(key,new Float32BufferAttribute([1,0,0,0, 1,0,0,0, 1,0,0,0],4));
    const pin=new SkinnedMesh(detail,mats[0]);
    mesh.add(pin); pin.bind(mesh.skeleton);
  }
  const camera=new OrthographicCamera(-1,1,1,-1,.01,10);
  camera.position.z=3; camera.updateMatrixWorld();
  const view={camera,width:400,height:400}, tool=new HairPinch(true);
  tool.attach(mesh,head,()=>mode!=='off');
  const css=(x:number,y:number):[number,number]=>[200+200*x,200-200*y];
  return {tool,view,mesh,ids,css,point:css(cx+.035,cy+.009)};
}

for (const mode of ['plain','rgb'] as const) test('only the unnamed tuft follows the hand: '+mode, t=>{
  const {tool,view,mesh,ids,point,css}=fixture(mode); t.after(()=>tool.clear());
  for (const [x,y] of [[0,0],[.17,.08],[.49,.01],[.66,.43]]) {
    assert.equal(tool.begin(view,...css(x,y)),null);
    assert.equal(tool.blocks(view,...css(x,y)),false);
  }
  const hold=tool.begin(view,...point); assert.ok(hold);
  hold.move(point[0]+32,point[1]+9);
  for (let i=0;i<30;i++) tool.afterFrame(view,1/60);
  const moved=ids.map((_,i)=>tool.shift(mesh,i).length());
  assert.ok(moved.some((d,i)=>ids[i]===1 && d>1e-5));
  assert.ok(moved.every((d,i)=>ids[i]===1 || d===0),'face, eye, ear and pin stay still');
  hold.cancel();
  assert.equal(tool.begin(view,...css(.66,.43)),null,'no radius-only recapture over the pin');
});

for (const mode of ['shared-geometry','other-mesh','clip-mesh','extra','edge','cap','neck','clip','named','covered','coincident','faint','rgba','shader','chin','inside','off'] as const)
  test('no fallback hold or cheek shield: '+mode,t=>{
    const {tool,view,point,css}=fixture(mode); t.after(()=>tool.clear());
    assert.equal(tool.begin(view,...point),null);
    assert.equal(tool.blocks(view,...point),false);
    assert.equal(tool.active,false);
    if (mode==='named') assert.ok(tool.begin(view,...css(-.62,.38)),'original named hair stays available');
  });

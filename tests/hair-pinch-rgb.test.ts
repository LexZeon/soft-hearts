import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, MeshBasicMaterial, Mesh, OrthographicCamera, PlaneGeometry, Texture } from 'three';
import { hairAtPress, opaqueHairAt } from '../src/stage/cheek-occlusion';
import { HairPinch } from '../src/stage/hair-pinch';
const camera = new OrthographicCamera(-1,1,1,-1,.01,10);
camera.position.z=2; camera.updateMatrixWorld();
function lock(size=3) {
  const g = new PlaneGeometry(1,1);
  if(size) g.setAttribute('color',new Float32BufferAttribute(new Float32Array(size*4).fill(1),size));
  const m = new MeshBasicMaterial({vertexColors:true,name:'Hair'});
  return new Mesh(g,m);
}
const hit=(mesh:Mesh,allow=true)=>hairAtPress(camera,[mesh],100,100,50,50,undefined,allow);
test('visible locks in opaque RGB only in the trial, no inference from the material alone',()=>{
 const mesh=lock();
 assert.equal(opaqueHairAt(mesh.material),false);
 assert.equal(hit(mesh,false),false);
 assert.equal(hit(mesh),true);
 const off=new HairPinch(),on=new HairPinch(true);
 for(const ctl of [off,on]){
   ctl.attach(mesh as never,new Bone(),()=>false);
   assert.equal(ctl.blocks({camera,width:100,height:100},50,50),ctl===on);
   assert.ok(!ctl.begin({camera,width:100,height:100},50,50));
 }
});
test('RGBA, unknown streams, cutout or modulated hair stay conservative',()=>{
 for(const size of [0,1,2,4])assert.equal(hit(lock(size)),false);
 for(const opt of [{transparent:true},{opacity:.96},{alphaTest:.2},{alphaMap:new Texture()},{map:new Texture()},
     {name:'face'},{visible:false},{colorWrite:false},{alphaHash:true},{onBeforeCompile:()=>{}}]){
  const mesh=lock(); Object.assign(mesh.material,opt);assert.equal(hit(mesh),false,Object.keys(opt).join());
 }
 const mesh=lock();
 mesh.geometry.setAttribute('color',new Float32BufferAttribute([1,1,1],3)); assert.equal(hit(mesh),false);
});
test('the nearest triangle owns the RGB evidence and a nearer face still wins',()=>{
 const rgb=lock(),rgba=lock(4),face=lock();face.material.name='Face';
 const read=(list:Mesh[])=>hairAtPress(camera,list,100,100,50,50,undefined,true);
 const at=(mesh:Mesh,z:number)=>{mesh.position.z=z;mesh.updateMatrixWorld()};
 at(rgb,.1);at(rgba,.2);
 assert.equal(read([rgb,rgba]),false);assert.equal(read([rgba,rgb]),false);
 at(rgba,0);
 assert.equal(read([rgba,rgb]),true);assert.equal(read([rgb,rgba]),true);
 at(face,.4);
 assert.equal(read([face,rgb]),false);
});

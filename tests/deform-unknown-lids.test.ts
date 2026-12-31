import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Float32BufferAttribute, SkinnedMesh } from 'three';
import { LidReader } from '../src/stage/deform/eyes/eyes-lids';
import type { PartSource } from '../src/stage/deform/parts/types';

function model(relative = true) {
  const geometry = new BufferGeometry(), positions: number[] = [], ref: number[] = [];
  for (const side of [1,-1]) for(let i=0;i<16;i++) {
    positions.push(side + (i%8 - 3.5)*.05, i<8?.2:-.2, .2);
    ref.push(0,i<8?-.30:.10,0);
  }
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.morphTargetsRelative = relative;
  const names = ['blink','other-a','other-b','smaller','smile','transport','broken','over','smileEyes','mixed','other-pair'];
  const changes = [ref, ref.map((v,i)=>i<48?v:0), ref.map((v,i)=>i>=48?v:0), ref.map(v=>v*.5),
    ref.map(v=>v*.74), ref.map((_,i)=>i%3===1?-.2:0), ref.map((v,i)=>i===1?NaN:v),
    ref.map(v=>v*1.5), ref, ref.map((v,i)=>i<48?v*.96:v*.44), ref];
  geometry.morphAttributes.position=changes.map(values=>new Float32BufferAttribute(values.map((v,i)=>relative?v:v+positions[i]),3));
  const mesh = new SkinnedMesh(geometry);
  const weights = mesh.morphTargetInfluences!;
  const source = {meshes:[{mesh,morphNames:names,rest:Float32Array.from(positions),morph:()=>Float32Array.from(ref)}],
    bones:[{rest:[1,0,0]},{rest:[-1,0,0]}],bone:(key:string)=>key==='eyeLeft'?0:1} as unknown as PartSource;
  return {source,weights};
}
for(const relative of [true,false]) {
  test('an unnamed lid measured against the same eye, relative='+relative,()=>{
    const {source,weights}=model(relative);
    const old=new LidReader({...source,bone:()=>-1}), next=new LidReader(source);
    weights[1]=.6;
    assert.deepEqual(old.read(),[1,1]);
    assert.deepEqual(next.read(),[.4,1]);
    weights[2]=1;
    assert.deepEqual(next.read(),[.4,0]);
    weights[0]=.5;
    assert.deepEqual(next.read(),[.4,0], 'no addition with named blink');
    weights.fill(0); weights[9]=1;
    assert.ok(Math.abs(next.read()[0]-.04)<1e-5);
    assert.equal(next.read()[1],1);
    weights.fill(0); weights[10]=1;
    assert.deepEqual(next.read(),[0,0]);
  });
  test('squint, smile, translation, broken data and overshoot stay out, relative='+relative,()=>{
    const {source,weights}=model(relative), reader=new LidReader(source);
    for (const i of [3,4,5,6,7]) { weights[i]=1; assert.deepEqual(reader.read(),[1,1]); }
    weights[8]=1;
    assert.ok(reader.read().every(x=>Math.abs(x-.2)<1e-5),'a named smile retains its assigned share');
  });
}
test('no references or eye landmarks: no guessing',()=>{
  const {source,weights}=model(); weights[1]=1;
  assert.deepEqual(new LidReader({...source,bone:()=>-1}).read(),[1,1]);
  const m=source.meshes[0];
  assert.deepEqual(new LidReader({...source,meshes:[{...m,morphNames:m.morphNames.map((n,i)=>i?n:'other')}]}).read(),[1,1]);
});

// The three bundled models, through the real loaders: only Gene has lid shapes outside the aliases, and the rest of what a face can do
// (smiles, sorrow of one lid, half-lowered lids) is not read as a closed eye beyond what the aliases already say.
import { readFile } from 'node:fs/promises';
import { Texture } from 'three';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { partSourceFromLoaded, partSourceFromMmd } from '../src/stage/deform/parts';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';
(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
const real: Record<string, () => Promise<{ source: PartSource; close(): void }>> = {
  Gene: async () => { const f = await loadPublicGeneForTargets(); return { source: partSourceFromMmd(f.mesh), close: () => f.close() }; },
  Mumi: async () => { const f = await loadPmxForTargets('assets/bundled/mumi/model.pmx'); return { source: partSourceFromMmd(f.mesh), close: () => f.close() }; },
  One: async () => ({ source: partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })), close: () => undefined }),
};
for (const [name, load] of Object.entries(real)) test(name + ': which single shapes at full weight change the reading because of measuring', async t => {
  const rig = await load();
  try {
    const named = new LidReader({ ...rig.source, bone: () => -1 }), reader = new LidReader(rig.source), changed: string[] = [];
    for (const m of rig.source.meshes) {
      const w = m.mesh.morphTargetInfluences; if (!w) continue;
      m.morphNames.forEach((label, i) => { w.fill(0); w[i] = 1; const a = named.read(), b = reader.read(); if (a[0] !== b[0] || a[1] !== b[1]) changed.push(label + ' ' + b.join(',')); });
      w.fill(0);
    }
    t.diagnostic(name + ': ' + changed.join(' | '));
    if (name === 'Gene') assert.deepEqual(changed.map(x => x.split(' ').slice(-1)[0]).sort(), ['0,0', '0,1', '1,0', '1,0'], 'the two spare winks, the whole-face close and one sorrow shape');
    else assert.deepEqual(changed, [], 'nothing new on a model whose lids are all listed');
  } finally { rig.close(); }
});

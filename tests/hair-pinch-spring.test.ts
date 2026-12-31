import {test} from 'node:test'
import assert from 'node:assert/strict'
import {HairPinchSpring} from '../src/stage/hair-pinch-spring'
for(const fps of [30,60]){
 test('saturates in the target direction, no position snap; rings twice then sleeps '+fps,()=>{
  const a=new HairPinchSpring()
  a.hold(5,5)
  assert.equal(a.step(0).x,0)
  let p=a.step(0)
  for(let i=1;i<=fps*3;i++){
   if(i===fps+1)a.release()
   const q=a.step(1/fps)
   assert.ok(Math.hypot(q.x,q.y)<=.330001&&Math.hypot(q.tipX,q.tipY)<=.450001)
   assert.ok(Math.hypot(q.x-p.x,q.y-p.y)<=2.7/fps&&Math.hypot(q.tipX-p.tipX,q.tipY-p.tipY)<=3.3/fps)
   assert.ok(Math.abs(q.x-q.y)<1e-10)
   if(i===fps)assert.ok(q.x>.22&&q.active)
   if(i===Math.round(1.22*fps))assert.ok(q.x<-.03)
   if(i===Math.round(1.44*fps))assert.ok(q.x>.004)
   p=q
  }
  assert.equal(p.active,false)
 })
 test('tap imparts velocity; invalid time, re-grab and reset '+fps,()=>{
  const a=new HairPinchSpring()
  a.flick(.15,.05)
  assert.equal(a.step(NaN).tipX,0)
  const q=a.step(1/fps)
  assert.ok(q.x>0&&q.y>0&&q.tipX>0)
  a.hold(-.2,.2)
  assert.equal(a.step(-1).x,q.x)
  a.step(1/fps)
  a.hold(NaN,0)
  a.reset()
  assert.deepEqual(a.step(1/fps),{x:0,y:0,tipX:0,tipY:0,active:false})
 })
}

import {readFileSync} from 'node:fs'
import ts from 'typescript'
type SpringConstructor=typeof HairPinchSpring

function checkDynamics(Spring:SpringConstructor){
 const a=new Spring(),b=new Spring('natural')
 a.hold(5,0);b.hold(5,0)
 assert.equal(a.step(0).x,0,'no teleport')
 assert.ok(a.step(2).x<.09,'gap guard')
 b.step(1/30)
 for(let i=1;i<30;i++){
  const x=a.step(1/30);b.step(1/60);const y=b.step(1/60)
  assert.ok(Math.abs(x.tipX-y.tipX)<1e-9,'same time')
  assert.ok(x.x<=.330001,'grip bound')
 }
 a.release()
 const q=Array.from({length:90},()=>a.step(1/60))
 assert.ok(Math.min(...q.map(x=>x.x))<-.05,'rebound')
 assert.equal(q.at(-1)?.active,false,'settle')
 const c=new Spring('soft')
 c.hold(5,0)
 for(let i=0;i<60;i++)c.step(1/60)
 for(let i=0;i<7;i++){
  c.flick(1,0)
  const p=c.step(1/60)
  assert.ok(p.tipX<=.450001,'tip bound')
 }
 c.reset();c.flick(.15,.05)
 assert.ok(c.step(1/60).x>.01,'kick')
 c.hold(-.3,0)
 for(let i=0;i<20;i++)c.step(1/60)
 c.reset()
 assert.equal(c.step(1/60).x,0,'reset')
}
test('frame invariants, discontinuities, tap burst and release',()=>checkDynamics(HairPinchSpring))

// Mutate only an in-memory copy. Each variant must still load and fail a named invariant.
const changes=[
 ['this.grip.vx += x * gain','this.grip.vx += 0 * gain','kick'],
 ['.29 : .40','.29 : 1.40','rebound'],
 ['.45, 3.2, h','.85, 3.2, h','tip bound'],
 ['dt > STALL_S ? 1 / 30 : dt','dt','gap guard'],
 ['this.held = this.awake = true','this.grip.x = this.x; this.held = this.awake = true','no teleport'],
 ['Object.assign(this.grip, rest());','void this.grip;','reset'],
] as const
for(const [find,replacement,label] of changes){
 test('mutation: '+label,async()=>{
  const src=readFileSync(new URL('../src/stage/hair-pinch-spring.ts',import.meta.url),'utf8')
  assert.ok(src.includes(find))
  const js=ts.transpileModule(src.replace(find,replacement),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
  const copy=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
  assert.throws(()=>checkDynamics(copy.HairPinchSpring),new RegExp(label))
 })
}

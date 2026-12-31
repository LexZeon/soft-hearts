import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { TouchInput, type HairHold } from '../src/mood';
import { stamped } from './helpers/stamped';

function rig(t: TestContext, Input = TouchInput, action: 'hit'|'miss'|'off'='hit') {
  const log: string[] = [];
  let cap: number | null = null, geometry = true, allowed = true, blocked = false, fail = false, current = 0;
  const view = Object.assign(new EventTarget(), { performance: { now: () => current } });
  const owner = Object.assign(new EventTarget(), { defaultView: view, hidden: false });
  const surface = Object.assign(new EventTarget(), { ownerDocument: owner, contains: () => false,
    getBoundingClientRect: () => ({ left: 20, top: 30, width: 300, height: 400 }),
    setPointerCapture(id: number) { if (!fail) cap = id; },
    hasPointerCapture(id: number) { return cap === id; },
    releasePointerCapture(id: number) {
      cap = null;
      surface.dispatchEvent(Object.assign(new Event('lostpointercapture'), { pointerId: id }));
    },
  });
  const start=(x:number,y:number):HairHold|null=>{
    log.push('start '+x+' '+y);
    if(action==='miss')return null;
    return { move(x,y){log.push('move '+x+' '+y)},release(x,y){log.push('release '+x+' '+y)},cancel(){log.push('cancel')} };
  };
  const input=new Input(surface as unknown as HTMLElement,{
    canInteract:()=>allowed,blocksPoint:()=>blocked,blocksCheekStart:()=>{log.push('cheek');return false},
    getHeadRegion:()=>!geometry ? null : ({x:100,y:100,radius:50,mouthX:80,mouthY:100,mouthRadius:20,
      cheeks:[{x:80,y:100,side:'left',axisXX:10,axisYY:8,axisXY:0,axisYX:0,referenceWidth:100}]}),
    onFeedback(){},onState(){},onEvent:e=>{log.push('event '+e.type)},
    hairStart:action==='off'?undefined:start,
    pull:{stage:{pullHit(){log.push('pull');return null},pullStart:()=>false,pullTo(){},pullEnd(){},pullStillAllowed:()=>true},send(){}},
  });
  t.after(()=>input.dispose());
  const send=(type:string,args:Record<string,unknown>={})=>{
    current+=100;
    const ev=Object.assign(stamped(new Event(type,{cancelable:true}), current),{clientX:100,clientY:130,button:0,buttons:type==='pointerup'?0:1,
      isPrimary:true,pointerType:'mouse',pointerId:1,...args});
    surface.dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  return {input,send,view,log,cap:()=>cap,fail(){fail=true},deny(){allowed=false},block(){blocked=true},lose(){cap=null},hideHead(){geometry=false}};
}

test('hair before cheek and pull, local CSS coordinates, single release despite synchronous lost capture', t=>{
  const r=rig(t);
  assert.ok(r.send('pointerdown'));
  assert.equal(r.input.hairHeld,true);
  r.send('pointerdown',{pointerId:2});r.send('pointercancel',{pointerId:2});r.send('pointerleave');
  r.send('pointermove',{clientX:112,clientY:133});r.send('pointerup',{pointerId:2});
  r.send('pointerup',{clientX:116});r.send('pointerup');r.send('lostpointercapture');
  assert.deepEqual(r.log,['start 80 100','move 92 103','release 96 100']);
  assert.equal(r.input.hairHeld,false);assert.equal(r.cap(),null);
  r.send('pointerdown',{clientX:205});r.send('pointerup',{clientX:205});
  assert.deepEqual(r.log.slice(-2),['start 185 100','release 185 100']);
});
test('capture failure cancels a provisional hold without a tap or fallthrough',t=>{
  const r=rig(t);r.fail();r.send('pointerdown');r.send('pointerup')
  assert.deepEqual(r.log,['start 80 100','cancel']);assert.equal(r.input.hairHeld,false)
})
test('hair is optional and a miss lets the original cheek and pull run',t=>{
  for(const mode of ['off','miss'] as const){
    const r=rig(t,TouchInput,mode)
    r.send('pointerdown');assert.equal(r.input.state.phase,'cheek')
    r.send('pointermove',{clientX:105});r.send('pointermove',{clientX:110});r.send('pointerup')
    r.send('pointerdown',{clientX:190});assert.ok(r.log.includes('cheek'));assert.ok(r.log.includes('pull'))
    assert.equal(r.log.filter(x=>x==='event cheek').length,1)
  }
})
test('not during feeding, no secondary, blocked, touch or disabled press',t=>{
  const r=rig(t)
  for(const a of [{button:2,buttons:2},{buttons:0},{buttons:3},{clientX:NaN},{isPrimary:false},{pointerType:'touch'}])r.send('pointerdown',a)
  r.send('dragover',{dataTransfer:{types:['Files']}})
  assert.ok(r.input.state.phase.startsWith('feeding'));r.send('pointerdown')
  r.block();r.send('pointerdown');r.deny();r.send('pointerdown')
  assert.deepEqual(r.log,[])
})
test('all interrupted exits cancel once, no flick after context loss',t=>{
  for(const path of ['blur','pointercancel','lostpointercapture','dragenter','drop','button','ui','hidden','reset','dispose','invalid']){
    const r=rig(t);r.send('pointerdown')
    if(path==='blur')r.view.dispatchEvent(new Event('blur'))
    else if(path==='button')r.send('pointermove',{buttons:0})
    else if(path==='ui'){r.block();r.send('pointermove')}
    else if(path==='hidden')r.input.setHostVisible(false)
    else if(path==='invalid')r.send('pointerup',{clientX:NaN})
    else if(path==='reset')r.input.reset()
    else if(path==='dispose')r.input.dispose()
    else r.send(path)
    r.send('pointerup');r.input.reset()
    assert.deepEqual(r.log,['start 80 100','cancel'],path)
    assert.equal(r.cap(),null,path)
  }
})
test('the 100 ms poll can revoke an idle-looking hair hold',t=>{
  t.mock.timers.enable({apis:['setInterval']})
  for(const action of ['block','deny','lose','hideHead'] as const){
    const r=rig(t);r.send('pointerdown');r[action]();t.mock.timers.tick(101)
    assert.equal(r.input.hairHeld,false,action);assert.equal(r.cap(),null)
    r.send('pointerup');assert.deepEqual(r.log,['start 80 100','cancel'])
  }
})

test('in-memory input mutations fail at the intended assertions',t=>{
  const url = new URL('../src/mood/PetInteraction.ts', import.meta.url); // no-pet-ok: the existing file name
  const source = readFileSync(url, 'utf8');
  function check(Input: typeof TouchInput){
    const a=rig(t,Input);
    a.send('pointerdown');
    assert.ok(a.input.hairHeld,'take');
    a.send('pointermove',{clientX:110});
    assert.ok(a.log.includes('move 90 100'),'motion');
    a.send('pointerup');a.send('pointerup');
    assert.equal(a.log.filter(x=>x==='release 80 100').length,1,'single');
    const b=rig(t,Input);
    b.fail();b.send('pointerdown');
    assert.deepEqual(b.log,['start 80 100','cancel'],'capture');
    const c=rig(t,Input);
    c.send('pointerdown');c.view.dispatchEvent(new Event('blur'));
    assert.deepEqual(c.log,['start 80 100','cancel'],'blur');
    const d=rig(t,Input);
    d.send('pointerdown');d.send('dragenter');
    assert.ok(d.log.includes('cancel'),'snack');
  }
  const compile=(code:string)=>{
    const js=ts.transpileModule(code,{ compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS} }).outputText;
    const out={ } as {PetInteraction:typeof TouchInput}; // no-pet-ok: the existing class name
    new Function('exports','require',js)(out,createRequire(url));
    return out.PetInteraction; // no-pet-ok: the existing class name
  };
  check(compile(source));
  for(const [find,replace,reason] of [
    ['if (hair) {','if (false) {','take'],
    ['this.hair.move(point.x, point.y);','void this.hair;','motion'],
    ['if (point) hair?.release(point.x, point.y, at - this.pressedAt);','if (point) { hair?.release(point.x, point.y); hair?.release(point.x, point.y); }','single'],
    ['catch { hair.cancel();','catch {','capture'],
    ['else hair?.cancel();','else hair?.release(0,0);','blur'],
    ["if (this.hair || this.cheek.state.phase !== 'idle') { this.cancelContext('food-drag')","if (false) { this.cancelContext('food-drag')",'snack'],
  ]){
    assert.ok(source.includes(find),find);
    const mutant=compile(source.replace(find,replace));
    assert.throws(()=>check(mutant),new RegExp(reason));
  }
})

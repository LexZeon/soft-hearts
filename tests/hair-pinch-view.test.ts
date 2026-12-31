import { HerOut } from '../src/unbound/her/out-page';
import type { MoodView } from '../shared/mood';
import { HerOutTouch } from '../src/unbound/her/out-touch';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, SkinnedMesh } from 'three';
import { attachHairPinch } from '../src/unbound/hair-pinch-view';

test('any figure with a head: no hair bones or physics asked for; the switch stays live', () => {
  const mesh = new SkinnedMesh(), head = new Bone(), taken: unknown[] = [];
  let enabled = true, on = (): boolean => false;
  const sink: Parameters<typeof attachHairPinch>[0] = { attach(m, h, live) { taken.push(m, h); on = live; } };
  assert.equal(attachHairPinch(sink, { mesh }, null, () => enabled), false);
  assert.equal(taken.length, 0);
  assert.equal(attachHairPinch(sink, { mesh }, head, () => enabled), true);
  assert.deepEqual(taken, [mesh, head]);
  assert.equal(on(), true);
  enabled = false;
  assert.equal(on(), false);
});

// Event surface as in unbound-full-shares.test, with a nonzero offset.
class Style { [key: string]: unknown; cursor = ''; getPropertyValue(name: string) { return typeof this[name] === 'string' ? this[name] as string : ''; }
  getPropertyPriority() { return ''; } setProperty(name: string, value: string) { this[name] = value; } removeProperty(name: string) { this[name] = ''; return ''; } }
class Node extends EventTarget {
  children: Node[] = []; style = new Style(); textContent = ''; hidden = false; dataset: Record<string, string> = {}; readonly captured = new Set<number>();
  constructor(readonly ownerDocument: DocumentFixture) { super(); }
  append(...nodes: Node[]) { this.children.push(...nodes); } remove() {} setAttribute() {} contains(node: unknown) { return node === this; }
  getBoundingClientRect() { return { left: 10, top: 20, width: 1536, height: 912 }; }
  setPointerCapture(id: number) { this.captured.add(id); } hasPointerCapture(id: number) { return this.captured.has(id); } releasePointerCapture(id: number) { this.captured.delete(id); }
}
class DocumentFixture extends EventTarget {
  readonly body: Node; readonly documentElement: Node; hidden = false;
  constructor(readonly defaultView: EventTarget & { performance: { now(): number } }) { super(); this.body = new Node(this); this.documentElement = this.body; }
  createElement() { return new Node(this); }
}

test('full-screen touch: hair owns page press, release and lost scope; immovable hair still shields the cheek', async () => {
  const surface = new DocumentFixture(Object.assign(new EventTarget(), {performance})).createElement();
  const sent: Record<string, unknown>[] = [];
  let kind = 'lock', releases = 0, cancels = 0, requests = 0;
  const view = {token:'t',characterId:'c',revision:1} as MoodView;
  const touch = new HerOutTouch(surface as unknown as HTMLElement, {
    getMood:async()=>view, onMood:()=>()=>{}, moodInteraction:async(input:unknown)=>{requests++; sent.push(input as Record<string, unknown>); return view;},
  },{
    region:()=>({x:700,y:200,radius:40,referenceWidth:80,mouthX:700,mouthY:260,mouthRadius:20,
      cheeks:[{side:'left',x:670,y:245,axisXX:12,axisXY:0,axisYX:0,axisYY:14,referenceWidth:80}]}),
    canTouch:()=>true,view:()=>{},contact:()=>{},
    blocksCheekStart:()=>kind==='shield',
    hairStart:(x,y)=>kind==='lock' && x===670 && y===245 ? {
      move(){}, release(){releases++;},cancel(){cancels++;},
    } : null,
  });
  const page = Object.assign(Object.create(HerOut.prototype), { touch }) as HerOut;
  let passed = 0;
  const mouseDown = () => page.pagePress(() => { passed++; });
  function pointer(type:string, x=680) {
    return surface.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),
      {clientX:x,clientY:265,pointerId:1,button:0,buttons:type==='pointerup'?0:1,pointerType:'mouse',isPrimary:true}));
  }
  try {
    touch.start(); await new Promise(resolve=>setImmediate(resolve));
    pointer('pointerdown');
    assert.equal(touch.pinching,true);
    mouseDown(); assert.equal(passed,0);
    assert.equal(touch.phase,'cheek','held hair is a pinch to her, like the one on her cheek');
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual([sent[0]?.phase, sent[0]?.part], ['cheek','hair']);
    pointer('pointerup');
    assert.equal(releases,1);
    assert.equal(touch.pinching,false);
    pointer('pointerdown'); touch.cancelHair(); pointer('pointerup');
    assert.equal(cancels,1);
    assert.equal(releases,1);
    assert.equal(surface.captured.size,0);
    kind='shield'; await new Promise(resolve=>setTimeout(resolve,260)); requests=0;
    const nativeDefault = pointer('pointerdown');
    assert.equal(touch.pinching,false);
    assert.equal(requests,0);
    mouseDown(); assert.equal(passed,0,'a shielded cheek must not also claim a click or body pull');
    assert.equal(nativeDefault,false);
    pointer('pointermove',727);
    pointer('pointerup',727);
    assert.equal(surface.captured.size,0);
    assert.equal(requests,0);
    pointer('pointerdown');
    pointer('pointercancel');
    assert.equal(surface.captured.size,0);
    // The head outside the cheek still owns the joystick, even when hair is immovable.
    pointer('pointerdown',710);
    mouseDown(); assert.equal(passed,1);
    pointer('pointerup',710);
    kind='clear';
    pointer('pointerdown');
    assert.equal(touch.phase,'cheek');
    touch.cancelHair();
    assert.equal(touch.phase,'cheek');
  } finally { touch.dispose(); }
});

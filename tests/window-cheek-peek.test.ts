import test from 'node:test';
import assert from 'node:assert/strict';
import * as pinchLayer from '../src/unbound/window-mode/window-pinch';
import { EMPTY_CONTACT, type MoodContact } from '../src/mood/mood-feedback';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { faceView, syntheticRig } from './helpers/window-face-fixture';
import { PERFORMANCE_KNOBS } from '../shared/behaviors/performance';
import { CheekPinchTracker, type CheekRegion } from '../src/mood/CheekPinch';

const { WindowPinch } = pinchLayer;
// Every press the companion's touch input makes carries its tracked hit point (DeepSeek c597: a press without one is never relaxed), so these
// presses come from a real CheekPinchTracker: `held` is the press being held, `own()` the id of its own answer.
const region: CheekRegion = { x: 100, y: 100, side: 'right', axisXX: 20, axisXY: 0, axisYX: 0, axisYY: 20, referenceWidth: 100 };
const tracker = new CheekPinchTracker({ onState() {}, onEvent() {}, onFeedback() {} }, 'peek-fixture');
let clock = 0;
function press() { tracker.release(clock += 100); assert.ok(tracker.press(100, 100, clock += 100, [region])); return { spot: tracker.spot!, id: 'touch-pinch-' + tracker.state.sessionId }; }
let held = press();
const own = () => held.id;
const view = (id = own(), face: Parameters<typeof touchFaceView>[2] = 'beam', on = true) =>
  ({ ...faceView({ intensity: 70, expressions: on }), touchFace: touchFaceView(id, 'pinch', face, 0, 120000) });
const hand = (x = .12, side: 'left' | 'right' = 'right'): MoodContact =>
  ({ ...EMPTY_CONTACT, contact: true, pinch: { x, y: 0, side, pinching: true, hover: false, spot: held.spot } });
const frame = (w: InstanceType<typeof WindowPinch>, dt: number, input = hand(), v = view(), face = false) =>
  w.frame(dt, input, v, 1.6, { face, head: false });
const run = (hz: number, enabled: boolean, v = view(), input = hand(), duration = 2) => {
  pinchLayer.setCheekPeekStudyEnabled?.(enabled);
  const w = new WindowPinch();
  const data = Array.from({ length: duration * hz }, () => frame(w, 1 / hz, input, v));
  pinchLayer.setCheekPeekStudyEnabled?.(null);
  return data;
};
const plain = ({ lids: _lid, ...rest }: ReturnType<typeof frame>) => rest;

test('the switch lives in the knob table and nobody has turned it on: a still pinch keeps her squint (the first test in this file, before any override)', () => {
  assert.equal(PERFORMANCE_KNOBS.cheekPeek.enabled, false);
  assert.equal(pinchLayer.cheekPeekStudyOn(), false);
  const w = new WindowPinch();
  for (let i = 0; i < 120; i++) frame(w, 1 / 60);
  assert.ok(frame(w, 0).lids > .4, 'default off: the closing target is held to the end of the pinch');
});

test('T1004 gentle held beam eases her squint once while leaving every other channel alone', () => {
  const a = run(60, false), b = run(60, true);
  assert.deepEqual(a.slice(0, 18), b.slice(0, 18));
  assert.ok(a[74].lids > .4 && b[74].lids < .15, 'still holding, the smile stays while the squint lets go');
  a.forEach((f, i) => assert.deepEqual(plain(b[i]), plain(f)));
  assert.ok(b[119].smile > .3 && b[119].lids > .03);
  for (let i = 34; i < 120; i++) assert.ok(b[i].lids <= b[i - 1].lids + 1e-8);
});

test('default is off, short touches, other faces, forceful pulls, malformed and missing picks stay on the original path', () => {
  const w = new WindowPinch();
  for (let i = 0; i < 90; i++) frame(w, 1/60);
  assert.ok(frame(w, 0).lids > .4);
  for (const v of [view('w','wince'), view('s','smile'), view('d','drowsy'), view('b','blank'), view('p','beam',false), view('bad id')])
    assert.deepEqual(run(30, false, v), run(30, true, v));
  for (const x of [.25, 1, NaN]) assert.deepEqual(run(30, false, view(), hand(x)), run(30, true, view(), hand(x)));
  assert.deepEqual(run(30, false, view(), hand(), .3), run(30, true, view(), hand(), .3));
  assert.equal(frame(w, 1/60, hand(), view(), true).lids, 0);
  assert.equal(w.frame(1/60, hand(), null, 1.6, {face:false, head:false}).active, false);
});

test('30/60/120 Hz match, zero-time rebuilds do nothing, a moving hand or a blocked face cannot earn a peek', () => {
  for (const hz of [30,60,120]) {
    const samples = run(hz,true);
    assert.ok(samples[hz-1].lids < .15 && samples[hz / 3 - 1].lids > .41);
    assert.ok(samples.every((f,i) => !i || i < hz*.3 || Math.abs(f.lids-samples[i-1].lids)*hz < 1.6));
  }
  pinchLayer.setCheekPeekStudyEnabled?.(true);
  try {
    const w = new WindowPinch(), v = view();
    for(let i=0;i<90;i++) frame(w,1/60,hand((i%16)*.01),v);
    const current = frame(w,0);
    assert.ok(current.lids > .4);
    for(let i=0;i<70;i++) assert.deepEqual(frame(w,0),current);
    for(let i=0;i<90;i++) frame(w,1/60,hand(),v,true);
    assert.ok(frame(w,1/60).lids > .4);
  } finally { pinchLayer.setCheekPeekStudyEnabled?.(null); }
});

test('release, new touch identity, opposite cheek, reset and a hard pull cannot inherit a relaxed lid', () => {
  pinchLayer.setCheekPeekStudyEnabled?.(true);
  try {
    for(const kind of ['up','new','other','reset','drag','scope']) {
      const w = new WindowPinch();
      held = press(); const first = own();
      for(let i=0;i<88;i++) frame(w,1/60);
      assert.ok(frame(w,0).lids < .15);
      if(kind==='up') { frame(w,1/60,EMPTY_CONTACT); held = press(); } // let go, then a new press: the first one's answer is still on her face
      if(kind==='reset') w.reset();
      if(kind==='scope') w.frame(.02,hand(),null,1.6,{face:false,head:false});
      const p = kind==='other'?hand(-.12,'left'):kind==='drag'?hand(.5):hand();
      const v = kind==='new'?view('p2'):view(first);
      for(let i=0;i<16;i++) frame(w,1/60,p,v);
      assert.ok(frame(w,0,p,v).lids > .40, kind);
    }
  } finally { pinchLayer.setCheekPeekStudyEnabled?.(null); }
});

test('resume movement or manual takeover: no second peek until a new hold; both cheeks use the same timing', () => {
  assert.deepEqual(run(60, true, view(), hand(-.12, 'left')).map(x=>x.lids), run(60,true).map(x=>x.lids));
  pinchLayer.setCheekPeekStudyEnabled?.(true);
  try {
    for (const reason of ['motion', 'manual', 'large']) {
      const w = new WindowPinch(), v = view();
      for (let i = 0; i < 65; i++) frame(w,1/60,hand(),v);
      assert.ok(frame(w,0).lids < .15);
      frame(w,1/60,hand(reason==='large'?.48:reason==='motion'?.18:.12),v,reason==='manual');
      for (let i = 0; i < 90; i++) frame(w,1/60,hand(),v);
      assert.ok(frame(w,0).lids > .4,reason);
    }
  } finally { pinchLayer.setCheekPeekStudyEnabled?.(null); }
});

test('an excursion between frames or a change to the choice ends the response, even with the same id', () => {
  pinchLayer.setCheekPeekStudyEnabled?.(true);
  try {
    const env = { shown: true, adjusting: false, voiced: false, speaking: false };
    for (const reason of ['still', 'return', 'strong', 'reselect', 'hide', 'drowsy', 'asleep', 'fresh']) {
      held = press();
      const w = new WindowFace(), v = view();
      w.attach(syntheticRig()); w.setMood(v); w.setContact(hand());
      for (let i = 0; i < 10; i++) w.frame(1/60,env);
      if (reason === 'return') { w.setContact(hand(.40)); w.setContact(hand()); }
      if (reason === 'strong') w.setContact(hand(.222));
      if (reason === 'reselect') w.setMood({ ...v, touchFace: touchFaceView(own(),'pinch','beam',300,120000) });
      if (reason === 'hide') w.hide();
      if (reason === 'drowsy' || reason === 'asleep') w.setMood({ ...v, fatigue: faceView({ phase: reason }).fatigue });
      if (reason === 'fresh') {
        w.setContact(null); held = press(); w.setContact(hand());
        for (let i = 0; i < 90; i++) w.frame(1/60,env);
        assert.ok(Number(w.pinchReadout?.eyelids) > .4, 'no reuse of last pinch');
        w.setMood(view());                       // the new press's own answer
      }
      for (let i = 0; i < 90; i++) w.frame(1/60,env);
      const lids = Number(w.pinchReadout?.eyelids);
      assert.ok(reason === 'still' || reason === 'fresh' ? lids < .15 : lids > .4, reason + ' ' + lids);
    }
  } finally { pinchLayer.setCheekPeekStudyEnabled?.(null); }
});

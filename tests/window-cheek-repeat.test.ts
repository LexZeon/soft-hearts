import test from 'node:test';
import assert from 'node:assert/strict';
import { CheekPinchTracker, type CheekRegion } from '../src/mood/CheekPinch';
import { EMPTY_CONTACT } from '../src/mood/mood-feedback';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { setCheekPeekStudyEnabled } from '../src/unbound/window-mode/window-pinch';
import { faceView, syntheticRig } from './helpers/window-face-fixture';

const region: CheekRegion = { x: 100, y: 100, side: 'right', axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 8, referenceWidth: 100 };
const env = { shown: true, adjusting: false, voiced: false, speaking: false };

function repeat(enabled: boolean, response: 'wince' | 'beam', wait: number, clone = false) {
  setCheekPeekStudyEnabled(enabled);
  try {
    const view = faceView({ intensity: 70 }), stage = new WindowFace();
    stage.attach(syntheticRig()); stage.setMood(view);
    const tracker = new CheekPinchTracker({
      onState() {}, onEvent() {},
      onFeedback(pinch) {
        const spot = tracker.spot;
        stage.setContact({ ...EMPTY_CONTACT, contact: pinch.pinching,
          pinch: { ...pinch, spot: clone && spot ? { ...spot } : spot } });
      },
    }, 'fixture-cheek');
    function press(t: number) {
      assert.ok(tracker.press(100,100,t,[region]));
      assert.ok(Object.isFrozen(tracker.spot));
      tracker.move(112,100,t + 1,1);
      return 'touch-pinch-' + tracker.state.sessionId;
    }
    const first = press(0);
    stage.frame(1 / 60, env);
    tracker.release(40);
    const second = press(90);
    assert.notEqual(first, second);
    // Both replies are in order. The first never reached the stage during its own press.
    stage.setMood({ ...view, touchFace: touchFaceView(first, 'pinch', 'beam', 110, 120000) });
    const readings = [];
    for (let f = 0; f < wait + 100; ++f) {
      if (f === wait) stage.setMood({ ...view, touchFace: touchFaceView(second, 'pinch', response, 110 + wait * 1000 / 60, 120000) });
      stage.frame(1 / 60, env);
      const raw = stage.pinchReadout!;
      readings.push({ lids: Number(raw.eyelids), smile: Number(raw.smile), turn: Number(raw.headY) });
    }
    return readings;
  } finally { setCheekPeekStudyEnabled(null); }
}

test('a delayed first pinch cannot grant a peek to the next press before its wince', () => {
  const off = repeat(false, 'wince', 54), on = repeat(true, 'wince', 54);
  assert.ok(off[53].lids > .4);
  assert.equal(on[53].lids, off[53].lids, 'the previous beam must not earn a peek');
  assert.deepEqual(on, off);
});

test('the first delayed beam cannot spend the second beam even one frame before it', () => {
  for (const wait of [1, 6, 54]) {
    const off = repeat(false, 'beam', wait), on = repeat(true, 'beam', wait);
    assert.deepEqual(on.slice(0, wait + 18), off.slice(0, wait + 18));
    assert.ok(on[wait + 90].lids < .15 && off[wait + 90].lids > .4, 'start the clock on the matching beam');
    assert.deepEqual(on.map(x => [x.smile, x.turn]), off.map(x => [x.smile, x.turn]));
  }
});

test('a reconstructed hit point has no identity and grants no extra response', () => {
  assert.deepEqual(repeat(true, 'beam', 0, true), repeat(false, 'beam', 0, true));
});

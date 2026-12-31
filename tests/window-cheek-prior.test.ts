import test from 'node:test';
import assert from 'node:assert/strict';
import { CheekPinchTracker } from '../src/mood/CheekPinch';
import { EMPTY_CONTACT } from '../src/mood/mood-feedback';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { setCheekPeekStudyEnabled } from '../src/unbound/window-mode/window-pinch';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { faceView, syntheticRig } from './helpers/window-face-fixture';

type Scenario = 'prior' | 'copy' | 'replacement' | 'manual' | 'invalid' | 'interrupt';
const env = { shown: true, adjusting: false, voiced: false, speaking: false };

function held(scenario: Scenario, enabled = true) {
  setCheekPeekStudyEnabled(enabled);
  try {
    const stage = new WindowFace();
    stage.attach(syntheticRig());
    let revision = 0;
    function publish(pick: ReturnType<typeof touchFaceView>, cheek = false) {
      const view = faceView({ intensity: 70 });
      view.revision = ++revision;
      if (cheek) view.snapshot.phase = 'cheek';
      stage.setMood({ ...view, touchFace: pick });
    }
    function advance(count: number) {
      for (let i = 0; i < count; i++) stage.frame(1 / 60, env);
      return Number(stage.pinchReadout?.eyelids);
    }
    const prior = touchFaceView('touch-old', 'pull', 'smile', 1000, 2500, 'hand');
    // A new touch during the press: picked after the press's own answer (1416), the host's first word on the press. All `at`s are the host's
    // clock; the press time above is the input's own. (Picked before 1416 it would be an earlier touch's late answer: DeepSeek c596 item 4.)
    const other = touchFaceView('touch-new', 'pull', 'smile', 1430, 2500, 'hand');
    publish(scenario === 'invalid' ? { ...prior, id: 'bad id' } : prior);
    advance(24);
    const tracker = new CheekPinchTracker({
      onState() {}, onEvent() {},
      onFeedback(p) {
        stage.setContact({ ...EMPTY_CONTACT, contact: p.pinching, x: p.x, y: p.y,
          pinch: { ...p, spot: tracker.spot } });
      },
    }, 'fixture-cheek');
    assert.ok(tracker.press(100, 100, 1400, [{ x: 100, y: 100, axisXX: 20, axisXY: 0,
      axisYX: 0, axisYY: 20, side: 'right', referenceWidth: 100 }]));
    assert.ok(tracker.spot && Object.isFrozen(tracker.spot));
    const beam = touchFaceView('touch-pinch-' + tracker.state.sessionId, 'pinch', 'beam', 1416, 120000, 'face');
    if (scenario === 'copy') publish({ ...prior });
    if (scenario === 'replacement') publish(other);
    if (scenario === 'manual') stage.setBlocks({ face: true, head: false, mouth: false });
    advance(1);
    stage.setBlocks({ face: false, head: false, mouth: false });
    publish(beam, true);
    const early = advance(18);
    if (scenario === 'interrupt') {
      publish(other, true);
      advance(1);
      publish(beam, true);
    }
    return { early, late: advance(90) };
  } finally { setCheekPeekStudyEnabled(null); }
}

for (const scenario of ['prior', 'copy'] as const) {
  test('one frame of an existing pull must not cost the matching cheek beam its peek: ' + scenario, () => {
    const { early, late } = held(scenario);
    assert.ok(early > .4, 'the new beam first squints');
    assert.ok(late < .15, 'expected the held squint to ease, got ' + late);
  });
}
for (const scenario of ['replacement', 'manual', 'invalid', 'interrupt'] as const) {
  test('do not grant or resume a peek after ' + scenario, () => {
    const { early, late } = held(scenario);
    assert.ok(early > .4 && late > .4, 'keep the regular squint');
  });
}
test('feature off keeps the regular squint after a prior pull', () => {
  assert.ok(held('prior', false).late > .4);
});

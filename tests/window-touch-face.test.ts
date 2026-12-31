/**
 * The face she picks for a tap or a pull (MoodView.touchFace, I-136) is drawn by the window's face layer, which both the small window and
 * full screen use: before 2026-12-22 nothing drew it, so a tap was in her journal and nothing showed on her.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { WindowFace, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { TOUCH_FACE_IDS, type TouchFaceId } from '../shared/behaviors/touch-response/interface';
import { faceView, syntheticRig } from './helpers/window-face-fixture';

const env = { shown: true, adjusting: false, voiced: false, speaking: false, heightM: 1.6 };
const NO_BLOCKS = { face: false, head: false, mouth: false };
/** A face with no touch: what the tap's face is measured against (her mood smiles by itself). */
function pair(face: TouchFaceId, over: Parameters<typeof faceView>[0] = {}, kind: 'click' | 'pull' = 'click') {
  const make = () => { const stage = new WindowFace(); stage.attach(syntheticRig()); stage.setBlocks(NO_BLOCKS); return stage; };
  const plain = make(), touched = make(), view = faceView({ primary: 'calm', ...over });
  plain.setMood(view);
  touched.setMood({ ...view, touchFace: touchFaceView('touch-1', kind, face, Date.now(), 2_500, 'head') });
  return { plain, touched, view };
}
const shown = (a: WindowFaceFrame, b: WindowFaceFrame) => ({
  smile: (b.expr.smileEyes ?? 0) - (a.expr.smileEyes ?? 0), lids: b.lids - a.lids,
  head: Math.abs(b.head.pitch - a.head.pitch) + Math.abs(b.head.roll - a.head.roll),
});
function run(p: ReturnType<typeof pair>, seconds: number) {
  const out: ReturnType<typeof shown>[] = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) out.push(shown(p.plain.frame(1 / 60, env), p.touched.frame(1 / 60, env)));
  return out;
}

test('a tap: every picked face shows something, eased in and out, gone after its hold, and never replayed', () => {
  for (const face of TOUCH_FACE_IDS) {
    const p = pair(face);
    const frames = run(p, 5);
    const at = (s: number) => frames[Math.round(s * 60)];
    // Every face has its head movement, so a model with no face shapes answers too.
    assert.ok(at(0.8).head > 0.03, `${face}: her head answers (${at(0.8).head.toFixed(3)})`);
    for (let i = 1; i < frames.length; i++) {
      for (const key of ['smile', 'lids', 'head'] as const) assert.ok(Math.abs(frames[i][key] - frames[i - 1][key]) < 0.06, `${face} ${key}: no jump at frame ${i}`);
    }
    assert.ok(frames[0].head < 0.01, `${face}: eases in`);
    assert.ok(at(4.9).head < 0.005 && Math.abs(at(4.9).lids) < 0.01, `${face}: gone after its hold`);
  }
  const beam = run(pair('beam'), 1);
  assert.ok(beam[50].smile > 0.15 && beam[50].lids > 0.2, `眯眼笑 shows her smile and closing eyes (${beam[50].smile.toFixed(2)}, ${beam[50].lids.toFixed(2)})`);
});

test('a tap: the same face again (a republished view, a new conversation) is not played twice', () => {
  const p = pair('beam');
  run(p, 5);
  const again = { ...p.view, touchFace: touchFaceView('touch-1', 'click', 'beam', Date.now(), 2_500, 'head') };
  p.touched.setMood(again);
  assert.ok(Math.max(...run(p, 1).map(f => f.head)) < 0.005);
});

test('a tap: an answer whose hold is over (the window was away) is not shown', () => {
  const stage = new WindowFace(); stage.attach(syntheticRig()); stage.setBlocks(NO_BLOCKS);
  const view = faceView({ primary: 'calm' });
  stage.setMood({ ...view, touchFace: touchFaceView('touch-old', 'click', 'beam', Date.now() - 60_000, 2_500, 'head') });
  let f = stage.frame(1 / 60, env);
  for (let i = 0; i < 60; i++) f = stage.frame(1 / 60, env);
  assert.equal(f.lids, 0);
});

test('a tap: her gates hold (expressions off, a picked expression, a picked head motion); a pull moves her face, not her head', () => {
  assert.ok(Math.max(...run(pair('beam', { expressions: false }), 1).map(f => Math.abs(f.lids) + f.head)) < 0.005, 'expressions off: nothing');
  const owned = pair('beam');
  owned.plain.setBlocks({ face: true, head: false, mouth: false }); owned.touched.setBlocks({ face: true, head: false, mouth: false });
  const faceOwned = run(owned, 1);
  assert.equal(Math.max(...faceOwned.map(f => Math.abs(f.lids))), 0, 'her picked face stays');
  const headOwnedPair = pair('beam');
  headOwnedPair.plain.setBlocks({ face: false, head: true, mouth: false }); headOwnedPair.touched.setBlocks({ face: false, head: true, mouth: false });
  assert.ok(Math.max(...run(headOwnedPair, 1).map(f => f.head)) < 0.005, 'her picked head motion stays');
  const pull = run(pair('beam', {}, 'pull'), 1);
  assert.ok(pull[50].lids > 0.2, 'the pull face shows');
  assert.ok(Math.max(...pull.map(f => f.head)) < 0.005, 'a pull already holds her head');
});

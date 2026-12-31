// Finger ownership round 4, item 3 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; T-1921's full-screen half, Codex T-1948, T-1951): on the
// bundled Gene with her right wrist unclear (T-1946's 同肘同名) or her right fingers gone, in full-screen Unbound's own frame order
// (tests/helpers/turn-hands-full.ts: the director, 边说边演's beats, her motions, the figure), her V goes to the left hand (round 3 did this in the
// small window only); with neither hand able, nothing moves. Her turn's word list offers what the hand that will play it can do. 30 and 60 fps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTurnRun } from './helpers/turn-hands-full';
import { moved, noFingers, peak, say, twinRightWrist } from './helpers/other-hand-edits';

for (const fps of [30, 60] as const) {
  test(`${fps} fps, full screen: her V goes to the left hand when the right cannot draw it; with neither hand, nothing moves`, async () => {
    for (const [label, edit] of [['right wrist unclear', twinRightWrist], ['right fingers gone', noFingers('右')]] as const) {
      const r = await fullTurnRun({ fps, beat: 'v', waveAt: null, seconds: 6, edit });
      say(`  ${fps} fps ${label}: right ${r.frames.filter(x => x.wrote).length} frames, left ${moved(r.armL)} frames, peak ${peak(r.armL).toFixed(2)}°`);
      assert.equal(r.frames.filter(x => x.wrote).length, 0, `${label}: the right hand is not written`);
      assert.ok(moved(r.armL) > fps, `${label}: the left hand makes the V (${moved(r.armL)} frames)`);
      assert.ok(peak(r.armL) > 5, `${label}: a real V on the left (${peak(r.armL).toFixed(2)}°)`);
    }
    const none = await fullTurnRun({ fps, beat: 'v', waveAt: null, seconds: 6, edit: noFingers('左右') });
    assert.equal(none.frames.filter(x => x.wrote).length, 0);
    assert.equal(moved(none.armL), 0, 'neither hand can: no hand moves');
    const healthy = await fullTurnRun({ fps, beat: 'v', waveAt: null, seconds: 6 });
    // The left wrist is touched by the arm layer only by a hair while the right is drawn (0.05° at most in this run).
    assert.ok(healthy.frames.filter(x => x.wrote).length > fps && peak(healthy.armL) < 0.5, `a whole right hand makes it as before; the left stays (${peak(healthy.armL).toFixed(3)}°)`);
  });
}

test('T-1948, T-1951: her turn offers V and the cheek rest when only her left hand can make them, in the window and in full screen alike; a held hand, sleep, an unknown ability and two hands out keep their limits', async () => {
  const { BeatSituation } = await import('../electron/unbound/beat-situation');
  const { unavailableBeatWords } = await import('../shared/behaviors/speech-beats/availability');
  const { armWordCan, armWordHand } = await import('../shared/unbound/arm-ability');
  const ARMS = ['armLeft', 'armRight', 'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight'];
  const ALL = ['wave-small', 'wave-big', 'cheek', 'vsign', 'chin', 'mouth', 'tuck', 'heart', 'point'] as const;
  type Pose = typeof ALL[number];
  const words = async (o: { state?: string; without?: string[]; left?: readonly Pose[]; right?: readonly Pose[]; report?: false | string; asleep?: boolean; held?: boolean }) => {
    const report = o.report === false ? null : { modelUrl: o.report ?? 'm', left: o.left ?? ALL, right: o.right ?? ALL };
    const situation = new BeatSituation({ state: () => o.state ?? 'normal', companionShown: () => true, view: () => null, asleep: () => o.asleep === true,
      armsHeld: () => o.held === true, inCall: () => false, arms: () => report as never,
      card: async () => ({ modelUrl: 'm', profile: { morphs: {}, bones: { map: Object.fromEntries(ARMS.filter(b => !o.without?.includes(b)).map((b, i) => [b, i + 1])) } }, record: { choices: {}, haiku: {} } }) });
    situation.refresh(); await new Promise(resolve => setTimeout(resolve, 0));
    return unavailableBeatWords(situation.now()).filter(word => word === 'v' || word === 'hand-cheek').sort();
  };
  const leftOnly = { without: ['wristRight'], right: [] as Pose[] };
  for (const state of ['normal', 'unbound']) {
    assert.deepEqual(await words({ state }), [], `${state}: healthy`);
    assert.deepEqual(await words({ state, ...leftOnly }), [], `${state}: right wrist missing, the left can both: both offered (were: hand-cheek, v)`);
    assert.deepEqual(await words({ state, right: [], left: ['vsign'] }), ['hand-cheek'], `${state}: the left makes only the V: the cheek rest is left out`);
    assert.deepEqual(await words({ state, right: [], left: ['wave-small'] }), ['hand-cheek', 'v'], `${state}: the left can only wave: nothing more is promised`);
    assert.deepEqual(await words({ state, ...leftOnly, held: true }), ['hand-cheek', 'v'], `${state}: a game holding her hands`);
    assert.deepEqual(await words({ state, ...leftOnly, asleep: true }), ['hand-cheek', 'v'], `${state}: asleep`);
    assert.deepEqual(await words({ state, without: ['wristRight', 'wristLeft'], right: [], left: [] }), ['hand-cheek', 'v'], `${state}: no whole arm`);
  }
  assert.deepEqual(await words({ report: false }), [], 'no report yet, both arms whole: nothing left out (as before)');
  assert.deepEqual(await words({ ...leftOnly, report: false }), ['hand-cheek', 'v'], 'right arm out, no report yet: the left is never inferred');
  assert.deepEqual(await words({ ...leftOnly, report: 'another-model' }), ['hand-cheek', 'v'], 'a report of another model says nothing of this one');
  assert.equal(armWordHand('v', { left: ['vsign'], right: ['vsign'] }), 'right', 'the right first, as the stages choose');
  assert.equal(armWordHand('v', { left: ['vsign'], right: [] }), 'left');
  assert.equal(armWordCan('v', { left: [], right: [] }), 'cannot');
  assert.equal(armWordCan('v', null), 'unknown');
});

// c595 review T-971: the 2 s backstop evaluates why() while the action is still active, so actionBusy
// reports "she is still doing the previous action" for the very action whose first frame is still pending.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_DETAILS, HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionOutcome } from '../shared/actions/her-actions';
import { StageModelProfile } from '../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';
import { settledVmdBytes } from './helpers/settled-vmd';
import { catalogMotionFile } from './helpers/frame-stats';

test('the first-write backstop does not name the pending action itself as the previous action', async () => {
  const g = await windowGene(), mesh = g.fixture.mesh, view = faceView({ primary: 'calm', companion: null });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
    thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const action = 'hello-wave' as const, spec = HER_ACTION_SPECS[action];
  const reports: HerActionOutcome[] = [];
  const host: WindowStageHost = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: async cueId => ({ cueId, action, motionId: action, packId: HER_ACTION_PACK, sha256: spec.sha256, durationMs: spec.durationFrames / 30 * 1000, url: 'mmd-asset://' + 'd'.repeat(32) + '/' + action + '.vmd' }),
    reportHerAction: async result => { reports.push(result); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null } as const),
    resolveBehaviorBody: async () => { throw Error('unused'); }, resolveBehaviorMotion: async () => { throw Error('unused'); },
    resolveHerLifeMotion: async () => { throw Error('unused'); }, resolveChatGesture: async () => { throw Error('unused'); },
  };
  const bytes = settledVmdBytes(url => url.endsWith('/' + action + '.vmd') ? catalogMotionFile(HER_ACTION_PACK, action) : new URL(url));
  let clock = 10_000;
  const motions = new WindowMotions(host, () => env, () => clock);
  try {
    motions.attach({ mesh, figure: g.figure, profile: new StageModelProfile(mesh, { reviewed: true }), reviewed: true, standard: false, retarget: null, transform: undefined });
    motions.setMood(view);
    await motions.playHerAction({ id: 'cue0', action, at: clock, expiresAt: clock + 8000 });
    await bytes.settle();
    motions.clips!.setActionClock(0); // graded listening holds her action's clock (T-790)
    for (let i = 0; i < 130; i++) {
      clock += 1000 / 60; motions.frame(); g.frame(1 / 60); motions.afterBody(1 / 60);
    }
    // The one receipt says busy, and what she does matches it: the pending action is stopped, not left to play later.
    assert.deepEqual(reports.map(r => r.status), ['busy']);
    assert.notEqual(reports[0].detail, HER_ACTION_DETAILS.previous, `nothing else held her; the pending action is not "the previous action": ${reports[0].detail}`);
    assert.equal(motions.clips!.action.active, false, 'answered busy: the action is stopped');
    motions.clips!.setActionClock(1);
    for (let i = 0; i < 5; i++) { clock += 1000 / 60; motions.frame(); g.frame(1 / 60); motions.afterBody(1 / 60); }
    assert.notEqual(motions.clips!.action.wroteId, 'cue0', 'the action was answered busy; it must not write/play later');
    assert.equal(reports.length, 1, 'exactly one receipt for the request');
  } finally { bytes.restore(); motions.dispose(); g.close(); }
});

// c595 review T-971: cover-yawn starts the P1 yawn face on accept; when the arm action yields before
// its first frame (held hand), the host gets busy "你正牵着她的手" but the yawn face still plays.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_DETAILS, HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionOutcome } from '../shared/actions/her-actions';
import { StageModelProfile } from '../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { WindowReactions } from '../src/unbound/window-mode/window-reactions';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';
import { settledVmdBytes } from './helpers/settled-vmd';
import { catalogMotionFile } from './helpers/frame-stats';

for (const held of [true, false]) test(held ? 'cover-yawn held by a hand before its first frame must not leave the yawn reaction playing' : 'cover-yawn that wrote its first frame starts the yawn cue and answers played', async () => {
  const g = await windowGene(), mesh = g.fixture.mesh, view = faceView({ primary: 'calm', companion: null });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
    thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const action = 'cover-yawn' as const, spec = HER_ACTION_SPECS[action];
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
  const motions = new WindowMotions(host, () => env, () => clock), reactions = new WindowReactions();
  try {
    motions.attach({ mesh, figure: g.figure, profile: new StageModelProfile(mesh, { reviewed: true }), reviewed: true, standard: false, retarget: null, transform: undefined });
    motions.setMood(view);
    await motions.playHerAction({ id: 'cue0', action, at: clock, expiresAt: clock + 8000 });
    await bytes.settle();
    env.hands = held; // the user holds her hand before the action's first frame (or not)
    clock += 1000 / 60;
    motions.frame();
    // The P1 yawn face offered on the same clock as cover-yawn (window-stage-env.ts reactionFrame).
    reactions.frame(1 / 60, { owner: mesh, pose: null, yawn: motions.yawnCue, sleepCue: () => null, gates: motions.lifeGates(env), game: false,
      proxy: null, fullBody: true, cover: () => {}, nowMs: clock }, null);
    g.frame(1 / 60);
    motions.afterBody(1 / 60);
    if (!held) {
      assert.deepEqual(reports.map(r => r.status), ['played']);
      assert.ok(motions.yawnCue, 'the first written frame starts the companion yawn cue');
      return;
    }
    assert.deepEqual(reports.map(r => [r.status, r.detail]), [['busy', HER_ACTION_DETAILS.hands]], 'the arm action did not play: busy with the held hand');
    assert.equal(motions.yawnCue, null, 'no yawn cue was set');
    assert.equal(reactions.getState().pose?.playing ?? null, null, `no yawn may play for an action that never wrote a frame: ${JSON.stringify(reactions.getState().pose?.playing)}`);
  } finally { bytes.restore(); reactions.reset(); motions.dispose(); g.close(); }
});

// Finding 7: WindowMotions.speechBeatsReleased('new', turn) drops every show wait through this.wait.drop(), including
// the new reply's own action that was waiting for the show. It is answered busy ('dropped') although a new reply must
// spare its own action.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_CUE_MS, type HerActionOutcome } from '../shared/actions/her-actions';
import { StageModelProfile } from '../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';

test('a new reply beginning spares its own action still waiting for a show', async () => {
  const g = await windowGene();
  const reports: HerActionOutcome[] = [];
  let clock = 10_000;
  const view = faceView({ primary: 'calm', companion: null });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
    thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: true, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const host = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: async () => { throw new Error('unused'); },
    reportHerAction: async (outcome: HerActionOutcome) => { reports.push(outcome); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null } as const),
    resolveBehaviorBody: async () => { throw new Error('unused'); }, resolveBehaviorMotion: async () => { throw new Error('unused'); },
    resolveHerLifeMotion: async () => { throw new Error('unused'); }, resolveChatGesture: async () => { throw new Error('unused'); },
  };
  const motions = new WindowMotions(host as never, () => env, () => clock);
  try {
    motions.attach({ mesh: g.fixture.mesh, figure: g.figure, profile: new StageModelProfile(g.fixture.mesh, { reviewed: false }), reviewed: false,
      standard: false, retarget: null, transform: undefined });
    motions.setMood(view);
    void motions.playHerAction({ id: 'cue-b', action: 'nod', at: clock, expiresAt: clock + HER_ACTION_CUE_MS, turn: 'reply-b' });
    await Promise.resolve();
    const wait = (motions as unknown as { wait: { pending: boolean } }).wait;
    assert.equal(wait.pending, true, 'fixture: reply B\'s action waits for the show');
    motions.speechBeatsReleased('new', 'reply-b');
    assert.equal(wait.pending, true, 'reply B\'s own waiting action is spared when reply B begins');
    assert.deepEqual(reports, [], 'it is not answered busy');
  } finally { motions.dispose(); g.close(); }
});

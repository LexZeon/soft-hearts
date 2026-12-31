// T-971 (Codex): a body action is reported "played" only once her motion layer wrote a frame of it; one that never got to write
// (the hand is held, the window hid) goes back busy once. Same harness as action-load-boundaries.test.ts: no browser, a fake clock.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_DETAILS, HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionOutcome } from '../shared/actions/her-actions';
import { gestureBusyWhyOf } from '../shared/brain/gesture-busy';
import { StageModelProfile } from '../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';
import { settledVmdBytes } from './helpers/settled-vmd';
import { catalogMotionFile } from './helpers/frame-stats';

type Moment = 'free' | 'held-before' | 'held-while-loading' | 'held-after-start' | 'hidden-after-start';
async function run(moment: Moment) {
  const g = await windowGene(), mesh = g.fixture.mesh, view = faceView({ primary: 'calm', companion: null });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: moment === 'held-before', speaking: false, preparing: false,
    thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const action = 'hello-wave' as const, spec = HER_ACTION_SPECS[action];
  const reports: HerActionOutcome[] = [];
  let release!: () => void; const grant = new Promise<void>(r => { release = r; });
  const host: WindowStageHost = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: async cueId => {
      if (moment === 'held-while-loading') { await grant; }
      return { cueId, action, motionId: action, packId: HER_ACTION_PACK, sha256: spec.sha256, durationMs: spec.durationFrames / 30 * 1000, url: 'mmd-asset://' + 'd'.repeat(32) + '/' + action + '.vmd' };
    },
    reportHerAction: async result => { reports.push(result); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null } as const),
    resolveBehaviorBody: async () => { throw Error('unused'); }, resolveBehaviorMotion: async () => { throw Error('unused'); },
    resolveHerLifeMotion: async () => { throw Error('unused'); }, resolveChatGesture: async () => { throw Error('unused'); },
  };
  const bytes = settledVmdBytes(url => url.endsWith('/' + action + '.vmd') ? catalogMotionFile(HER_ACTION_PACK, action) : new URL(url));
  let clock = 10_000;
  const motions = new WindowMotions(host, () => env, () => clock);
  const frame = () => { clock += 1000 / 60; motions.frame(); g.frame(1 / 60); motions.afterBody(1 / 60); };
  try {
    motions.attach({ mesh, figure: g.figure, profile: new StageModelProfile(mesh, { reviewed: true }), reviewed: true, standard: false, retarget: null, transform: undefined });
    motions.setMood(view);
    const playing = motions.playHerAction({ id: 'cue0', action, at: clock, expiresAt: clock + 8000 });
    if (moment === 'held-while-loading') { await Promise.resolve(); env.hands = true; release(); }
    await playing; await bytes.settle();
    motions.afterBody(0); // a check with no frame written yet: accepted is not played
    const answeredAtStart = reports.map(r => r.status);
    if (moment === 'held-after-start') env.hands = true;
    if (moment === 'hidden-after-start') { env.shown = false; motions.notShown(); env.shown = true; }
    for (let i = 0; i < 40; i++) frame();
    return { answeredAtStart, reports, played: reports.filter(r => r.status === 'played').length };
  } finally { release(); bytes.restore(); motions.dispose(); g.close(); }
}

test('a free hand: played is answered by the first written frame, not by the player accepting the clip', async () => {
  const x = await run('free');
  assert.deepEqual(x.answeredAtStart, []);
  assert.deepEqual(x.reports.map(r => r.status), ['played']);
});
for (const moment of ['held-before', 'held-while-loading', 'held-after-start'] as const) {
  test('hand-holding ' + moment + ': never answered played, answered busy once with the hand as the reason', async () => {
    const x = await run(moment);
    assert.equal(x.played, 0);
    assert.equal(x.reports.length, 1);
    assert.equal(x.reports[0].status, 'busy');
    assert.equal(x.reports[0].detail, HER_ACTION_DETAILS.hands);
    assert.equal(gestureBusyWhyOf(x.reports[0].detail), 'held');
  });
}
test('hidden before its first frame: answered busy (hidden) once, never played', async () => {
  const x = await run('hidden-after-start');
  assert.equal(x.played, 0);
  assert.deepEqual(x.reports.map(r => [r.status, r.detail]), [['busy', HER_ACTION_DETAILS.hidden]]);
});

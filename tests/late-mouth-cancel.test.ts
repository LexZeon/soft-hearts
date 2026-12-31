// Tests of the two asynchronous boundaries in WindowMotions (no browser or wall-clock races).
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_PACK, HER_ACTION_SPECS, type HerActionOutcome } from '../shared/actions/her-actions';
import { StageModelProfile } from '../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';
import { settledVmdBytes } from './helpers/settled-vmd';
import { catalogMotionFile } from './helpers/frame-stats';

async function run(boundary: 'grant' | 'read' | 'queued', event: 'cancelled' | 'new' | 'ended' | 'line' | 'hidden' | 'switch', retry = false, action: 'cheek-puff' | 'wink' = 'cheek-puff') {
  const g = await windowGene(), mesh = g.fixture.mesh;
  const view = faceView({ primary: 'calm', companion: null });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: true, preparing: false,
    thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const spec = HER_ACTION_SPECS[action];
  let release!: () => void;
  const grant = new Promise<void>(resolve => { release = resolve; });
  const reports: HerActionOutcome[] = [];
  const host: WindowStageHost = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: async cueId => {
      if (boundary === 'grant' && cueId === 'old') await grant;
      return { cueId, action, motionId: action, packId: HER_ACTION_PACK, sha256: spec.sha256, durationMs: spec.durationFrames / 30 * 1000,
        url: 'mmd-asset://' + 'd'.repeat(32) + '/' + action + '.vmd' };
    },
    reportHerAction: async outcome => { reports.push(outcome); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null } as const),
    resolveBehaviorBody: async () => { throw Error('unused'); }, resolveBehaviorMotion: async () => { throw Error('unused'); },
    resolveHerLifeMotion: async () => { throw Error('unused'); }, resolveChatGesture: async () => { throw Error('unused'); },
  };
  const bytes = settledVmdBytes(url => url.endsWith('/' + action + '.vmd') ? catalogMotionFile(HER_ACTION_PACK, action) : new URL(url));
  let clock = 10000;
  const motions = new WindowMotions(host, () => env, () => clock);
  const ask = (id: string) => motions.playHerAction({ id, action, at: clock, expiresAt: clock + 8000 });
  try {
    motions.attach({ mesh, figure: g.figure, profile: new StageModelProfile(mesh, { reviewed: true }), reviewed: true, standard: false, retarget: null, transform: undefined });
    motions.setMood(view);
    const old = ask('old');
    if (boundary === 'queued') await old;
    else await Promise.resolve(); // grant continuation has run, VMD callback has not
    assert.equal(bytes.reads, boundary === 'grant' ? 0 : 1, 'release point');
    if (event === 'hidden') motions.notShown();
    else if (event === 'switch') { motions.setMood(null); motions.setMood(view); }
    else motions.speechBeatsReleased(event);
    if (boundary === 'grant') env.speaking = false;
    release();
    const fresh = retry ? ask('fresh') : undefined;
    await Promise.all([old, fresh]);
    env.speaking = false;
    const active: number[] = [];
    let peak = 0;
    for (let frame = 0; frame < 50; frame++) {
      clock += 1000 / 60;
      motions.frame(); g.frame(1 / 60); motions.afterBody(1 / 60);
      if (motions.faceActive) active.push(frame);
      peak = Math.max(peak, mesh.morphTargetInfluences![mesh.morphTargetDictionary!.cheekPuff] ?? 0);
    }
    await bytes.settle();
    const played = reports.filter(r => r.status === 'played').map(r => r.cueId);
    console.log(JSON.stringify({ action, boundary, event, retry, played, active: active.length, peak, reads: bytes.reads }));
    return { played, active: active.length, peak, reads: bytes.reads };
  } finally { release(); bytes.restore(); motions.dispose(); g.close(); }
}

for (const boundary of ['grant', 'read', 'queued'] as const) {
  for (const event of ['cancelled', 'new', 'hidden', 'switch'] as const) {
    test('no late puff after ' + event + ' at ' + boundary, async () => {
      const r = await run(boundary, event);
      assert.equal(r.active, 0);
      if (boundary !== 'queued') assert.deepEqual(r.played, []);
    });
  }
}
for (const event of ['ended', 'line'] as const) test('natural ' + event + ' lets the waiting puff finish', async () => {
  const r = await run('read', event);
  assert.ok(r.active > 0 && r.peak > 0);
  assert.deepEqual(r.played, ['old']);
});
test('a new request can reuse the same read after cancellation', async () => {
  const r = await run('read', 'new', true);
  assert.deepEqual(r.played, ['fresh']);
  assert.equal(r.reads, 1);
  assert.ok(r.active > 0);
});

for (const event of ['new', 'cancelled', 'hidden', 'switch'] as const) {
  test('eyelid load at ' + event + ' respects the stage, independently of speech', async () => {
    const r = await run('read', event, false, 'wink');
    const stays = event === 'new' || event === 'cancelled';
    assert.deepEqual(r.played, stays ? ['old'] : []);
    assert.equal(r.active > 0, stays);
  });
}

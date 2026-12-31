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

import catalog from '../shared/actions/motion-catalog.json';
import { setTalkMovesOn } from '../shared/behaviors/talk-moves';
type Event = 'hidden' | 'switch' | 'normal' | 'cancelled' | 'withdraw';
async function run(boundary: 'grant' | 'read', event: Event, kind: 'hello-wave' | 'nod' | 'chat', retry = false) {
  const action = kind === 'chat' ? 'hello-wave' : kind;
  setTalkMovesOn(false); // the captured clip's own wait; her talk moves read no file (talk-moves-gone.test.ts)
  const g = await windowGene(), mesh = g.fixture.mesh;
  const view = faceView({ primary: 'calm', companion: null });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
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
    resolveHerLifeMotion: async () => { throw Error('unused'); }, resolveChatGesture: async cueId => {
      if (boundary === 'grant' && cueId === 'old') await grant;
      const entry = catalog.packs.find(p => p.id === 'genea-2022-gestures')!.motions.find(m => m.id === 'speaking-gesture-2')!;
      return { cueId, intent: 'explain', packId: 'genea-2022-gestures', motionId: 'speaking-gesture-2', sha256: entry.sha256,
        durationMs: entry.durationFrames / 30 * 1000, url: 'mmd-asset://' + 'b'.repeat(32) + '/speaking-gesture-2.vmd' };
    },
  };
  const bytes = settledVmdBytes(url => url.endsWith('/speaking-gesture-2.vmd') ? catalogMotionFile('genea-2022-gestures','speaking-gesture-2') : url.endsWith('/' + action + '.vmd') ? catalogMotionFile(HER_ACTION_PACK, action) : new URL(url));
  let clock = 10000;
  const motions = new WindowMotions(host, () => env, () => clock);
  const ask = (id: string) => {
    if (kind !== 'chat') return motions.playHerAction({ id, action, at: clock, expiresAt: clock + 8000 });
    const cue = { id, intent: 'explain' as const, strength: 1, reason: 'fixture', at: clock, expiresAt: clock + 8000 };
    env.view = { ...view, gesture: cue };
    return motions.playChatGesture(cue, view.token);
  };
  try {
    motions.attach({ mesh, figure: g.figure, profile: new StageModelProfile(mesh, { reviewed: true }), reviewed: true, standard: false, retarget: null, transform: undefined });
    motions.setMood(view);
    const old = ask('old');
    await Promise.resolve();
    assert.equal(bytes.reads,boundary === 'grant' ? 0 : 1,'release point');
    const incoming = env.view;
    if (event === 'hidden') {
      env.shown = false;
      motions.notShown(); motions.notShown();
      env.shown = true;
    } else if (event === 'switch' || event === 'withdraw') {
      motions.setMood(incoming);
      env.view = event === 'switch' ? null : view;
      motions.setMood(env.view);
      env.view = incoming;
      motions.setMood(incoming);
    } else if (event === 'cancelled') motions.speechBeatsReleased(event);
    const fresh = retry ? ask('fresh') : undefined;
    release();
    await Promise.all([old, fresh]);
    let active = 0;
    for (let frame=0;frame<45;frame++) {
      clock+=1000/60;
      motions.frame(); g.frame(1/60); motions.afterBody(1/60);
      if (kind === 'chat' ? motions.clips!.chat.getState().active : motions.clips!.action.active) active++;
    }
    await bytes.settle();
    const result = { boundary, event, kind, retry, active, reads: bytes.reads, replies: reports.map(r=>r.cueId+'-'+r.status) };
    console.log(JSON.stringify(result));
    return result;
  } finally { setTalkMovesOn(null); release(); bytes.restore(); motions.dispose(); g.close(); }
}

for (const boundary of ['grant','read'] as const) {
  for (const kind of ['hello-wave','nod','chat'] as const) {
    for (const event of ['hidden','switch','normal',kind==='chat'?'withdraw':'cancelled'] as const) {
      test(kind + ' ' + event + ' while awaiting ' + boundary,async()=>{
        const r = await run(boundary,event,kind);
        const play = event === 'normal' || event === 'cancelled'; // a standalone action has no reply owner
        assert.equal(r.active>0,play);
        if (kind !== 'chat' && event !== 'switch') assert.deepEqual(r.replies,[play?'old-played':'old-busy']);
      });
    }
    test(kind + ' fresh after hiding at ' + boundary,async()=>{
      const r=await run(boundary,'hidden',kind,true);
      assert.ok(r.active>0);
      assert.equal(r.reads,1);
      if (kind !== 'chat') assert.deepEqual(r.replies,['old-busy','fresh-played']);
    });
  }
}

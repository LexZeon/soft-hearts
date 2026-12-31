import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_PACK, HER_ACTION_CUE_MS, HER_ACTION_DETAILS, type HerActionOutcome } from '../shared/actions/her-actions';
import { StageModelProfile } from '../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';
import { settledVmdBytes } from './helpers/settled-vmd';
import { catalogMotionFile } from './helpers/frame-stats';

import { fileURLToPath } from 'node:url';
import { HerActionHost } from '../electron/actions/her-action-host';
import { ChatActionHost } from '../electron/brain/chat-actions-host';
import { fakeTimers } from './helpers/test-command-fixtures';
import type { ModelCapabilityView } from '../shared/stage/model-capability-check';

type Event = 'hide'|'frame'|'shared'|'late-error'|'normal'|'expired'|'change'|'cancel';
async function check(event: Event) {
  const g = await windowGene(), mesh = g.fixture.mesh;
  const view = faceView({ primary: 'calm', companion: null });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
    thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };

  const time = fakeTimers(), now = () => 10000 + time.clock();
  const sent: Promise<void>[] = [], reports: HerActionOutcome[] = [];
  let motions: WindowMotions, serial = 0;
  const owner = new HerActionHost({
    // no-pet-ok: petVisible is HerActionHost's existing option name
    now, timers: time.timers, createId: () => 'cue' + ++serial, petVisible: () => env.shown,
    send: cue => { sent.push(motions.playHerAction(cue)); },
    library: { resolvePreview: async (_, action) => fileURLToPath(catalogMotionFile(HER_ACTION_PACK, String(action))) },
    register: async file => ({ path:file, name:'motion.vmd', url:'mmd-asset://' + 'b'.repeat(32) + '/' + file.split(/[\\/]/).pop() }),
  });
  let release!: () => void, opened!: () => void, ready = 0;
  const pending = new Promise<void>(r => { release = r; }), two = new Promise<void>(r => { opened = r; });
  const sources = new Map<string,string>();
  const host: WindowStageHost = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: async id => {
      const resource = await owner.resolve(id);
      sources.set(resource.url,resource.action);
      if (++ready === 2) opened();
      if (event !== 'shared' && ready <= 2) await pending;
      if (event === 'late-error') throw Error('late failure');
      return resource;
    },
    reportHerAction: async answer => { reports.push(answer); owner.report(answer); },
    getBehaviorBodyPlan: async () => ({mode:'closed',reason:'normal-pool-closed',cue:null} as const),
    resolveBehaviorBody: async()=>{throw Error('unused');}, resolveBehaviorMotion: async()=>{throw Error('unused');},
    resolveHerLifeMotion: async()=>{throw Error('unused');}, resolveChatGesture: async()=>{throw Error('unused');},
  };
  const bytes = settledVmdBytes(url => catalogMotionFile(HER_ACTION_PACK, sources.get(url)!));
  motions = new WindowMotions(host, () => env, now);
  const profile = new StageModelProfile(mesh,{reviewed:true});
  const chat = new ChatActionHost({ now, speaking: () => false, modelPath: () => 'test-gene.pmx',
    read: async () => ({view: {modelKey: 'k'.repeat(64), modelUrl:'', profile: profile.profile, record:null} as ModelCapabilityView, fits:null}),
    mood: () => ({expressions:true, snapshot:{phase:'idle', intensity:{posture:1,expression:1}}}),
    play: action => owner.play(action) });
  try {
    motions.attach({mesh, figure:g.figure, profile, reviewed:true, standard:false, retarget:null, transform:undefined});
    motions.setMood(view);
    const launch = () => (['wink','pout'] as const).map(word => chat.perform(word).then(({status})=>({word,status,time:time.clock()})));
    const old = launch();
    await two;
    await Promise.resolve();
    assert.equal(bytes.reads, event === 'shared' ? 2 : 0);
    time.advance(event === 'expired' ? HER_ACTION_CUE_MS : 100);
    if (event === 'change') motions.setMood(null);
    if (event === 'cancel') motions.speechBeatsReleased('cancelled');
    if (event !== 'normal') {
      env.shown=false;
      if (event === 'frame') motions.frame(); else motions.notShown();
      motions.notShown(); motions.frame();
      env.shown=true;
    }
    const countBeforeRelease = reports.length;
    const next = event === 'shared' ? launch() : [];
    if (next.length) await Promise.resolve();
    release();
    await Promise.resolve();
    await Promise.all(sent); await bytes.settle();
    await new Promise<void>(done => setImmediate(done));
    const liveBeforeExpiry = owner.live.length;
    time.advance(HER_ACTION_CUE_MS - time.clock());
    const results = await Promise.all([...old,...next]);
    console.log(JSON.stringify({event,results,countBeforeRelease,liveBeforeExpiry,seen:reports.map(r=>[r.cueId,r.status,r.detail])}));
    // Round 3E (DeepSeek c613 §7): leaving the scope (here it is lost) answers each loading action once, now, as busy turnGone; it no longer
    // waits for the host to time it out.
    const expect = event === 'normal' ? ['played','played'] : event === 'expired' ? ['failed','failed']
      : event === 'cancel' ? ['busy','failed'] : ['busy','busy'];
    if (next.length) expect.push('played','played');
    assert.deepEqual(results.map(r=>r.status),expect);
    assert.deepEqual(results.map(r=>r.time),expect.map(s=>s==='failed'?HER_ACTION_CUE_MS:100));
    assert.equal(countBeforeRelease, expect.filter(s=>s==='busy').length);
    assert.equal(reports.length,expect.filter(s=>s!=='failed').length);
    assert.equal(new Set(reports.map(r=>r.cueId)).size,reports.length);
    for(const r of reports) if(r.status==='busy') assert.equal(r.detail,event === 'change' ? HER_ACTION_DETAILS.turnGone : HER_ACTION_DETAILS.hidden);
  } finally {release(); owner.dispose(); motions.dispose(); bytes.restore(); g.close();}
}
for(const event of ['hide','frame','shared','late-error','normal','expired','change','cancel'] as const)
  test('window face action answer after '+event, {timeout:60_000}, () => check(event));

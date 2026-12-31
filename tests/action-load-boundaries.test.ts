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

type Event = 'hidden'|'frame'|'cancelled'|'new'|'normal'|'switch';
async function trial(at: 'grant'|'read', event: Event, fresh: boolean) {
  const g = await windowGene(), mesh = g.fixture.mesh;
  const view = faceView({ primary: 'calm', companion: null });
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
    thinking: false, view, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };

  const actions = ['hello-wave','cheek-puff','wink'] as const;
  let release!: () => void;
  const grant = new Promise<void>(r=> { release=r; });
  const reports: HerActionOutcome[] = [];
  const host: WindowStageHost = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: async cueId => {
      if (at === 'grant' && cueId.startsWith('old')) await grant;
      const action = actions[Number(cueId.slice(-1))], spec = HER_ACTION_SPECS[action];
      return { cueId, action, motionId: action, packId: HER_ACTION_PACK, sha256: spec.sha256, durationMs: spec.durationFrames / 30 * 1000,
        url: 'mmd-asset://' + 'd'.repeat(32) + '/' + action + '.vmd' };
    },
    reportHerAction: async result => { reports.push(result); },
    getBehaviorBodyPlan: async () => ({mode:'closed',reason:'normal-pool-closed',cue:null} as const),
    resolveBehaviorBody: async()=>{throw Error('unused');}, resolveBehaviorMotion: async()=>{throw Error('unused');},
    resolveHerLifeMotion: async()=>{throw Error('unused');}, resolveChatGesture: async()=>{throw Error('unused');},
  };
  const bytes=settledVmdBytes(url=>{
    const found=actions.find(a=>url.endsWith('/'+a+'.vmd'));
    return found?catalogMotionFile(HER_ACTION_PACK,found):new URL(url);
  });
  let clock=10000;
  const motions=new WindowMotions(host,()=>env,()=>clock);
  const start=(id:string)=>actions.map((action,k)=>motions.playHerAction({id:id+k,action,at:clock,expiresAt:clock+8000}));
  try {
    motions.attach({ mesh, figure:g.figure, profile:new StageModelProfile(mesh,{reviewed:true}),reviewed:true,standard:false,retarget:null,transform:undefined });
    motions.setMood(view);
    const old=start('old');
    await Promise.resolve();
    assert.equal(bytes.reads,at==='grant'?0:3);
    if(event==='hidden'||event==='frame'){
      env.shown=false;
      if(event==='hidden')motions.notShown();else motions.frame();
      env.shown=true;
    } else if(event==='switch'){motions.setMood(null);motions.setMood(view);}
    else if(event!=='normal')motions.speechBeatsReleased(event);
    const next=fresh?start('new'):[];
    release();
    await Promise.all([...old,...next]);
    let body=0,face=0,puff=0;
    for(let i=0;i<45;i++){
      clock+=1000/60;motions.frame();g.frame(1/60);motions.afterBody(1/60);
      if(motions.clips!.action.active)body++;
      if(motions.faceActive)face++;
      if((mesh.morphTargetInfluences![mesh.morphTargetDictionary!.cheekPuff]??0)>0.001)puff++;
    }
    await bytes.settle();
    const played=reports.filter(r=>r.status==='played').map(r=>r.cueId).sort();
    const result={at,event,fresh,played,body,face,puff,reads:bytes.reads};
    console.log(JSON.stringify(result));
    const expected=fresh?['new0','new1','new2']:event==='normal'?['old0','old1','old2']:event==='new'||event==='cancelled'?['old0','old2']:[];
    assert.deepEqual(played,expected);
    assert.equal(body>0,expected.length>0);
    assert.equal(face>0,expected.length>0);
    assert.equal(puff>0,expected.length===3);
    if(fresh)assert.equal(bytes.reads,3);
  } finally {release();bytes.restore();motions.dispose();g.close();}
}
for(const at of ['grant','read'] as const){
  for(const event of ['normal','hidden','frame','switch','cancelled','new'] as const)
    test('concurrent wave, puff and wink: '+at+' / '+event,()=>trial(at,event,false));
  for(const event of ['hidden','frame','switch'] as const)
    test('fresh set after '+event+' at '+at,()=>trial(at,event,true));
}

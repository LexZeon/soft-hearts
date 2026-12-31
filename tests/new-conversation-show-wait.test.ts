// Round 3E (DeepSeek c613 §7; docs/claude/2026-12-20-one-wrist-one-owner.md): leaving a conversation answers every waiting thing from it
// exactly once, and none of it starts in the next one. Round 3D handed back only the actions that name a reply (TurnHands.left); a new
// conversation keeps her mood token, so WindowMotions.setMood never dropped the action waiting for a show to end (HerActionWait) nor the
// clip of an action naming no reply that was still being asked for or loading: nobody answered them, and the waiting one played after the
// show, in the new conversation. Now one `leave` (window-motions.ts) runs for another character, token or conversation alike
// (shared/mood/mood-context.ts). Started from DeepSeek's repro (the first test); the real WindowMotions on the shipped Gene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HER_ACTION_CUE_MS, HER_ACTION_DETAILS, HER_ACTION_SPECS, type HerActionOutcome } from '../shared/actions/her-actions';
import type { MoodView } from '../shared/mood';
import { StageModelProfile } from '../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { LoadLifecycle, type LoadEnd } from '../src/unbound/window-mode/window-load-lifecycle';
import { windowGene } from './helpers/unbound-window';
import { moodView } from './helpers/window-motions-stage';

const GONE = `busy/dropped/${HER_ACTION_DETAILS.turnGone}`;
const told = (reports: HerActionOutcome[]) => reports.map(r => `${r.cueId}:${r.status}/${r.how}/${r.detail}`);

async function stage(showing: boolean) {
  const g = await windowGene();
  const reports: HerActionOutcome[] = [], asked: string[] = [];
  const clock = 10_000;
  let comes = false;
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
    thinking: false, view: moodView('a', 't1', 'conv-1'), blocks: NO_MOTION_BLOCKS, showing, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const host = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: (cueId: string) => { asked.push(cueId); return comes ? Promise.resolve({ cueId, action: 'nod', packId: 'p', motionId: 'nod', url: `mmd-asset://${'a'.repeat(32)}/nod.vmd`, sha256: HER_ACTION_SPECS.nod.sha256, durationMs: 1000 })
      : new Promise(() => {}); }, // never comes back, unless clipComes
    reportHerAction: async (outcome: HerActionOutcome) => { reports.push(outcome); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null } as const),
    resolveBehaviorBody: async () => { throw new Error('unused'); }, resolveBehaviorMotion: async () => { throw new Error('unused'); },
    resolveHerLifeMotion: async () => { throw new Error('unused'); }, resolveChatGesture: async () => { throw new Error('unused'); },
  };
  const motions = new WindowMotions(host as never, () => env, () => clock);
  motions.attach({ mesh: g.fixture.mesh, figure: g.figure, profile: new StageModelProfile(g.fixture.mesh, { reviewed: false }), reviewed: false,
    standard: false, retarget: null, transform: undefined });
  motions.setMood(env.view);
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  return {
    motions, env, reports, asked, settle, bones: g.fixture.mesh.skeleton.bones.map(bone => bone.name), clipComes: () => { comes = true; },
    act: async (id: string, action: 'nod' | 'hello-wave', turn?: string) => {
      void motions.playHerAction({ id, action, at: clock, expiresAt: clock + HER_ACTION_CUE_MS, ...(turn ? { turn } : {}) }); await settle();
    },
    mood: (view: MoodView) => { env.view = view; motions.setMood(view); },
    wait: () => (motions as unknown as { wait: { pending: boolean } }).wait,
    close: () => { motions.dispose(); g.close(); },
  };
}

test('a new conversation drops an action still waiting for a show (and it never resumes)', async () => {
  const s = await stage(true);
  try {
    await s.act('cue-nod', 'nod');
    assert.equal(s.wait().pending, true, 'fixture: the action waits for the show');
    s.mood(moodView('a', 't1', 'conv-2'));
    const stillWaiting = s.wait().pending;
    s.env.showing = false;
    s.motions.frame();
    await s.settle();
    assert.deepEqual(s.asked, [], 'the old conversation\'s action never asks for its clip in the new conversation');
    assert.equal(stillWaiting, false, 'the old conversation left: its waiting action is dropped');
    assert.deepEqual(s.reports.map(r => `${r.cueId}:${r.status}/${r.how}`), ['cue-nod:busy/dropped'], 'answered once');
  } finally { s.close(); }
});

test('the control: the same conversation keeps it waiting, and it plays once the show is over', async () => {
  const s = await stage(true);
  try {
    await s.act('cue-nod', 'nod');
    s.mood(moodView('a', 't1', 'conv-1'));
    assert.equal(s.wait().pending, true);
    s.env.showing = false;
    s.motions.frame();
    await s.settle();
    assert.deepEqual(s.asked, ['cue-nod'], 'it asks for its clip after the show');
    assert.deepEqual(s.reports, [], 'nothing answered yet (its clip is loading)');
  } finally { s.close(); }
});

for (const [what, next] of [['a new conversation', moodView('a', 't1', 'conv-2')], ['another character', moodView('b', 't2', 'conv-9')],
  ['a new mood token', moodView('a', 't9', 'conv-1')]] as const) {
  test(`${what}: an action naming no reply whose clip is still loading is answered once, and never starts later`, async () => {
    const s = await stage(false);
    try {
      await s.act('cue-nod', 'nod');
      assert.deepEqual(s.asked, ['cue-nod'], 'fixture: its clip is loading');
      assert.deepEqual(s.reports, []);
      s.mood(next);
      await s.settle();
      s.motions.frame();
      assert.deepEqual(told(s.reports), [`cue-nod:${GONE}`], 'one answer, now (before round 3E: none at all)');
      s.mood(next); s.motions.frame(); await s.settle();
      assert.equal(s.reports.length, 1, 'never answered twice');
    } finally { s.close(); }
  });
}

test('a reply\'s action and an action naming none, both on their way: each answered exactly once', async () => {
  const s = await stage(false);
  try {
    s.motions.speechBeatsReleased('new', 'first');
    await s.act('cue-wave', 'hello-wave', 'first');
    await s.act('cue-nod', 'nod');
    assert.deepEqual(s.asked, ['cue-wave', 'cue-nod'], 'fixture: both load');
    s.mood(moodView('a', 't1', 'conv-2'));
    await s.settle();
    assert.deepEqual(told(s.reports).sort(), [`cue-nod:${GONE}`, `cue-wave:${GONE}`]);
    await s.act('late-wave', 'hello-wave', 'first'); // a late cue of the old reply
    assert.deepEqual(s.asked, ['cue-wave', 'cue-nod'], 'the old reply\'s late cue asks for nothing in the new conversation');
  } finally { s.close(); }
});

test('the loads end with a reason: each caller hears it once, a new model drops them without one', () => {
  const loads = new LoadLifecycle(), heard: LoadEnd[] = [];
  loads.onEnd(why => heard.push(why)); loads.onEnd(why => heard.push(why));
  const epoch = loads.epoch;
  loads.end('left');
  assert.deepEqual(heard, ['left', 'left']);
  assert.equal(loads.epoch, epoch + 1, 'what still loads is stale');
  loads.end('hidden');
  assert.deepEqual(heard, ['left', 'left'], 'told once');
  loads.onEnd(why => heard.push(why));
  loads.end(null);
  assert.deepEqual(heard, ['left', 'left'], 'a new model: dropped without an answer');
});

// Round 4 (DeepSeek c614 §8): a clip that took her body and has not written its first frame has been seen by nobody. It is settled whichever
// part of the context moved (round 3D looked for it by character and conversation, so her card changed in place or a long pause left it going),
// and whether or not it names a reply.
for (const [what, next, turn] of [['a new conversation', moodView('a', 't1', 'conv-2'), 'reply-1'], ['a new mood token', moodView('a', 't9', 'conv-1'), 'reply-1'],
  ['a new conversation, no reply named', moodView('a', 't1', 'conv-2'), undefined], ['a new mood token, no reply named', moodView('a', 't9', 'conv-1'), undefined],
  ['the same conversation', moodView('a', 't1', 'conv-1'), 'reply-1']] as const) {
  test(`${what}: an action that has her body and no frame yet${what.startsWith('the same') ? ' goes on' : ' is answered once and never shows'}`, async () => {
    const s = await stage(false);
    try {
      let active = false, id: string | null = null, wroteId: string | null = null;
      const bones = new Set(s.bones.map(name => `.bones[${name}].quaternion`));
      const player = { get active() { return active; }, get wroteId() { return wroteId; }, bindable: () => bones,
        play: (args: { id: string }) => { active = true; id = args.id; return true; }, cancel: () => { active = false; }, dispose() {}, restore() {}, frame() {},
        getState: () => ({ active, id, mode: 'delta', weight: 0, trackNames: [], action: 'nod', sourceFrame: 0 }) };
      (s.motions.clips as unknown as { action: unknown }).action = player;
      (s.motions as unknown as { actionClips: Map<string, Promise<unknown>> }).actionClips.set(HER_ACTION_SPECS.nod.sha256, Promise.resolve({ duration: 1, tracks: [] }));
      s.clipComes();
      if (turn) s.motions.speechBeatsReleased('new', turn);
      await s.act('cue-nod', 'nod', turn); await s.settle();
      assert.equal(id, 'cue-nod', 'fixture: the clip has her body'); assert.deepEqual(s.reports, [], 'fixture: no frame yet, no answer yet');
      s.mood(next); await s.settle();
      if (what.startsWith('the same')) {
        assert.equal(active, true); wroteId = 'cue-nod'; s.motions.afterBody(1 / 60);
        assert.deepEqual(told(s.reports).map(line => line.split('/')[0]), ['cue-nod:played'], 'the control: it shows and says so');
      } else {
        assert.deepEqual(told(s.reports), [`cue-nod:${GONE}`], 'answered now'); assert.equal(active, false, 'its clip never writes in the new context');
        s.mood(next); s.motions.afterBody(1 / 60); assert.equal(s.reports.length, 1, 'once');
      }
    } finally { s.close(); }
  });
}

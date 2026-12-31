// DeepSeek c612 §1 (repro by DeepSeek, kept with controls): a reply never drops its own waiting action, whichever path began it, in the
// small window and in full screen alike. Full screen begins a reply through UnboundSpeechBeats.begin(replyId): TurnHands.beginning(replyId),
// then her.dropWaitingMouth() -> WindowMotions.speechBeatsReleased('cancelled') (src/unbound/speech-beat-player.ts begin,
// src/unbound/her/out-page.ts). The hands spared the reply's action (TurnHands.sparing); the motions' own show-wait (an action waiting for a
// show to end) used to be dropped anyway, answered busy: the reply's nod never played. TurnHands.released now returns the reply it spares,
// and the show-wait spares the same one. The window names the reply itself (speechBeatsReleased('new', turn)), unchanged.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_CUE_MS, type HerActionOutcome } from '../shared/actions/her-actions';
import { StageModelProfile } from '../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';

/** Reply `waiting`'s nod waits for a show to end; then `release` runs (a reply beginning, or a stop). Returns the wait and the answers. */
async function showWait(waiting: string, release: (m: WindowMotions) => void) {
  const g = await windowGene();
  const reports: HerActionOutcome[] = [];
  const clock = 10_000;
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
    void motions.playHerAction({ id: `cue-${waiting}`, action: 'nod', at: clock, expiresAt: clock + HER_ACTION_CUE_MS, turn: waiting });
    await Promise.resolve();
    const wait = (motions as unknown as { wait: { pending: boolean } }).wait;
    assert.equal(wait.pending, true, `fixture: ${waiting}'s action waits for the show`);
    release(motions);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    return { pending: wait.pending, told: reports.map(r => `${r.status}${r.how ? '/' + r.how : ''}`) };
  } finally { motions.dispose(); g.close(); }
}

// Full screen's path: the player's begin (beginning, then the cancelled release through dropWaitingMouth).
const fullScreenBegins = (reply: string) => (m: WindowMotions) => { m.turnHands.beginning(reply); m.speechBeatsReleased('cancelled'); };

test('full screen: a reply beginning spares its own action still waiting for a show', async () => {
  assert.deepEqual(await showWait('reply-b', fullScreenBegins('reply-b')), { pending: true, told: [] });
});

test('small window: a reply beginning (its chat start names it) spares its own action still waiting for a show', async () => {
  assert.deepEqual(await showWait('reply-b', m => m.speechBeatsReleased('new', 'reply-b')), { pending: true, told: [] });
});

test('controls: an older reply\'s waiting action is dropped and answered once, in full screen and in the window; a stop drops it too', async () => {
  for (const [name, release] of [
    ['full screen, B begins', fullScreenBegins('reply-b')],
    ['window, B begins', (m: WindowMotions) => m.speechBeatsReleased('new', 'reply-b')],
    ['a stop (cancelled, nothing begins)', (m: WindowMotions) => m.speechBeatsReleased('cancelled')],
  ] as const) {
    const r = await showWait('reply-a', release);
    assert.equal(r.pending, false, `${name}: the older reply's action does not wait on`);
    assert.equal(r.told.length, 1, `${name}: answered once`);
    assert.match(r.told[0], /^busy/, `${name}: answered busy`);
  }
  const stopped = await showWait('reply-b', m => { m.turnHands.beginning('reply-b'); m.speechBeatsReleased('cancelled'); m.speechBeatsReleased('cancelled'); });
  assert.deepEqual([stopped.pending, stopped.told.length], [false, 1], 'B began, then a stop: its action goes (the spare is for the one release of its beginning)');
});

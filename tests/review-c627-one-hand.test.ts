/**
 * Review c627 §4 (docs/claude/2026-12-23-review-c627-one-hand.md): who has a hand is decided in one place whatever asked for the motion. An
 * action that names no reply (her own life, an action command, the try button) used to be left out: a point or a V took the hand that was
 * waving, and it took the hand a point or a V had up. Her wave back at you (no clip, no reply) is the same. A hand is let go by itself when
 * the motion ends, gives way, is hidden, or another model comes. HANDS_REPORT=1 prints the numbers in the record.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_ACTION_SPECS, type HerActionCue } from '../shared/actions';
import { PoseReactionStage, type PoseReactionStageInput } from '../src/mood/pose-reaction-stage';
import type { HandTarget, HandTargets } from '../src/unbound/arm-reach-types';
import { fullMotionEnv, type HerMotionState } from '../src/unbound/her/out-motions';
import { TurnHands, type TurnHand } from '../src/unbound/window-mode/window-turn-hands';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import { bodyModel } from './helpers/body-fixtures';
import { toThreeMesh } from './helpers/model-fixtures';
import { fullTurnRun } from './helpers/turn-hands-full';
import { armSurprise, turnHandsRun, wristSpeeds, type TurnHandsRun } from './helpers/turn-hands-run';
import { faceView } from './helpers/window-face-fixture';

const WAVE = HER_ACTION_SPECS['hello-wave'], T = 'reply-a';
const say = (line: string) => { if (process.env.HANDS_REPORT === '1') console.log(line); };
/** Frames where both layers move her right wrist (over 0.001 deg: solving her other arm leaves rounding of 5e-6 here). */
const bothLayers = (r: TurnHandsRun) => r.frames.filter(x => x.arm > 1e-3 && x.wav > 1e-3).length;
const numbers = (r: TurnHandsRun, fps: number) => `both layers ${bothLayers(r)}, peak ${Math.max(...wristSpeeds(r, fps)).toFixed(0)} mm/s, unexpected step ${armSurprise(r).toFixed(2)} deg`;
const answers = (r: TurnHandsRun) => r.reports.map(x => [x.status, x.how ?? null] as const);
const cueOf = (over: Partial<HerActionCue> = {}): HerActionCue => ({ id: 'own', action: 'hello-wave', at: 0, expiresAt: 8000, ...over });
const hand = (pose: HandTarget['pose']): HandTarget => ({ pose, weight: 1, wave: 0 });
const right = (target: HandTarget | null): HandTargets => ({ left: null, right: target });

function rig() {
  const s = { live: null as string | null, waving: null as TurnHand | null, now: 0, drawn: false }, log: string[] = [];
  const hands = new TurnHands({ scope: () => 'her', actionLive: id => id === s.live, now: () => s.now, armsDrawn: () => s.drawn, waving: () => s.waving });
  return { s, hands, log,
    ask: (cue = cueOf()) => hands.held(cue, WAVE, s.now, s.now, (_, what) => log.push(`go ${what}`), how => log.push(`busy ${how?.how}`)),
    frame: (t: number, asked: HandTargets | null, drawn = s.drawn) => { s.now = t; s.drawn = drawn; hands.settle(); hands.tick(t, true, false); return hands.gate(asked); } };
}

test('an action that names no reply has the hand it moves, exactly while its clip is live', () => {
  const r = rig();
  r.s.live = 'own'; r.hands.began(cueOf(), WAVE);
  assert.deepEqual(r.hands.holding, ['right']);
  assert.equal(r.frame(0, right(hand('vsign')))!.right, null, 'a beat asking for that hand is left out');
  assert.deepEqual(r.hands.dropped, [{ turn: '', side: 'right', pose: 'vsign' }]);
  r.s.live = null; // ended, interrupted, hidden: the player says so
  assert.deepEqual(r.hands.holding, []);
  r.frame(33, null);
  const next = right(hand('cheek'));
  assert.equal(r.frame(66, next), next);
  r.s.live = 'own'; r.hands.began(cueOf(), WAVE); r.hands.reset(99);
  assert.deepEqual(r.hands.holding, [], 'another model');
});

test('an action that names no reply waits for a hand her words have up, never for words, and a new reply drops the wait', () => {
  const r = rig(), up = right(hand('point'));
  r.hands.wordsHeld = () => true;
  assert.equal(r.ask(), false, 'no words of its own: nothing to wait for');
  r.hands.beat(T, true); r.frame(0, up, true);
  assert.deepEqual(r.hands.raised, ['right']);
  assert.equal(r.ask(), true);
  assert.equal(r.frame(400, up, true), up, 'the beat keeps its hand');
  r.frame(800, null, true); assert.deepEqual(r.log, [], 'still coming down');
  r.frame(1200, null, false); assert.deepEqual([r.log, r.hands.raised], [['go hand'], []]);
  r.hands.beat(T, true); r.frame(1300, up, true); assert.equal(r.ask(), true);
  r.hands.turn('reply-b');
  assert.deepEqual([r.log.at(-1), r.hands.waiting], ['busy dropped', false]);
});

test('her wave back at you has its hand too: a beat leaves it, an action waits for it, and it does not start on a hand her words have', () => {
  const r = rig();
  r.s.waving = 'right';
  assert.deepEqual(r.hands.holding, ['right']);
  assert.equal(r.frame(0, right(hand('cheek')))!.right, null);
  assert.equal(r.ask(), true);
  r.frame(1000, null); assert.deepEqual(r.log, []);
  r.s.waving = null; r.frame(2000, null); assert.deepEqual([r.log, r.hands.holding], [['go hand'], []]);

  const mesh = toThreeMesh(bodyModel()), free = { expressive: true, engaged: false, bodyOwned: false, asleep: false, posture: 50 };
  const waveBack = (handsRaised: readonly TurnHand[]) => {
    const stage = new PoseReactionStage(); let now = 10_000;
    const cue = { id: 'w', kind: 'wave', source: 'follow', at: now, strength: 1 } as const, seen: (TurnHand | null)[] = [];
    for (let i = 0; i < 60 * 8; i++) { now += 1000 / 60; stage.frame(1 / 60, { owner: mesh, view: { attention: 1, boost: 1, cue }, nowMs: now, gates: { ...free, handsRaised: i ? [] : handsRaised }, game: false } as PoseReactionStageInput, null); seen.push(stage.wavingHand); }
    return seen;
  };
  const played = waveBack(['left']);
  assert.equal(played[0], 'right'); assert.equal(played.at(-1), null, 'let go once it is down');
  assert.ok(waveBack(['right']).every(side => side === null), 'busy: not now, and never late');
});

test('both stages say which hand her wave back moves, to the same registry', async () => {
  const state = { shown: true, contact: null, waving: () => 'right' } as unknown as HerMotionState;
  assert.equal(fullMotionEnv(state, null, NO_MOTION_BLOCKS).waving, 'right');
  assert.equal(fullMotionEnv({ ...state, waving: undefined }, null, NO_MOTION_BLOCKS).waving, null);
  const { WindowStageEnv } = await import('../src/unbound/window-mode/window-stage-env');
  const stage = { contactNow: null, pull: {}, lively: {}, games: { hands: {} }, speechOwner: { speaking: () => false }, speakingSources: new Set(), face: { capabilities: () => null }, reactions: { wavingHand: 'right' },
    ownLife: { music: {} }, shownSentence: { open: () => false }, idleHold: {} };
  assert.equal((WindowStageEnv.prototype as unknown as { motionEnv(this: unknown): { waving: unknown } }).motionEnv.call(stage).waving, 'right');
  const seen: unknown[] = [];
  await turnHandsRun({ fps: 30, beat: null, waveAt: null, seconds: 0.1, watch: ({ f, motions, env }) => { env.waving = f === 1 ? 'left' : null; seen.push(motions.turnHands.holding, motions.lifeGates().handsRaised); } });
  assert.deepEqual(seen, [['left'], undefined, [], undefined, [], undefined]);
  let raised: unknown;
  await turnHandsRun({ fps: 30, beat: 'v', beatTurn: T, waveAt: null, seconds: 0.5, watch: x => { raised = x.motions.lifeGates().handsRaised; } });
  assert.deepEqual(raised, ['right'], 'her reactions to you read which hand her words have');
});

for (const fps of [30, 60] as const) {
  test(`small window ${fps} fps: a V said while she waves by herself goes to her other hand; a wave of her own waits for a hand at her cheek`, async () => {
    const c = { fps, beat: null, waveAt: 0, beatTurn: T, beat2: { word: 'v', frame: fps }, seconds: 5 } as const;
    const was = await turnHandsRun({ ...c, gate: false }), now = await turnHandsRun(c);
    say(`  window ${fps} wave then V: ${numbers(was, fps)} -> ${numbers(now, fps)}`);
    assert.ok(bothLayers(was) > 0); assert.equal(bothLayers(now), 0);
    assert.ok(now.frames.some(x => x.wroteLeft), 'the V is played, on her left hand');
    const c2 = { fps, beat: 'hand-cheek', waveAt: 0.4, beatTurn: T, seconds: 7 } as const;
    const was2 = await turnHandsRun({ ...c2, gate: false }), now2 = await turnHandsRun(c2);
    say(`  window ${fps} cheek then wave: ${numbers(was2, fps)} -> ${numbers(now2, fps)}`);
    assert.ok(bothLayers(was2) > 0); assert.equal(bothLayers(now2), 0);
    assert.deepEqual(answers(now2), [['played', 'after-hand']]);
  });

  test(`full screen ${fps} fps: a point does not take the hand she waves with by herself, and such a wave waits for a pointing hand`, async () => {
    const spot = { percent: 8, down: 40 };
    const c = { fps, beat: null, waveAt: 0, waveTurn: false, point: { ...spot, at: 6 }, opening: false, seconds: 6 } as const;
    const was = await fullTurnRun({ ...c, gate: false }), now = await fullTurnRun(c);
    say(`  full ${fps} wave then point: ${numbers(was, fps)} -> ${numbers(now, fps)}, beats ${was.beats} -> ${now.beats}`);
    assert.ok(bothLayers(was) > 0); assert.equal(bothLayers(now), 0);
    assert.deepEqual([now.beats, answers(now)], [['point:no'], [['played', null]]]);
    const c2 = { fps, beat: null, waveAt: 0.6, waveTurn: false, point: spot, opening: false, seconds: 9 } as const;
    const was2 = await fullTurnRun({ ...c2, gate: false }), now2 = await fullTurnRun(c2);
    say(`  full ${fps} point then wave: ${numbers(was2, fps)} -> ${numbers(now2, fps)}, ${JSON.stringify(now2.reports.map(x => [x.status, x.how, Math.round(x.waitedMs ?? 0)]))}`);
    assert.ok(bothLayers(was2) > 0); assert.equal(bothLayers(now2), 0);
    assert.deepEqual([now2.beats, answers(now2)], [['point'], [['played', 'after-hand']]]);
  });
}

test('full screen: her wave back that began the very frame before her words reach a point has its hand already', async () => {
  const waving: (TurnHand | null)[] = [];
  const now = await fullTurnRun({ fps: 30, beat: null, waveAt: null, point: { percent: 8, down: 40 }, opening: false, seconds: 3, watch: x => {
    const page = x.her as unknown as { view: unknown; senses: { reactions: { wavingHand: TurnHand | null } } };
    waving.push(page.senses.reactions.wavingHand); // as the frame before left it
    if (x.f !== 14) return; // her words (and the point at their first character) reach the page at frame 15
    const seen = { ...x.mood, pose: { attention: 1, boost: 1, cue: { id: 'you-wave', kind: 'wave', source: 'follow', at: Date.now() - 1, strength: 1 } } } as typeof x.mood;
    page.view = seen; x.her.motions.setMood(seen);
  } });
  assert.deepEqual(waving.slice(13, 15), [null, 'right'], 'she began to wave back in frame 14');
  assert.deepEqual(now.beats, ['point:no'], 'the hand is waving: not now');
  assert.equal(now.frames.filter((x, i) => x.arm > 0.1 && waving[i + 1] === 'right').length, 0, 'never both on one arm');
});

for (const [how, act, held] of [
  ['ends', () => {}, true],
  ['gives way to a touch', x => { x.env.pat = true; }, true],
  ['is hidden with the window', x => { x.env.shown = false; }, false],
  ['goes on into another character\'s turn, then ends', x => { x.motions.setMood(faceView({ primary: 'calm', companion: null, characterId: 'someone-else', token: 'other' })); }, true],
  ['loses its model', x => { x.attach(); }, false],
] as [string, (x: Parameters<NonNullable<Parameters<typeof turnHandsRun>[0]['watch']>>[0]) => void, boolean][]) test(`her own wave ${how}: the hand is hers as long as the clip writes it, then free`, async () => {
  const AT = 40, seen: { f: number; hold: boolean; wav: number }[] = [];
  await turnHandsRun({ fps: 30, beat: null, waveAt: 0, seconds: 6, watch: x => { if (x.f === AT) act(x); seen.push({ f: x.f, hold: x.motions.turnHands.holding.includes('right'), wav: x.wav }); } });
  assert.ok(seen.slice(2, AT - 1).every(x => x.hold), 'while she waves');
  assert.equal(seen[AT].hold, held, 'one frame on: held only if the clip still writes it');
  assert.ok(seen.slice(2).every(x => x.hold || x.wav === 0 || x.f <= AT + 1), 'never free while the clip still writes the wrist');
  assert.equal(seen.at(-1)!.hold, false, 'free at the end');
});

// 2026-12-14 (DeepSeek C-552 一.1 and 一.4, docs/claude/2026-12-14-codex-c520-t820.md): the offer (I-086) and rock-paper-scissors (G1) choose
// their hand the way the hand reach does since Codex T-820: the right hand, else the left, each asked of the engine's reach with its own mark
// (WindowGames.armSide → UnboundFigure.canAim, aim-marks.ts), and the performer raises that very hand. No hand can: the offer is refused before
// anything shows and the host hears interrupted once; the game goes on with her arms down, says so, and the buttons show what she played.
// At run time each performer's arm reaches the engine bearing only its own mark. Synthetic body (tests/helpers/arm-body.ts); the bundled
// models are in tests/give-rps-raise.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, type Bone, type SkinnedMesh } from 'three';
import { WindowGames } from '../src/unbound/window-mode/window-games';
import { AIM_MARKS, aimMarkOf, type AimMark } from '../src/unbound/aim-marks';
import { GiveOverlay } from '../src/initiative/GiveOverlay';
import { rpsOverlayModel } from '../src/initiative/RpsOverlay';
import { RPS_TIMING as T, type RpsPhase, type RpsView } from '../shared/initiative/rps';
import { NEUTRAL_HAND_STYLE as style } from '../shared/behaviors/hands/knobs';
import type { HandTarget } from '../src/unbound/arm-reach';
import { armBody, boneOf } from './helpers/arm-body';

type Side = 'left' | 'right';
const GIVE = { id: 'g1', stage: 'hand', prop: 'snack', playful: false, picture: null, waitMs: 8000 } as const;
const rpsView = (phase: RpsPhase, extra: Partial<RpsView> = {}): RpsView => ({ id: 'm1', revision: 1, phase, round: 1, score: { her: 0, user: 0 }, firstTo: 2,
  accepting: phase === 'ready' || phase === 'count', commitment: null, revealed: null, userHand: null, outcome: null, line: null, face: 'nervous', tease: null,
  beatMs: T.beatMs, phaseMs: 0, elapsedMs: 0, result: null, ...extra } as RpsView);

/** The window's games on a body whose hands answer `can(side, mark)` (the engine's reach), with every question asked. */
function setup(can: (side: Side, mark: AimMark) => boolean, names: Readonly<Record<string, string>> = {}) {
  const mesh: SkinnedMesh = armBody(names);
  const wrists = new Map<Bone, Side>([[boneOf(mesh, '右手首', names), 'right'], [boneOf(mesh, '左手首', names), 'left']]);
  const asked: string[] = [];
  const figure = { mesh, canAim: (wrist: Bone, mark: AimMark) => { const side = wrists.get(wrist); asked.push(`${side ?? 'other'} ${mark}`); return !!side && can(side, mark); } };
  const scene = new Scene(), games = new WindowGames(scene, () => figure);
  const step = (n = 1) => { let last = games.frame(0, { mesh, pointer: { x: 0, y: 0 }, follow: false, camera: null }); for (let i = 0; i < n; i++) { last = games.frame(1 / 60, { mesh, pointer: { x: 0, y: 0 }, follow: false, camera: null }); games.after(null); } return last; };
  step(0);
  return { games, asked, step, figure, scene };
}
const marksOf = (target: HandTarget | null) => target ? AIM_MARKS.filter(mark => target[mark]) : [];

test('an offer asks for the offer\'s mark, the right hand first, then the left, and is held out with the hand that can', () => {
  for (const [can, side] of [[() => true, 'right'], [(s: Side) => s === 'left', 'left']] as const) {
    const s = setup(can), outcomes: string[] = [];
    assert.equal(s.games.startGive(GIVE, (_, outcome) => outcomes.push(outcome)), true);
    assert.deepEqual(s.asked, side === 'right' ? ['right offer'] : ['right offer', 'left offer']);
    const frame = s.step(60), other = side === 'right' ? 'left' : 'right';
    assert.deepEqual(marksOf(frame.hands[side]), ['offer'], `${side}: her ${side} arm is the offer's, bearing only its mark`);
    assert.equal(frame.hands[other], null, `nothing of the offer on her ${other} arm`);
    assert.equal(outcomes.length, 0);
  }
});

test('an offer no hand of this body can hold out is refused before anything shows: no snack, no click target, nothing reported by the stage', () => {
  const s = setup(() => false), outcomes: string[] = [];
  assert.equal(s.games.startGive(GIVE, (_, outcome) => outcomes.push(outcome)), false);
  assert.deepEqual(s.asked, ['right offer', 'left offer']);
  const frame = s.step(90);
  assert.equal(s.games.busy, false); assert.equal(s.games.giveActive, false);
  assert.equal(frame.hands.left, null); assert.equal(frame.hands.right, null);
  assert.equal(s.games.takeGive(), false, 'a click counts for nothing');
  assert.equal(s.scene.getObjectByName('give-snack')?.visible ?? false, false);
  assert.deepEqual(outcomes, [], 'the overlay answers the host, once');
});

test('the overlay answers a refused offer interrupted once, shows no target, and a click on it counts for nothing', () => {
  const s = setup(() => false), answers: unknown[] = [];
  let receive: (event: unknown) => void = () => {};
  let button = { hidden: false, onclick: null as null | (() => void) };
  const element = () => ({ style: {}, dataset: {}, hidden: false, setAttribute() {}, append() {}, onclick: null });
  const overlay = new GiveOverlay({ append(target: typeof button) { button = target; } } as never, { onGive: (f: (event: unknown) => void) => { receive = f; return () => {}; },
    giveAnswer: async (value: unknown) => { answers.push(value); return true; }, givePicture: async () => true, saveGivePicture: async () => true } as never,
  { startGive: (cue, done) => s.games.startGive(cue, done), takeGive: () => s.games.takeGive(), withdrawGive: o => s.games.withdrawGive(o),
    giveAnchor: () => s.games.giveAnchor(null, 400, 600), captureGivePicture: () => null }, { frame: () => 1, document: { createElement: element } as never });
  overlay.init();
  receive({ type: 'offer', id: 'g1', stage: 'hand', prop: 'snack', playful: false, picture: null, waitMs: 8000 });
  s.step(60); button.onclick?.();
  assert.deepEqual(answers, [{ id: 'g1', outcome: 'interrupted' }]);
  assert.equal(button.hidden, true);
});

test('rock-paper-scissors raises the hand the engine can carry it on (its own mark), and says which', () => {
  for (const [can, side] of [[() => true, 'right'], [(s: Side) => s === 'left', 'left']] as const) {
    const s = setup(can);
    s.games.setRps(rpsView('ready', { phaseMs: T.readyMs }));
    assert.equal(s.games.rpsHand(), side, 'her hand shows the game (asked before its first frame: the body\'s answer)');
    const frame = s.step(90), other = side === 'right' ? 'left' : 'right';
    assert.deepEqual(marksOf(frame.hands[side]), ['rps']);
    assert.equal(frame.hands[other], null);
    const state = s.games.rpsState() as { arm: boolean; side: string | null };
    assert.equal(state.arm, true); assert.equal(state.side, side);
    assert.equal(s.games.rpsHand(), side, 'and the rig built for it says the same');
    assert.ok(s.asked.every(a => a.endsWith(' rps')), 'only the game\'s mark is asked');
  }
});

test('rock-paper-scissors on a body with no hand for it: arms down the whole game, the state says so, the buttons show her throw', () => {
  const s = setup(() => false);
  s.games.setRps(rpsView('ready', { phaseMs: T.readyMs }));
  assert.equal(s.games.rpsHand(), 'none');
  for (const phase of ['count', 'reveal'] as const) {
    s.games.setRps(rpsView(phase, phase === 'reveal' ? { revealed: { hand: 'paper', intent: 'fair', nonce: 'n' } } : {}));
    const frame = s.step(60);
    assert.equal(frame.hands.left, null); assert.equal(frame.hands.right, null);
  }
  const state = s.games.rpsState() as { arm: boolean; side: string | null; active: boolean };
  assert.equal(state.active, true, 'the game goes on (her face and words)');
  assert.equal(state.arm, false); assert.equal(state.side, null);
  const reveal = rpsView('reveal', { revealed: { hand: 'paper', intent: 'fair', nonce: 'n' }, userHand: 'rock', outcome: 'her' });
  assert.equal(s.games.rpsHand(), 'none', 'the rig built for this body has no arm');
  assert.equal(rpsOverlayModel(reveal, 100, 'none').call, '她出了 ✋'); // ui-zh-ok: the overlay's own registered line
  for (const hand of ['right', 'left'] as const) assert.equal(rpsOverlayModel(reveal, 100, hand).call, null, 'her raised hand shows it: the line stays quiet, as before');
  assert.equal(rpsOverlayModel(reveal, 100, 'later').call, null, 'not known yet: no line either');
});

test('a figure posed on another mesh than the one shown (the same figure object, its mesh changed) starts nothing: reach, offer, game', () => {
  const s = setup(() => true);
  s.figure.mesh = armBody(); // the same figure object; the window still poses the old mesh this frame
  assert.equal(s.games.startHands({ use: 'hold', style }), false, 'her reach');
  assert.equal(s.games.startGive(GIVE), false, 'the offer');
  assert.deepEqual(s.asked, [], 'no hand of a body that is not the one shown is asked');
});

test('each use bears only its own mark at run time (high five, hold, pinky; the offer and the game above)', () => {
  const marks = { 'high-five': 'highFive', hold: 'hold', pinky: 'pinky' } as const;
  for (const use of ['high-five', 'hold', 'pinky'] as const) {
    const s = setup(() => true);
    assert.equal(s.games.startHands({ use, style }), true);
    const frame = s.step(60);
    assert.deepEqual(marksOf(frame.hands.right), [marks[use]], use);
    assert.equal(aimMarkOf(frame.hands.right!), marks[use]);
  }
});

test('a PMX whose bones carry English names: the offer, the game and the reach find the same arm the engine is asked about', () => {
  const english = { '右腕': 'RightArm', '右ひじ': 'RightElbow', '右手首': 'RightWrist', '左腕': 'LeftArm', '左ひじ': 'LeftElbow', '左手首': 'LeftWrist',
    '右人指１': 'RightIndex1', '右中指１': 'RightMiddle1', '右小指１': 'RightLittle1', '左人指１': 'LeftIndex1', '左中指１': 'LeftMiddle1', '左小指１': 'LeftLittle1',
    '上半身': 'Spine', '頭': 'Head' };
  const s = setup(() => true, english);
  assert.equal(s.games.startGive(GIVE), true);
  assert.deepEqual(s.asked, ['right offer'], 'the right wrist (RightWrist) is found and asked about');
  assert.deepEqual(marksOf(s.step(60).hands.right), ['offer']);
  const r = setup(side => side === 'right', english);
  assert.equal(r.games.startHands({ use: 'high-five', style }), true);
  assert.deepEqual(marksOf(r.step(60).hands.right), ['highFive']);
});

test('the engine\'s arm reach finds the same English-named arm: her wave moves RightArm, RightElbow, RightWrist', async () => {
  const { ArmReach } = await import('../src/unbound/arm-reach');
  const english = { '右腕': 'RightArm', '右ひじ': 'RightElbow', '右手首': 'RightWrist', '右人指１': 'RightIndex1', '右中指１': 'RightMiddle1', '右小指１': 'RightLittle1' };
  for (const names of [{}, english]) {
    const reach = new ArmReach(armBody(names)), written = new Set<string>();
    reach.set({ left: null, right: { pose: 'wave-big', weight: 1, wave: 0.5 } });
    for (let i = 0; i < 60; i++) reach.advance(1 / 60);
    reach.apply(bone => written.add(bone.name));
    for (const name of ['右腕', '右ひじ', '右手首']) assert.ok(written.has((names as Record<string, string>)[name] ?? name), `${(names as Record<string, string>)[name] ?? name} is written`);
  }
});

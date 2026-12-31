// 2026-12-14 (DeepSeek C-560 一.1, 一.2, 一.3, 一.7; docs/claude/2026-12-14-codex-c520-t820.md): which of her hands the game shows is a
// state of the stage, read by the overlay every time it draws (right / left / none / not known yet), never a yes/no kept from the last view:
//  - a game begun before her body is known shows neither her hand nor the no-hand line; when the body loads, the reveal follows it;
//  - her model swapped mid-game (hand ↔ no hand): the line and her raised hand follow the body shown, and the new body's arm really rises;
//  - full screen's buttons sit below the hand the game actually raised (the left one on a body whose right hand cannot; English bone names);
//  - an offer whose model is swapped before its first frame is not held out by the new body with the old body's hand;
//  - the engine's arm reach writes a twist bone only when it sits in the arm's own chain.
// Synthetic body (tests/helpers/arm-body.ts); the bundled models' frame identity is measured with tests/helpers/high-five-run.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Quaternion, Scene, Vector3, type Bone, type SkinnedMesh } from 'three';
import { HerOutGames } from '../src/unbound/her/out-games';
import { WindowGames } from '../src/unbound/window-mode/window-games';
import { WindowView } from '../src/unbound/window-mode/window-view';
import { RpsOverlay } from '../src/initiative/RpsOverlay';
import { ArmReach } from '../src/unbound/arm-reach';
import { RPS_TIMING as T, type RpsPhase, type RpsView } from '../shared/initiative/rps';
import { setUiLanguage } from '../shared/foundation/ui-language';
import type { AimMark } from '../src/unbound/aim-marks';
import { armBody, boneOf } from './helpers/arm-body';

type Side = 'left' | 'right';
class Element {
  children: Element[] = []; className = ''; textContent = ''; hidden = false; disabled = false; type = ''; title = '';
  attrs: Record<string, string> = {}; dataset: Record<string, string> = {}; style: Record<string, string> = {}; onclick: (() => void) | null = null;
  classList = { toggle: () => {} };
  constructor(public tagName: string) {}
  append(...xs: Element[]) { this.children.push(...xs); }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  remove() {}
}
const doc = { createElement: (tag: string) => new Element(tag) };
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const paper = { hand: 'paper', intent: 'fair', nonce: 'n' } as const;
const rpsView = (phase: RpsPhase, revision: number, extra: Partial<RpsView> = {}): RpsView => ({ id: 'm1', revision, phase, round: 1, score: { her: 0, user: 0 },
  firstTo: 2, accepting: phase === 'ready' || phase === 'count', commitment: null, revealed: null, userHand: null, outcome: null, line: null, face: 'nervous',
  tease: null, beatMs: T.beatMs, phaseMs: 0, elapsedMs: 0, result: null, ...extra } as RpsView);
const READY = rpsView('ready', 1, { phaseMs: T.readyMs });
const REVEAL = rpsView('reveal', 2, { revealed: paper, userHand: 'rock', outcome: 'her', face: 'smug' });
const ENGLISH = { '右腕': 'RightArm', '右ひじ': 'RightElbow', '右手首': 'RightWrist', '左腕': 'LeftArm', '左ひじ': 'LeftElbow', '左手首': 'LeftWrist',
  '右人指１': 'RightIndex1', '右中指１': 'RightMiddle1', '右小指１': 'RightLittle1', '左人指１': 'LeftIndex1', '左中指１': 'LeftMiddle1', '左小指１': 'LeftLittle1',
  '上半身': 'Spine', '頭': 'Head' };

/** A body whose hands the engine's reach can carry the game on where `can(side)` (UnboundFigure.canAim, stood in for). */
function body(can: (side: Side) => boolean, names: Readonly<Record<string, string>> = {}) {
  const mesh: SkinnedMesh = armBody(names);
  const wrists = new Map<Bone, Side>([[boneOf(mesh, '右手首', names), 'right'], [boneOf(mesh, '左手首', names), 'left']]);
  return { mesh, names, canAim: (wrist: Bone, _mark: AimMark) => { const side = wrists.get(wrist); return !!side && can(side); } };
}
type Body = ReturnType<typeof body>;

/** Full screen's games (HerOutGames) as the page drives them, with the companion's game overlay on top (out-play.ts). */
async function play() {
  setUiLanguage('zh-CN');
  const camera = new PerspectiveCamera(30, 1, 0.1, 1000);
  camera.position.set(0, 11, -40); camera.lookAt(0, 11, 0); camera.updateMatrixWorld(true);
  let shown: Body | null = null;
  const out = new HerOutGames(new Scene(), () => ({ camera, width: 800, height: 800 }), () => shown);
  const root = new Element('div');
  let emit: (view: RpsView | null) => void = () => {};
  const overlay = new RpsOverlay(root as never, { rpsGet: async () => null, rpsThrow: async () => 'accepted', rpsRespond: async () => true,
    rpsEvents: callback => { emit = callback; return () => {}; } }, { stage: out.stage, document: doc as never, now: () => 0 });
  await overlay.init(); await flush();
  const box = root.children[0], callEl = box.children[0];
  return {
    out, camera, emit: (view: RpsView | null) => emit(view),
    load(next: Body | null) { shown = next; out.attach(next?.mesh ?? null); },
    /** n page frames: the games, her frame, then the buttons placed (out-play.ts place, every frame). */
    step(n: number) {
      let frame = out.frame(0, { pointer: null });
      for (let i = 0; i < n; i++) {
        frame = out.frame(1 / 60, { pointer: null }); out.after();
        overlay.place({ x: 400, y: 200, radius: 40, visible: true, raisedHand: out.raisedHand() }, 800, 800);
      }
      return frame;
    },
    call: () => callEl.hidden ? null : callEl.textContent,
    screen(bone: Bone) {
      const v = bone.getWorldPosition(new Vector3()).project(camera);
      return { x: (v.x + 1) / 2 * 800, y: (1 - v.y) / 2 * 800 };
    },
    dispose: () => overlay.dispose(),
  };
}

test('a game begun before her body is known shows neither her hand nor the no-hand line; when the body loads, the reveal follows it', async () => {
  for (const [can, expected] of [[() => false, '她出了 ✋'], [() => true, null]] as const) { // ui-zh-ok: the overlay's own registered line
    const p = await play();
    p.emit(READY); p.step(10); p.emit(REVEAL); p.step(10);
    assert.equal(p.call(), null, 'not known yet: no line (and no hand: there is no body)');
    assert.equal(p.out.raisedHand(), undefined);
    const b = body(can);
    p.load(b);
    const frame = p.step(120);
    assert.equal(p.call(), expected, expected ? 'a body with no hand for the game: the reveal shows her throw' : 'her hand shows it: no line');
    assert.equal(!!frame.hands.right?.rps, !expected, expected ? 'arms down' : 'her right hand rises');
    p.dispose();
  }
});

test('her model swapped mid-reveal: hand → no hand shows the line, no hand → hand drops it, and the new body\'s hand really rises', async () => {
  const p = await play();
  p.load(body(() => true)); p.step(1);
  p.emit(READY);
  let frame = p.step(120);
  assert.ok(frame.hands.right?.rps, 'her right hand is up for the game');
  p.emit(REVEAL); p.step(20);
  assert.equal(p.call(), null, 'her raised hand shows her throw');
  p.load(body(() => false));
  frame = p.step(20);
  assert.equal(p.call(), '她出了 ✋', 'no hand on the new body: the reveal shows her throw'); // ui-zh-ok: the overlay's own registered line
  assert.equal(frame.hands.left, null); assert.equal(frame.hands.right, null);
  const left = body(side => side === 'left');
  p.load(left);
  frame = p.step(120);
  assert.equal(p.call(), null, 'a hand again: the line goes');
  assert.ok(frame.hands.left?.rps, 'her left hand rises on the new body (its rig is rebuilt for it)');
  assert.equal(frame.hands.right, null);
  p.dispose();
});

test('full screen: the buttons sit below the hand the game raised, the left one on a body whose right hand cannot, and on English bone names', async () => {
  for (const [b, wrist, elbow] of [[body(side => side === 'left'), '左手首', '左ひじ'], [body(() => true, ENGLISH), '右手首', '右ひじ']] as const) {
    const p = await play();
    p.load(b); p.step(1);
    p.emit(READY); p.step(2);
    assert.equal(p.out.raisedHand(), undefined, 'not while her arm is still mostly down');
    p.step(120);
    const raised = p.out.raisedHand();
    const w = p.screen(boneOf(b.mesh, wrist, b.names)), e = p.screen(boneOf(b.mesh, elbow, b.names));
    assert.ok(raised, 'her raised hand is found');
    assert.ok(Math.abs(raised.x - w.x) < 0.01 && Math.abs(raised.y - w.y) < 0.01, `the ${wrist} the game raised (${JSON.stringify(raised)} vs ${JSON.stringify(w)})`);
    assert.ok(Math.abs(raised.elbowX - e.x) < 0.01 && Math.abs(raised.elbowY - e.y) < 0.01, 'and its elbow');
    p.emit(null); p.step(150);
    assert.equal(p.out.raisedHand(), undefined, 'the game over, the arm down');
    p.dispose();
  }
});

test('the companion window reports her raised hand with the face anchor while she plays (the buttons sit below it, as on the old stage)', () => {
  const reports: { raisedHand?: unknown }[] = [];
  const view = new WindowView({ clientWidth: 420, clientHeight: 640 } as never, { onFaceAnchor: (point: { raisedHand?: unknown }) => reports.push(point) } as never, { cameraSet() {} });
  view.camera.position.set(0, 11, -40); view.camera.lookAt(0, 11, 0); view.camera.updateMatrixWorld(true);
  const b = body(() => true), head = boneOf(b.mesh, '頭');
  let arm: { elbow: Vector3; wrist: Vector3 } | null = null;
  view.reportFaceAnchor(0, head, () => arm);
  arm = { elbow: new Vector3(-2, 11.4, 0), wrist: new Vector3(-3, 12.5, 0) };
  view.reportFaceAnchor(1000, head, () => arm);
  assert.equal(reports.length, 2);
  assert.equal(reports[0].raisedHand, undefined, 'no game: no raised hand');
  const raised = reports[1].raisedHand as { x: number; y: number; elbowX: number; elbowY: number };
  const at = (p: Vector3) => { const v = p.clone().project(view.camera); return { x: (v.x + 1) / 2 * 420, y: (1 - v.y) / 2 * 640 }; };
  assert.ok(raised && Math.abs(raised.x - at(arm.wrist).x) < 0.01 && Math.abs(raised.elbowY - at(arm.elbow).y) < 0.01, JSON.stringify(raised));
});

test('an offer whose model is swapped before its first frame is not held out by the new body with the old body\'s hand: interrupted, once', () => {
  const a = body(() => true), b = body(() => false);
  let shown = a;
  const games = new WindowGames(new Scene(), () => shown);
  const frame = () => { const f = games.frame(1 / 60, { mesh: shown.mesh, pointer: { x: 0, y: 0 }, follow: false, camera: null }); games.after(null); return f; };
  frame();
  const outcomes: string[] = [];
  assert.equal(games.startGive({ id: 'g1', stage: 'hand', prop: 'snack', playful: false, picture: null, waitMs: 8000 }, (_, outcome) => outcomes.push(outcome)), true);
  shown = b; // a character switch lands before the offer's first frame
  let last = frame();
  for (let i = 0; i < 60; i++) last = frame();
  assert.deepEqual(outcomes, ['interrupted'], 'the host hears the offer ended, once');
  assert.equal(last.hands.right, null, 'her right hand (which this body cannot raise) is not held out');
  assert.equal(games.takeGive(), false, 'a click counts for nothing');
});

test('the engine\'s arm reach writes a twist bone only when it sits in the arm\'s own chain (English names found through the alias table too)', () => {
  const twists = { '右腕捩': 'RightArmTwist', '右手捩': 'RightWristTwist', '左腕捩': 'LeftArmTwist', '左手捩': 'LeftWristTwist' };
  for (const [names, twist, written] of [[{ ...ENGLISH, ...twists }, 'chain', true], [{ ...ENGLISH, ...twists }, 'stray', false], [{}, 'chain', true], [{}, 'stray', false]] as const) {
    const mesh = armBody(names, { twist }), reach = new ArmReach(mesh), touched = new Set<string>();
    reach.set({ left: null, right: { pose: 'wave-big', weight: 1, wave: 0.5 } });
    for (let i = 0; i < 60; i++) reach.advance(1 / 60);
    mesh.updateMatrixWorld(true);
    reach.apply(bone => touched.add(bone.name));
    const label = `${Object.keys(names).length ? 'English' : 'MMD'} names, ${twist}`;
    assert.ok(touched.has((names as Record<string, string>)['右腕'] ?? '右腕'), `${label}: the arm is written`);
    for (const name of ['右腕捩', '右手捩']) {
      const shown = (names as Record<string, string>)[name] ?? name, bone = boneOf(mesh, name, names);
      assert.equal(touched.has(shown), written, `${label}: ${shown} ${written ? 'is' : 'is not'} written`);
      if (!written) assert.ok(bone.quaternion.equals(new Quaternion()), `${label}: ${shown} keeps its pose`);
    }
  }
});

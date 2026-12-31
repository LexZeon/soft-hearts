/**
 * Who has her face and head at a moment, and when a passing answer is dropped (docs/claude/2026-12-23-review-tap-taste.md): a tap, the face
 * after it, the taste face, her sleep, a game, a change of character.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { WindowStageInputs } from '../src/unbound/window-mode/window-stage-inputs';
import { WindowFace, type WindowFaceEnv } from '../src/unbound/window-mode/window-face';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import { NO_LIFE } from '../src/unbound/window-mode/window-proc-life';
import { TapMove, type TapMoveGates } from '../src/unbound/window-mode/window-tap-move';
import { PetInteraction } from '../src/mood/PetInteraction'; // no-pet-ok: existing input name
import { TapWatch } from '../src/mood/tap-watch';
import { MoodTouchSession, type LocalMoodInput } from '../src/mood/touch-session';
import { TouchBrain } from '../electron/mood/touch/brain';
import { createReactions, type ReactionMoodPort } from '../electron/mood/reactions/wiring';
import type { TapSpot } from '../shared/behaviors/touch-response/tap-move';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { DOWN_SHAPES, readTasteFaceCue, type TasteFaceCue } from '../shared/behaviors/taste-face';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import type { MoodView } from '../shared/mood/mood-runtime';
import type { CompanionTapReport } from '../shared/mood';
import { faceView, syntheticRig } from './helpers/window-face-fixture';
import { steadyClock } from './helpers/steady-clock';
import { stamped } from './helpers/stamped';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false, heightM: 1.6 };
const GO: TapMoveGates = { off: false, head: false, face: false, speaking: false, body: false };
const usual = { shy: 50, clingy: 50, lively: 50, restrained: 50 };
const shoulder: TapSpot = { x: 0.5, y: -0.9, body: true, side: 'left' };
const calm = () => faceView({ primary: 'calm', companion: null, values: { D: 50, O: 50, E: 50, N: 50, C: 50 } });
const run = (face: WindowFace, frames: number, over: Partial<WindowFaceEnv> = {}) => { let out = face.frame(1 / 30, { ...env, ...over }); for (let i = 1; i < frames; i++) out = face.frame(1 / 30, { ...env, ...over }); return out; };
const faceOf = () => { const face = new WindowFace(); face.attach(syntheticRig({ morphNames: ['見開き', '口角下げ'] })); face.setMood(calm()); return face; };
const tapped = (id: string, at = Date.now()) => ({ ...calm(), touchFace: touchFaceView(id, 'click', 'beam', at, 2_500, 'head') }) as ReturnType<typeof faceView>;

test('a tap she may not answer is dropped at once, not started when she may again; only the cheek press is waited for', () => {
  const move = new TapMove();
  move.start(shoulder, usual);
  assert.equal(move.frame(1 / 60, { ...GO, off: true }, null), null);
  assert.equal(move.frame(1 / 60, GO, null), null, 'the old tap does not begin when she is free');
  const made = new TapMove();
  made.frame(1 / 60, { ...GO, off: true }, null);
  made.start(shoulder, usual);
  assert.equal(made.active, false, 'made while off: nothing from the start');
  const cheek = new TapMove();
  cheek.start(shoulder, usual);
  assert.equal(cheek.frame(1 / 60, { ...GO, pressed: true }, null), null);
  assert.ok(cheek.frame(1 / 60, GO, null), 'the release came a frame late: she answers');
});

for (const [name, view, over] of [['asleep', faceView({ phase: 'asleep', F: 0.95 }), {}], ['in a game', calm(), { armsHeld: true }]] as const) {
  test(`a tap on her face ${name} does not poke her cheek`, () => {
    const camera = new PerspectiveCamera(32, 400 / 600, 0.1, 3000);
    camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
    let pokes = 0;
    const face = faceOf(); face.setMood(view); run(face, 2, over);
    const stage = { disposed: false, gameView: () => ({ camera, width: 400, height: 600 }), face,
      body: { figure: { head: { localToWorld: (v: Vector3) => v.clone() }, face: null, heightM: 1.6, trySoft: () => { pokes++; return true; } } },
      lively: { style: { values: usual } }, arbiter: { touched() {} }, pace: { wake() {} }, moodView: view };
    (WindowStageInputs.prototype as unknown as { tapAnswer: (this: unknown, x: number, y: number, hit: { part: string; side: null }) => void })
      .tapAnswer.call(stage, 200, 300, { part: 'face', side: null });
    assert.equal(pokes, 0);
  });
}

test('a tap face ends when the window is hidden; it is not there when she is back', () => {
  const face = faceOf(); face.setMood(tapped('hide-1'));
  const before = run(face, 16);
  assert.ok(Math.max(before.expr.smileEyes ?? 0, before.expr.mouthSmile ?? 0, before.lids) > 0.05);
  face.hide();
  const after = run(face, 10);
  const plain = faceOf(); const usualFace = run(plain, 10);
  assert.equal(after.lids, 0);
  assert.ok(Math.abs((after.expr.mouthSmile ?? 0) - (usualFace.expr.mouthSmile ?? 0)) < 0.02);
});

test('during a game a tap face and a taste leave her head alone', () => {
  const plain = faceOf(), tap = faceOf(); tap.setMood(tapped('game-1'));
  const a = run(plain, 16, { armsHeld: true }), b = run(tap, 16, { armsHeld: true });
  assert.ok(Math.abs(a.head.roll - b.head.roll) < 1e-9 && Math.abs(a.head.pitch - b.head.pitch) < 1e-9, `${a.head.roll} ${b.head.roll}`);
  const taste = faceOf(), control = faceOf(); run(taste, 15); run(control, 15);
  assert.equal(taste.taste.play({ id: 'g', kind: 'taste', taste: 'disliked', way: 'wince', side: 1, strength: 1 }), true);
  run(taste, 30); run(control, 30);
  const c = run(control, 1, { armsHeld: true }), d = run(taste, 1, { armsHeld: true });
  assert.ok((d.expr.sad ?? 0) > 0.5, 'her face still shows the taste');
  assert.ok(Math.abs(c.head.pitch - d.head.pitch) < 1e-9 && Math.abs(c.head.yaw - d.head.yaw) < 1e-9);
});

const cue: TasteFaceCue = { id: 'taste-1', kind: 'taste', taste: 'disliked', way: 'wince', side: 1, strength: 1 };

test('falling asleep ends the taste face at once, and what no spring carries fades without a step', () => {
  const face = faceOf(); run(face, 15);
  assert.equal(face.taste.play(cue), true);
  assert.ok((run(face, 36).exprNamed[DOWN_SHAPES] ?? 0) > 0.5);
  face.setMood(faceView({ primary: 'calm', companion: null, phase: 'asleep', F: 0.95 }));
  const first = run(face, 1);
  assert.equal(first.exprNamed[DOWN_SHAPES] ?? 0, 0);
  assert.equal(first.expr.sad ?? 0, 0);
  // Her smiling eyes are a performed blink, drawn as given.
  const smiling = faceOf(); run(smiling, 15);
  assert.equal(smiling.taste.play({ ...cue, id: 'taste-2', taste: 'loved', way: 'beam' }), true);
  let last = 0; for (let i = 0; i < 36; i++) last = Math.max(0, run(smiling, 1).blink ?? 0);
  assert.ok(last > 0.5, `her eyes are smiling shut (${last})`);
  smiling.setMood(faceView({ primary: 'calm', companion: null, phase: 'asleep', F: 0.95 }));
  for (let i = 0; i < 15; i++) { const now = run(smiling, 1).blink ?? 0; assert.ok(last - now <= (1 / 30) / 0.3 + 1e-9, `a step: ${last} to ${now}`); last = now; }
  assert.equal(last, 0);
});

test('while a taste face plays, procedural life does not lay its face over it, and has her face again after', () => {
  const face = faceOf();
  const view = calm(); face.setMood(view);
  const lively = new WindowLiveliness(() => {});
  (lively.life as unknown as { frame: () => unknown }).frame = () => ({ ...NO_LIFE, active: true, expr: { mouthSmile: 0.5, smileEyes: 0.5 } });
  const figure = { mesh: { skeleton: { bones: [] } }, heightM: 1.6, heightUnits: 20, head: null, face: null, report: undefined, walking: false,
    gazeShown: { head: { yaw: 0, pitch: 0 }, eyes: { yaw: 0, pitch: 0 } }, setBreath() {}, setStyleFloor() {}, setGait() {}, holdPose() {} };
  const body = { figure, life: { naturalBlink: 0 }, setStyleFloor() {}, frame() {} } as unknown as Parameters<WindowLiveliness['frame']>[1];
  const input = { view, rig: syntheticRig(), env, pointer: { x: 0, y: 0 }, eyes: null, follow: false, pat: false, breath: 0.5,
    pulled: false, handHeld: false, adjusting: false, thinking: false, camera: null as never, lift: 0, width: 400, height: 600, scene: new Scene() };
  lively.frame(1 / 30, body, face, input);
  assert.equal(face.taste.play(cue), true);
  let frame = lively.frame(1 / 30, body, face, input);
  for (let i = 0; i < 36; i++) frame = lively.frame(1 / 30, body, face, input);
  assert.equal(face.taste.state?.phase, 'playing');
  assert.equal(frame.expr.mouthSmile ?? 0, 0);
  assert.equal(frame.expr.smileEyes ?? 0, 0);
  for (let i = 0; i < 90; i++) frame = lively.frame(1 / 30, body, face, input);
  assert.ok((frame.expr.mouthSmile ?? 0) >= 0.5, 'hers again');
});

const CHEEKS = [{ side: 'left' as const, x: 80, y: 125, axisXX: 12, axisXY: 0, axisYX: 0, axisYY: 14, referenceWidth: 100 }];
function cheekSurface(t: TestContext) {
  let now = 1000;
  const view = Object.assign(new EventTarget(), { performance: { now: () => now } });
  const node = () => ({ style: { setProperty() {}, getPropertyValue: () => '', getPropertyPriority: () => '', removeProperty: () => '' }, dataset: {}, append() {}, remove() {}, setAttribute() {} });
  const owner = Object.assign(new EventTarget(), { defaultView: view, hidden: false, body: node(), documentElement: node(), createElement: node });
  const held = new Set<number>();
  const surface = Object.assign(new EventTarget(), { ownerDocument: owner, style: node().style, getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 400 }),
    setPointerCapture: (id: number) => { held.add(id); }, hasPointerCapture: (id: number) => held.has(id), releasePointerCapture: (id: number) => { held.delete(id); } });
  const sent: LocalMoodInput[] = [], taps: CompanionTapReport[] = [], timers: (() => void)[] = [];
  const session = new MoodTouchSession(input => sent.push(input), { set: callback => { timers.push(callback); return callback; }, clear: handle => { const i = timers.indexOf(handle as () => void); if (i >= 0) timers.splice(i, 1); } });
  const input = new PetInteraction(surface as unknown as HTMLElement, { // no-pet-ok: existing input name
    getHeadRegion: () => ({ x: 100, y: 70, radius: 25, referenceWidth: 100, cheeks: CHEEKS }), blocksCheekStart: () => false, blocksPoint: () => false, canInteract: () => true,
    onFeedback() {}, onState: state => session.state(state), onEvent: event => session.event(event) });
  // The companion's own wiring of a tap (MoodCompanion.ts).
  const watch = new TapWatch(surface as unknown as HTMLElement, { canTouch: () => true, blocks: () => false, hit: () => ({ part: 'face', side: null }),
    send: report => { session.tapped(); taps.push(report); } }, () => now);
  t.after(() => { input.dispose(); watch.dispose(); session.dispose(); });
  const send = (type: string, x: number, y: number, ms: number) => {
    now += ms;
    surface.dispatchEvent(Object.assign(stamped(new Event(type, { cancelable: true }), now), { pointerId: 7, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y }));
  };
  return { send, sent, taps, timers };
}
const phases = (sent: LocalMoodInput[]) => sent.map(item => item.type === 'phase' ? item.phase : item.type);

test('a tap on her cheek: the pinch it opened at the press ends with the release, not after the tail', t => {
  const { send, sent, taps, timers } = cheekSurface(t);
  send('pointerdown', 80, 125, 600);
  assert.deepEqual(phases(sent), ['cheek'], 'a held cheek is a pinch from the press, as before');
  send('pointerup', 80, 125, 90);
  assert.equal(taps.length, 1);
  assert.deepEqual(phases(sent), ['cheek', 'idle']);
  assert.equal(timers.length, 0);
});

test('a cheek held past a click is a pinch: no tap, and its end keeps the tail', t => {
  const { send, sent, taps, timers } = cheekSurface(t);
  send('pointerdown', 80, 125, 600); send('pointerup', 80, 125, 700);
  assert.equal(taps.length, 0);
  assert.deepEqual(phases(sent), ['cheek']);
  assert.equal(timers.length, 1);
});

const mind = (characterId = 'a') => ({ characterId, expressions: true, developerMode: false, token: 't', revision: 1,
  snapshot: { primary: 'calm', companion: null, values: { D: 50, O: 50, E: 50, N: 50, C: 50 }, phase: 'idle', boredom: 20, longing: 20 },
  parameters: structuredClone(DEFAULT_MOOD_PARAMETERS), fatigue: { phase: 'awake', A: 10 } }) as unknown as MoodView;

test('the face picked for the pinch a tap opened is not one she showed', () => {
  let now = 10_000;
  const view = mind();
  const brain = new TouchBrain({ mood: () => ({ get: () => view, lift: () => true, touchAttention: () => true, touchFaceChanged() {} }), dispositions: () => ({}) as never,
    random: () => 0.5, clock: () => now, timers: { set: () => 0, clear() {} } });
  const marks = () => (brain as unknown as { faceMarks: Map<string, { id: string; at: number }[]> }).faceMarks.get('a') ?? [];
  brain.moodPort.started!('pinch', 's1', 'a');
  assert.equal(marks().length, 1);
  now += 90;
  brain.touch({ kind: 'click', part: 'face', side: null, where: 'pet', at: now }); // no-pet-ok: existing name
  assert.equal(marks().length, 1, 'only the click\'s');
  assert.equal(marks()[0].at, now);
  // A pinch that was one keeps its mark.
  now += 60_000; brain.moodPort.started!('pinch', 's2', 'a'); brain.moodPort.contacted!('pinch', now, 'a', 's2');
  const kept = marks().length; now += 200;
  brain.touch({ kind: 'click', part: 'face', side: null, where: 'pet', at: now }); // no-pet-ok: existing name
  assert.ok(marks().length > kept);
});

test('a new character chooses her first snack face freely, not avoiding the last character\'s way', async () => {
  const current = { characterId: 'one', expressions: true, snapshot: { primary: 'calm', values: { D: 50, O: 50, E: 50, N: 50, C: 50 }, phase: 'idle',
    intensity: { ...DEFAULT_MOOD_PARAMETERS.intensity, expression: 50 }, blush: null }, parameters: structuredClone(DEFAULT_MOOD_PARAMETERS), fatigue: { phase: 'awake' } };
  const mood: ReactionMoodPort = { get: () => current as unknown as MoodView, isTestMoodActive: () => false, setReactionPort: () => {}, reactionBlush: () => ({ done: true }), lift: () => {} };
  const cues: unknown[] = [];
  const app = createReactions({ directory: () => null, defaultEnabled: false, mood: () => mood, persona: () => '', petVisible: () => true, available: () => true, // no-pet-ok: existing option name
    actions: () => null, stage: sent => { cues.push(sent); return true; }, ask: async () => '{}', host: { random: () => 0 } });
  app.taste('one', 'snack-a', 'loved');
  current.characterId = 'two';
  app.taste('two', 'snack-b', 'loved');
  assert.deepEqual(cues.map(sent => readTasteFaceCue(sent)?.way), ['shine', 'shine']);
  await app.dispose();
});

// 偷看你，被你抓到了 in the small window's own frame loop on the real bundled models (docs/claude/2026-12-23-caught-looking.md): her head stays
// aside while her eyes come to you, she looks away when you stop your cursor on her, and nothing jumps at 60 and 30 frames a second.
import test from 'node:test';
import assert from 'node:assert/strict';
import { caughtMay, WindowCaughtLooking, type CaughtGates } from '../src/unbound/window-mode/window-caught-looking';
import type { WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { caughtRun, type CaughtPlan } from './helpers/window-caught-run';
import { NO_LIFE_OVERLAY } from '../src/unbound/window-mode/window-arbiter';
import { faceView } from './helpers/window-face-fixture';
import { UnboundWindowStage } from '../src/unbound/window-mode/window-stage';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import { listenOver } from '../src/unbound/window-mode/window-listening';
import { NOT_LISTENING } from '../shared/behaviors/graded-listening/interface';
import type { CaughtBeat } from '../shared/behaviors/caught-looking';

const deg = (rad: number) => Math.abs(rad * 180 / Math.PI), mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
const ON = { x: 0.05, y: -0.1 };
const catching: CaughtPlan = { cursor: (_t, beat, since) => beat === 'own' || beat === 'idle' || beat === 'peek' && since < 5 ? null : ON, random: () => 0.35 };

for (const model of ['Gene', 'Mumi', 'One'] as const) test(`${model}: only her eyes come to you; caught, she turns away and comes back, without a jump`, async () => {
  for (const fps of [60, 30]) {
    const off = await caughtRun(model, fps, { on: false }), r = await caughtRun(model, fps, catching), tag = `${model} ${fps}`;
    assert.equal(off.shots.every(s => s.weight === 0 && s.beat === 'idle'), true);
    const looking = r.of('peek').filter(s => s.t > r.of('peek')[0]!.t + 3), face = mean(looking.map(s => deg(s.face))), eyes = mean(looking.map(s => deg(s.eyes)));
    const away = Math.max(...r.of('pretend').map(s => deg(s.eyes)));
    if (process.env.CAUGHT_PRINT) console.log(tag, 'face', face.toFixed(1), 'eyes', eyes.toFixed(1), 'away', away.toFixed(1), 'jerk', r.jerk.toFixed(2), 'off', off.jerk.toFixed(2), 'head', r.headPx.toFixed(0));
    // One's eyes hardly turn in her head (her file's own limits): there her head brings the look over instead, from well aside.
    if (model === 'One') assert.ok(deg(r.of('own').at(-1)!.face) > 12 && face < 6, `${tag}: her head comes to you (${face.toFixed(1)}°)`);
    else assert.ok(face > 7 && eyes < 0.6 * face, `${tag}: her head stays aside (${face.toFixed(1)}°)`);
    assert.ok(eyes < 5.5, `${tag}: her eyes are on you (${eyes.toFixed(1)}°)`);
    assert.ok(away > 22, `${tag}: she looks away (${away.toFixed(1)}°)`);
    assert.ok(r.of('flee').at(-1)!.blush > 0.2 && off.shots.every(s => s.blush === 0), `${tag}: she blushes`);
    assert.deepEqual(r.events, ['blush', 'met'], tag);
    assert.ok(mean(r.of('met').slice(-20).map(s => deg(s.eyes))) < 6, `${tag}: your eyes meet`);
    assert.ok(r.jerk < 0.6, `${tag}: her head's largest change of movement ${r.jerk.toFixed(2)} px in a thirtieth, ${off.jerk.toFixed(2)} without it, on a head of ${r.headPx.toFixed(0)} px`);
  }
});

test('your cursor stops at the edge of her face and never moves again: when she looks back you are still there', async () => {
  for (const model of ['Gene', 'Mumi'] as const) for (const x of [-0.44, 0.44]) for (const seed of [0.35, 0.75]) {
    const r = await caughtRun(model, 30, { pinned: true, character: { shy: 50, lively: 90 }, random: () => seed, cursor: (_t, beat, since) => beat === 'own' || beat === 'idle' || beat === 'peek' && since < 5 ? null : { x, y: -0.12 } });
    if (process.env.CAUGHT_PRINT) console.log(model, x, seed, r.manner, [...new Set(r.shots.map(s => s.beat))].join(), r.events.join());
    assert.equal(r.of('relieved').length, 0, `${model} ${x} ${seed}`); assert.ok(r.events.includes('met'), `${model} ${x} ${seed}: ${r.events}`);
  }
});

test('one of her own small things does not cut the scene short, and waits its turn: one thing at a time reads', async () => {
  const small = { ...NO_LIFE_OVERLAY, rate: 0.6 };
  const during = await caughtRun('Gene', 30, { ...catching, input: (_t, beat) => beat === 'flee' || beat === 'pretend' ? { ownLife: small } : {} });
  assert.ok(during.of('met').length > 0, 'the whole scene plays');
  const first = await caughtRun('Gene', 30, { ...catching, input: t => t < 6 ? { ownLife: small } : {} });
  assert.ok(first.of('own')[0]!.t >= 6, 'she finishes her own small thing first');
  assert.ok(during.held && first.held, 'none starts while she is stealing a look');
  const leaning = await caughtRun('Gene', 30, { ...catching, input: (_t, beat) => beat === 'flee' ? { ownLife: { ...small, lean: 0.05 } } : {} });
  assert.equal(leaning.of('met').length, 0, 'you began to write to her: she listens');
  // In a call your voice is only a glance until you have finished (2026-12-23, the real app: she went on pretending to be busy while you spoke).
  for (const at of ['peek', 'pretend'] as const) {
    const spoken = await caughtRun('Gene', 30, { ...catching, input: (_t, beat) => beat === at ? { ownLife: listenOver(NO_LIFE_OVERLAY, { ...NOT_LISTENING, phase: 'glance', level: 1, eyes: 0.6 }, 0) } : {} });
    assert.equal(spoken.of('met').length, 0, `your voice at ${at}: she is with you`); assert.ok(spoken.jerk < 0.6, `${at} ${spoken.jerk}`);
  }
});

test('off, or with nothing playing, her frame is the very same object', () => {
  const frame = { expr: {} } as unknown as WindowFaceFrame, view = faceView({ primary: 'calm' });
  (view as any).herLife = { activity: 'company', userFocus: 1 };
  const input = { view, character: { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 }, rig: null, gates: free, touched: false, spot: null, eyes: true, facing: 0, arms: true };
  const off = new WindowCaughtLooking(Math.random, () => false); assert.equal(off.soon(), false, 'off as shipped: a test cannot start it either');
  off.script.soon(); for (let t = 0; t < 7200; t++) assert.equal(off.frame(1, input, frame), frame);
  const on = new WindowCaughtLooking(Math.random, () => true); for (let k = 0; k < 600; k++) assert.equal(on.frame(1 / 60, input, frame), frame, 'waiting changes nothing');
  assert.equal(new WindowCaughtLooking().soon(), false, 'the shipped switch is off');
});

const free: CaughtGates = { shown: true, asleep: false, talking: false, facePicked: false, headPicked: false, adjusting: false, pulled: false, playing: false, music: false, acting: false, still: false, feeding: false, listening: false };
test('a model without eye bones: her head comes over and goes away instead; her look is not touched', () => {
  const frame = { expr: {}, exprNamed: {}, head: { pitch: 0, yaw: 0, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 }, hands: null, softLids: 0, gaze: { pull: 0, x: 0, y: 0, strength: 1, allowed: true, eyeYaw: 0, eyePitch: 0 } } as unknown as WindowFaceFrame, view = faceView({ primary: 'calm' });
  const her = new WindowCaughtLooking(() => 0.35, () => true), yaw: Record<string, number> = {};
  for (let k = 0; k < 60 * 20; k++) {
    if (k === 1) her.soon();
    const beat = her.script.beat, spot = beat === 'idle' || beat === 'own' || beat === 'peek' && k < 60 * 9 ? null : ON;
    const out = her.frame(1 / 60, { view, character: { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 }, rig: null, gates: free, touched: false, spot, eyes: false, facing: 0, arms: true }, frame);
    yaw[her.script.beat] = deg(out.head.yaw + (out.neck?.yaw ?? 0)); assert.equal(Math.abs(out.gaze.eyeYaw), 0);
  }
  assert.ok(yaw.own! > 10 && yaw.peek! < 3 && yaw.pretend! > 15, JSON.stringify(yaw));
});

test('never while she speaks, sleeps, is hurt, is held, plays or dances', () => {
  const view = faceView({ primary: 'calm' });
  assert.equal(caughtMay(view, free), true);
  for (const key of Object.keys(free) as (keyof CaughtGates)[]) assert.equal(caughtMay(view, { ...free, [key]: !free[key] }), false, key);
  assert.equal(caughtMay(null, free), false);
  assert.equal(caughtMay(faceView({ expressions: false }), free), false, 'her automatic expressions are off');
  assert.equal(caughtMay({ ...view, snapshot: { ...view.snapshot, hurt: { cause: 'words' } } } as never, free), false, 'hurt: that look back is its own');
  assert.equal(caughtMay({ ...view, herLife: { activity: 'watching' } } as never, free), false, 'watching with you');
  assert.equal(caughtMay({ ...view, fatigue: { A: 0.9, sleeping: true } } as never, free), false);
});

/** The scene without a model, frame by frame; `each` may change what the window says at a beat. */
const blankFrame = { expr: {}, exprNamed: {}, head: { pitch: 0, yaw: 0, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 }, hands: null, softLids: 0, gaze: { pull: 0, x: 0, y: 0, strength: 1, allowed: true, eyeYaw: 0, eyePitch: 0 } } as unknown as WindowFaceFrame;
type Said = { gates?: Partial<CaughtGates>; touched?: boolean; snapshot?: object; spot?: typeof ON | null };
function playWindow(her: WindowCaughtLooking, seconds: number, each: (beat: CaughtBeat, since: number) => Said): CaughtBeat[] {
  const view = faceView({ primary: 'calm' }), beats: CaughtBeat[] = []; let was: CaughtBeat = her.script.beat, since = 0;
  for (let k = 0; k < seconds * 60; k++) {
    const said = each(her.script.beat, since);
    her.frame(1 / 60, { view: { ...view, snapshot: { ...view.snapshot, ...said.snapshot } } as never, character: { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 }, rig: null,
      gates: { ...free, ...said.gates }, touched: said.touched === true, spot: said.spot ?? null, eyes: true, facing: 0, arms: true }, blankFrame);
    since = her.script.beat === was ? since + 1 / 60 : 0; if (her.script.beat !== was) beats.push(was = her.script.beat);
  }
  return beats;
}

const asked = () => { const her = new WindowCaughtLooking(() => 0.35, () => true); playWindow(her, 0.1, () => ({})); her.soon(); return her; }; // her character is known first

test('you click or stroke her while she looks: she answers that first, then owns up; somebody else needing her still ends it', () => {
  // The app's own answers (2026-12-23, the real app): a click plays an act with no phase; a pat is the phase 'rua' and a cue that stays a while.
  const answers: Record<string, Said> = { click: { gates: { acting: true } }, pat: { snapshot: { phase: 'rua', cue: { kind: 'satisfied' } } }, cheek: { snapshot: { phase: 'cheek' } } };
  for (const [name, answer] of Object.entries(answers)) {
    const her = asked(); let hand = 0;
    const told: string[] = []; her.onEvent = e => told.push(e);
    const beats = playWindow(her, 30, (beat, since) => beat === 'peek' && since > 3 || beat === 'touched' ? { ...answer, touched: hand++ < 40, ...(hand > 150 ? { gates: {}, snapshot: {} } : {}) } : {});
    assert.deepEqual(beats, ['own', 'peek', 'touched', 'met', 'ease', 'idle'], name);
    assert.deepEqual(told, ['blush', 'met'], `${name}: her mood hears it as when your cursor catches her`);
  }
  const spoke = asked();
  assert.deepEqual(playWindow(spoke, 30, (beat, since) => beat === 'touched' ? { touched: true, gates: { acting: true, talking: since > 0.2 } } : { touched: beat === 'peek' && since > 3 }), ['own', 'peek', 'touched', 'ease', 'idle'], 'she begins to speak');
  const act = asked();
  assert.deepEqual(playWindow(act, 30, (beat, since) => ({ gates: { acting: beat === 'peek' && since > 3 } })), ['own', 'peek', 'ease', 'idle'], 'an act nobody touched her for');
});

test('out of sight or another body: a look under way is over, and coming back does not go on with it; how long ago she looked stays', () => {
  for (const away of ['hidden', 'model'] as const) {
    const lively = new WindowLiveliness(), her = asked(); (lively as any).caught = her;
    playWindow(her, 14, (beat, since) => ({ spot: beat === 'own' || beat === 'idle' || beat === 'peek' && since < 5 ? null : ON }));
    assert.ok(['pretend', 'second', 'met'].includes(her.script.beat), her.script.beat);
    const noop = () => {}, bare = { lively, disposed: false, options: {}, face: { hide: noop, attach: noop, beats: {} }, visibilityChanged: noop, games: { clearGive: noop }, physics: { attach: noop }, pull: { forget: noop }, motions: { attach: noop }, ownLife: { attach: noop },
      reactions: { reset: noop }, blush: { clear: noop }, mouthLog: { reset: noop }, idleHold: { attach: noop }, view: {}, renderer: { domElement: { style: {} } }, lidFollow: { forget: noop }, tools: { modelGone: noop, modelCleared: noop } };
    if (away === 'hidden') UnboundWindowStage.prototype.setVisible.call(bare as never, false); else (UnboundWindowStage.prototype as any).clearModel.call(bare);
    assert.equal(her.active, false, away); assert.equal(her.script.blush, 0); assert.deepEqual(her.script.takeEvents(), []);
    assert.ok(Object.values(her.script.pose).every(v => v === 0), 'nothing of it on the next body');
    assert.deepEqual(playWindow(her, 20, () => ({ spot: ON })), [], away);
    assert.equal((her.script as any).times.length, 1, 'the catch is still remembered'); assert.ok((her.script as any).lastAt >= 0, 'the next look is no sooner for it');
  }
});

test('a cursor resting on her face to catch her is no hand held out: her hand does not come across her face in the middle of it', () => {
  const near = (hasCursor: boolean) => UnboundWindowStage.prototype.handsNear.call({ lively: { caught: { hasCursor } }, games: { handsNear: () => true }, gameView: () => ({ camera: null }) } as never);
  assert.equal(near(true), false); assert.equal(near(false), true);
  // Nor right after it, while the cursor that caught her is still there (the real app: her arm lay over her face six seconds later).
  const her = asked(); assert.equal(her.hasCursor, false);
  let came = false; playWindow(her, 40, (beat, since) => ({ spot: (came ||= beat === 'peek' && since > 3) ? ON : null }));
  assert.equal(her.active, false); assert.equal(her.hasCursor, true, 'you have not gone');
  playWindow(her, 0.1, () => ({ spot: null })); assert.equal(her.hasCursor, false, 'you have');
});

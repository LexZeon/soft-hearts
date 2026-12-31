/**
 * Her sleeping head pose and her small idle head tilt, over her default stand (follow-up of C-578 / Codex X-1132, docs/claude/2026-12-14-performance-layer-step1.md).
 * The bundled default stand moves her head a hair, so the face's raw head block is on nearly all the time in the window. Her own layers that give way to
 * "someone holds her head" read it through one rule (window-face-rig.ts headHeld: a picked motion holds her head, her default stand does not). The
 * sleeping pose (window-sleep.ts) and the tilt (window-proc-life.ts) still read the raw block, so on a default stand she never put her chin down
 * asleep and never tilted her head. Real Gene frame loop at 60 and 30 fps (tests/helpers/window-perf-run.ts); a picked head motion and a pull still take both.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { perfRun, type PerfFrame, type PerfScript } from './helpers/window-perf-run';
import { headHeld } from '../src/unbound/window-mode/window-face-rig';
import type { WindowFace } from '../src/unbound/window-mode/window-face';

const REPORT = process.env.TEST_REPORT === '1';
const report = (line: string) => { if (REPORT) console.log(line); };
const peak = (frames: readonly PerfFrame[], from: number, value: (f: PerfFrame) => number) => Math.max(...frames.filter(f => f.t >= from).map(f => Math.abs(value(f))));

test('the one rule: a picked motion holds her head, her default stand does not, absent falls back to the face', () => {
  assert.equal(headHeld(true, false), false);
  assert.equal(headHeld(false, true), true);
  assert.equal(headHeld(true, undefined), true);
  assert.equal(headHeld(false, undefined), false);
});

const ASLEEP: PerfScript = { phase: () => 'asleep', sleepCard: true };
for (const fps of [60, 30]) {
  test(`${fps} fps: asleep over her default stand her chin goes down; a picked head motion or a pull still holds it`, { timeout: 900_000 }, async () => {
    const seconds = 10, pulled: [number, number][] = [[0, seconds + 1]];
    const none = await perfRun(fps, seconds, { ...ASLEEP }); // no stand blocks at all: the baseline of the rule
    const stand = await perfRun(fps, seconds, { ...ASLEEP, stand: 'default' });
    const picked = await perfRun(fps, seconds, { ...ASLEEP, stand: 'picked' });
    const pull = await perfRun(fps, seconds, { ...ASLEEP, stand: 'default', pulled });
    const rows = { none: peak(none, 5, f => f.sleepPitch), default: peak(stand, 5, f => f.sleepPitch), picked: peak(picked, 5, f => f.sleepPitch), pulled: peak(pull, 5, f => f.sleepPitch) };
    report(`  sleeping head pose ${fps} fps (rad, asleep from 5 s): no blocks ${rows.none.toFixed(3)}, default stand ${rows.default.toFixed(3)}, picked ${rows.picked.toFixed(3)}, pulled ${rows.pulled.toFixed(3)}`);
    assert.ok(rows.none > 0.15, `without blocks she puts her chin down (${rows.none})`);
    assert.ok(rows.default > 0.15 && Math.abs(rows.default - rows.none) < 0.02, `over the default stand she puts her chin down the same (${rows.default} vs ${rows.none})`);
    assert.ok(rows.picked < 0.01, `a picked head motion holds her head: no sleeping pose (${rows.picked})`);
    assert.ok(rows.pulled < 0.01, `a pull holds her head: no sleeping pose (${rows.pulled})`);
  });

  test(`${fps} fps: her small idle head tilt works over her default stand; a picked head motion still holds it`, { timeout: 900_000 }, async () => {
    const seconds = 8;
    const stand = await perfRun(fps, seconds, { stand: 'default' }), picked = await perfRun(fps, seconds, { stand: 'picked' });
    const weight = (frames: readonly PerfFrame[]) => Math.max(...frames.filter(f => f.t >= 3).map(f => f.tilt.weight));
    const heldBy = (frames: readonly PerfFrame[]) => new Set(frames.flatMap(f => f.tilt.yielding));
    report(`  idle tilt ${fps} fps: weight over the default stand ${weight(stand).toFixed(2)} (yields ${[...heldBy(stand)].join(',') || '-'}), picked ${weight(picked).toFixed(2)} (yields ${[...heldBy(picked)].join(',') || '-'})`);
    assert.ok(weight(stand) > 0.9, `over the default stand the tilt is free (${weight(stand)})`);
    assert.ok(!heldBy(stand).has('manual-head') && !heldBy(stand).has('head-owned'), `the default stand's head track is no owner (${[...heldBy(stand)]})`);
    assert.ok(weight(picked) < 0.05 && heldBy(picked).has('manual-head'), `a picked head motion holds the tilt (${weight(picked)}, ${[...heldBy(picked)]})`);
  });
}

// The 能做睡姿 trial ("试一下") and the full-screen path read the same rule.
import { capabilityHeadOwned, windowCapabilityPossible } from '../src/unbound/window-mode/window-capability';
import { lifeGates } from '../src/unbound/her/out-face';
import { sleepInput } from '../src/unbound/her/out-sleep';

const owners = (head: boolean) => ({ contact: false, touched: false, face: false, head, mouth: false, gazeAllowed: true, fatigueFace: false, sleepCapable: true, feeding: false });
const calm = { adjusting: false, speaking: false, voiced: false };

test('the sleep-pose trial: her default stand does not hold her head, a picked head motion and a pull do', () => {
  const stand = { head: true, manualPose: false, manualGesture: false }, pick = { head: true, manualPose: true, manualGesture: false };
  assert.equal(capabilityHeadOwned(stand, false), false);
  assert.equal(capabilityHeadOwned(pick, false), true);
  assert.equal(capabilityHeadOwned({ ...pick, manualPose: false, manualGesture: true }, false), true);
  assert.equal(capabilityHeadOwned(stand, true), true);
  const ctx = (headOwned: boolean) => ({ ready: true, card: null, faceBlocked: false, mouthBlocked: false, lids: true, mouth: true, mood: true, blush: true, head: true, headOwned, drowsy: true, tears: true, free: true });
  assert.equal(windowCapabilityPossible('sleepPose', ctx(capabilityHeadOwned(stand, false))), true);
  assert.equal(windowCapabilityPossible('sleepPose', ctx(capabilityHeadOwned(pick, false))), false);
});

test('full screen: her life gates and her sleep input take the same rule (a default stand is no owner; a picked head motion is)', () => {
  assert.equal(lifeGates(owners(true), { ...calm, headPicked: false }).head, false);
  assert.equal(lifeGates(owners(true), { ...calm, headPicked: true }).head, true);
  assert.equal(lifeGates(owners(true), calm).head, true, 'the stage has not worked her motions out: the face says');
  const page = { adjusting: false, playing: false, gameHead: false, walking: false, speaking: false, thinking: false };
  const world = { camera: null as never, width: 1, height: 1, scene: null };
  const face = { face: { owners: () => owners(true), preparing: false } } as never;
  assert.equal(sleepInput(face, null, { ...page, headPicked: false }, world).owners.head, false);
  assert.equal(sleepInput(face, null, { ...page, headPicked: true }, world).owners.head, true);
});

// Her face's own head moves (window-face.ts: the mood's posture, the thinking look, the speaking accents, the drowsy nod) read the same rule.
// Over her default stand they must ask for the same head as with no stand blocks at all; a picked head motion must take them (the head goal
// is then only what is left: the picked motion's owner holds it). Real Gene frame loop, 60 and 30 fps.
const headSize = (f: PerfFrame) => Math.hypot(f.faceHead.pitch, f.faceHead.yaw, f.faceHead.roll);
const FACE_SCENES: Record<string, { seconds: number; script: PerfScript }> = {
  thinking: { seconds: 6, script: { setup: ({ face }) => face.setThinking('perf-think') } },
  drowsy: { seconds: 8, script: { phase: () => 'drowsy' } },
};
for (const fps of [60, 30]) {
  for (const [name, scene] of Object.entries(FACE_SCENES)) {
    test(`${fps} fps: her ${name} head move works over her default stand like with no blocks; a picked head motion holds it`, { timeout: 900_000 }, async () => {
      const none = await perfRun(fps, scene.seconds, scene.script), stand = await perfRun(fps, scene.seconds, { ...scene.script, stand: 'default' });
      const picked = await perfRun(fps, scene.seconds, { ...scene.script, stand: 'picked' });
      const apart = (a: readonly PerfFrame[], b: readonly PerfFrame[]) => Math.max(...a.map((f, i) => Math.hypot(f.faceHead.pitch - b[i].faceHead.pitch, f.faceHead.yaw - b[i].faceHead.yaw, f.faceHead.roll - b[i].faceHead.roll)));
      const own = Math.max(...none.map(headSize));
      report(`  ${name} head ${fps} fps (deg): no blocks up to ${(own * 57.3).toFixed(2)}, default stand differs by ${(apart(none, stand) * 57.3).toFixed(3)}, picked differs by ${(apart(none, picked) * 57.3).toFixed(3)}`);
      assert.ok(apart(none, stand) < 1e-6, `over the default stand her ${name} head is the same as with no blocks (${apart(none, stand)} rad)`);
      assert.ok(Math.abs(apart(none, picked) - own) < 1e-6, `a picked head motion takes her ${name} head: the face asks for none of it (${apart(none, picked)} rad)`);
    });
  }
}

// Her mood's head (MoodFeedback) and her speaking accents' head are silent in the scripts above (a happy idle face and a plain sentence
// ask for no head), so the gate each one is handed is read at the call: it must be open over her default stand and shut for a picked head motion.
type Spy = { feedback: boolean[]; speech: boolean[] };
async function gateRun(fps: number, stand: 'default' | 'picked'): Promise<Spy> {
  const spy: Spy = { feedback: [], speech: [] };
  const script: PerfScript = { stand, speaking: [[1.2, 5]], preparing: [[0.6, 1.2]], ahead: [{ at: 0.7, aheadMs: 500 }], setup: ({ face }) => {
    const inner = face as unknown as { feedback: { frame: (...a: unknown[]) => unknown }; speech?: { frame: (...a: unknown[]) => unknown } };
    const wrap = (target: { frame: (...a: unknown[]) => unknown }, record: (a: unknown[]) => void) => { const was = target.frame.bind(target); target.frame = (...a) => { record(a); return was(...a); }; };
    wrap(inner.feedback, a => spy.feedback.push(a[4] === true));
    let made = inner.speech;
    Object.defineProperty(inner, 'speech', { configurable: true, get: () => made, set: value => { made = value; if (value) wrap(value, a => spy.speech.push((a[1] as { head: boolean }).head)); } });
    if (made) wrap(made, a => spy.speech.push((a[1] as { head: boolean }).head));
  } };
  await perfRun(fps, 5, script);
  return spy;
}
for (const fps of [60, 30]) {
  test(`${fps} fps: the mood's head and the speaking accents' head are open over her default stand and shut for a picked head motion`, { timeout: 900_000 }, async () => {
    const stand = await gateRun(fps, 'default'), picked = await gateRun(fps, 'picked');
    report(`  gates ${fps} fps: mood head open ${stand.feedback.filter(Boolean).length}/${stand.feedback.length} frames over the default stand, ${picked.feedback.filter(Boolean).length} picked; speaking head open ${stand.speech.filter(Boolean).length}/${stand.speech.length}, ${picked.speech.filter(Boolean).length} picked`);
    assert.ok(stand.feedback.length > 10 && stand.feedback.filter(Boolean).length > stand.feedback.length / 2, 'over the default stand her mood head is open');
    assert.equal(picked.feedback.filter(Boolean).length, 0, 'a picked head motion holds her mood head');
    assert.ok(stand.speech.length > 10 && stand.speech.filter(Boolean).length > 5, 'over the default stand her speaking accents may move her head');
    assert.equal(picked.speech.filter(Boolean).length, 0, 'a picked head motion holds her speaking accents head');
  });
}

// Full screen: her face is handed whether a picked motion holds her head (HerOutFace.frame → WindowFace.frame), as the window's stage does.
import { UnboundFigure } from '../src/unbound/figure';
import { HerOutFace } from '../src/unbound/her/out-face';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { loadPublicGeneForTargets } from './public-gene-fixture';

test('full screen: her face is told whether a picked motion holds her head', async () => {
  const fixture = await loadPublicGeneForTargets(), mesh = fixture.mesh, measured = measureWindowModel(mesh, null, true);
  const figure = new UnboundFigure(mesh, { xM: 0, depthM: 3 });
  const her = new HerOutFace(() => 0.5);
  her.attach({ body: figure, mesh, profile: measured.profile, painter: measured.painter, reviewed: true, standard: false, url: 'gene' });
  const seen: (boolean | undefined)[] = [], inner = her.face, was = inner.frame.bind(inner);
  inner.frame = (delta, env) => { seen.push(env.headPicked); return was(delta, env); };
  try {
    for (const picked of [false, true, undefined]) {
      seen.length = 0;
      for (let i = 0; i < 3; i++) her.frame(1 / 60, figure, { shown: true, adjusting: false, voiced: false, speaking: false, walking: false, nowMs: 1_000_000 + i * 16, ...(picked === undefined ? {} : { headPicked: picked }) });
      assert.deepEqual(seen, [picked, picked, picked], `headPicked ${picked} reaches her face`);
    }
  } finally { her.attach(null); figure.dispose(); fixture.close(); }
});

// Her cheek pinch's head and neck follow read the same rule (window-pinch.ts, handed headHeld by window-face.ts): over her default stand
// the pinch moves her head and neck like with no blocks; a picked head motion keeps them. Window and full screen share WindowFace.frame.
import { EMPTY_CONTACT, type MoodContact } from '../src/mood/mood-feedback';
const PINCHED: MoodContact = { ...EMPTY_CONTACT, pinch: { pinching: true, x: 1, y: 0.4, side: 'right' } } as MoodContact;
for (const fps of [60, 30]) {
  test(`${fps} fps: a cheek pinch moves her head over her default stand like with no blocks; a picked head motion keeps it`, { timeout: 900_000 }, async () => {
    const script: PerfScript = { setup: ({ face }) => face.setContact(PINCHED) };
    const none = await perfRun(fps, 3, script), stand = await perfRun(fps, 3, { ...script, stand: 'default' }), picked = await perfRun(fps, 3, { ...script, stand: 'picked' });
    const apart = (a: readonly PerfFrame[], b: readonly PerfFrame[]) => Math.max(...a.map((f, i) => Math.hypot(f.faceHead.pitch - b[i].faceHead.pitch, f.faceHead.yaw - b[i].faceHead.yaw, f.faceHead.roll - b[i].faceHead.roll)));
    const own = Math.max(...none.map(headSize));
    report(`  pinch head ${fps} fps (deg): no blocks up to ${(own * 57.3).toFixed(2)}, default stand differs by ${(apart(none, stand) * 57.3).toFixed(3)}, picked differs by ${(apart(none, picked) * 57.3).toFixed(3)}`);
    assert.ok(own > 0.02, `the pinch moves her head (${own} rad)`);
    assert.ok(apart(none, stand) < 1e-6, `over the default stand the pinch head is the same as with no blocks (${apart(none, stand)} rad)`);
    assert.ok(headSize(picked[picked.length - 1]) < 1e-6, `a picked head motion keeps her head from the pinch (${headSize(picked[picked.length - 1])} rad)`);
  });
}

// The developer lines (window-face.ts degradation, moodReadout.headBlocked) say "a picked head motion holds her head" only when one does.
test('diagnostics: her default stand is not reported as a held head; a picked head motion is', async () => {
  const read = async (stand: 'default' | 'picked') => {
    let seen: WindowFace | null = null;
    await perfRun(60, 1, { stand, setup: ({ face }) => { seen = face; } });
    const face = seen as WindowFace | null;
    assert.ok(face);
    return { line: face.degradation(''), readout: face.moodReadout?.headBlocked };
  };
  const stand = await read('default'), picked = await read('picked');
  assert.ok(!stand.line.includes('手选头部动作') && stand.readout === false, `default stand: ${stand.line} / ${stand.readout}`);
  assert.ok(picked.line.includes('手选头部动作') && picked.readout === true, `picked: ${picked.line} / ${picked.readout}`);
});

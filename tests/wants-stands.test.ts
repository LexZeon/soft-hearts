/**
 * 吃醋的站法 (I-312, 2026-12-27, after two people saw her cold): her lean goes with the leg she stands on, no other motion puts a hand to her chin while
 * she is jealous, the quiet one's face is a sulk and not a hurt one, and a curious one has its next thought sooner. Real window frame loop, 60 and 30 fps.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { setStanceOn } from '../shared/behaviors/stance';
import { fitWants, restingWants, wantsHoldsBody, WANTS_LOOK, WANTS_WAY, WantsBeats, wantsDrive, wantsPose, type WantsBeat } from '../shared/behaviors/wants-you';
import { FROWN } from '../shared/behaviors/wants-you/pose';
import { VRM_ONLY_FACE_SHAPES } from '../shared/foundation/universal-skeleton';
import { WindowWants } from '../src/unbound/window-mode/window-wants';
import { WindowOwnLife } from '../src/unbound/window-mode/window-own-life';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import { momentView } from '../scripts/dev/i263-hurt/scenes';
import { standRun } from '../scripts/dev/i292-standing/run';
import { unexpected } from '../scripts/dev/i292-standing/stats';
import { wantsScene } from '../scripts/dev/wants-you/scenes';
import { WindowFace, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { faceView, syntheticRig } from './helpers/window-face-fixture';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
/** She stands on one leg and changes it about every fifteen seconds: long enough here for that. */
async function stands(model: 'gene' | 'mumi' | 'one', fps: number) {
  const s = wantsScene(model, 'jealous'), was = WindowWants.prototype.apply, legs: { leg: number; side: number }[] = [];
  WindowWants.prototype.apply = function (this: WindowWants, dt, view, gates, ...rest) { was.call(this, dt, view, gates, ...rest); const w = this as unknown as { sideNow: number; live: boolean }; if (w.live) legs.push({ leg: Math.sign(gates.leg ?? 0), side: w.sideNow }); };
  setStanceOn(true);
  try { return { frames: await standRun(model, fps, { seconds: 34, pointer: () => ({ x: 0.1, y: 0.2 }), view: s.view }, { dispositions: s.dispositions, characterId: s.id }), legs }; }
  finally { WindowWants.prototype.apply = was; setStanceOn(null); }
}

test('she leans by the leg she stands on, and goes over with it when it changes: never one bend at her waist, and no step', async () => {
  for (const fps of [30, 60]) {
    const { frames, legs } = await stands('gene', fps), changes = legs.filter((l, i) => i && l.leg && legs[i - 1].leg && l.leg !== legs[i - 1].leg).length;
    assert.ok(changes >= 1, 'her weight goes over at least once in this time');
    const against = legs.filter(l => l.leg && l.leg * l.side < 0).length / fps; assert.ok(against < 1.5 * changes, `${fps} fps: against her own leg for ${against.toFixed(1)} s in ${changes} changes`);
    const tilt = Math.max(...frames.filter(f => f.t > 2).map(f => Math.abs(f.shoulderTilt))); assert.ok(tilt < 20, `${fps} fps: shoulders ${tilt.toFixed(1)}° (25-29° when the two cancelled)`);
    assert.ok(unexpected(frames).worst < (fps === 60 ? 0.3 : 0.6), `${fps} fps: step ${unexpected(frames).worst}`);
  }
});

test('no hand goes to her chin, no motion of its own begins, while she is jealous, curious or just made up with; calm or hurt it is as it was', () => {
  const view = (state: 'jealous' | 'curious' | 'calm') => { const s = wantsScene('gene', state); s.view(1.5); return s.view(2); };
  assert.equal(wantsHoldsBody(view('jealous')), true); assert.equal(wantsHoldsBody(view('curious')), true, 'her two hands come up together for it: one at her chin hid half her face'); assert.equal(wantsHoldsBody(view('calm')), false);
  const mine = view('jealous'), eased = { ...mine, snapshot: { ...mine.snapshot, wants: { ...mine.snapshot.wants!, eased: 100 } } } as typeof mine; assert.equal(wantsHoldsBody(eased), true, 'the small pride of it was read as thinking with a hand at her chin'); assert.equal(wantsHoldsBody(null), false);
  const hurt = momentView('gene', 'hurt', true); assert.equal(wantsHoldsBody({ ...hurt, snapshot: { ...hurt.snapshot, wants: mine.snapshot.wants } } as typeof hurt), false, 'the hurt has her, whole');
  const env = { shown: true, blocks: NO_MOTION_BLOCKS, view: faceView() } as unknown as WindowMotionEnv, motions = new WindowMotions({} as never, () => env);
  Object.assign(motions, { clips: { chat: { getState: () => ({ active: false }) }, action: { active: false }, bodyTracks: () => [] }, model: {} });
  const gate = (v: unknown) => motions.bodyGates({ ...env, view: v } as WindowMotionEnv).chatGesture; assert.equal(gate(view('calm')), false); assert.equal(gate(mine), true, 'the automatic body motion waits');
  const life = new WindowOwnLife({} as never), asked: boolean[] = []; life.music.frame = (() => {}) as never; life.herLife.frame = ((_: number, input: { gates: { bodyOwned: boolean } }) => { asked.push(input.gates.bodyOwned); return null; }) as never;
  for (const v of [view('calm'), mine, view('curious')]) life.frame(1 / 30, { owner: null, env: { ...env, view: v } as WindowMotionEnv, lifeGates: motions.lifeGates({ ...env, view: view('calm') } as WindowMotionEnv), reactionHoldsBody: false, armsHeld: false, nowMs: 0 });
  assert.deepEqual(asked, [false, true, true], 'the held pose of her own life (a hand at her chin) lets go');
});

test('the quiet one sulks: a frown on a face with the two brow shapes, her chin not down, her eyes back on you; nobody else is given brows', () => {
  const quiet = WANTS_WAY.quiet.jealous; assert.ok(quiet.pitch! + (quiet.neckPitch ?? 0) < 0.15, 'her head does not hang (0.22 was read as hurt by both)'); assert.ok(quiet.knit! > 0.6 && quiet.puff! > 0.8 && !(quiet.worry! > 0));
  const p = { ...restingWants(), knit: 1, pout: 1 }, ports = (has: string[]) => ({ slot: () => true, named: (list: string) => list.split('|').some(n => has.includes(n.toLowerCase())) }), both = fitWants(p, ports(['browfrown', 'browfrownlift'])).named;
  assert.ok(both[FROWN.more] > 0.5 && both[FROWN.lift] > 0.4); assert.equal(fitWants(p, ports(['browfrown'])).named[FROWN.more], undefined, 'one of the two alone lies on her lids'); assert.equal(fitWants({ ...p, knit: 0 }, ports(['browfrown', 'browfrownlift'])).named[FROWN.more], undefined);
  for (const list of [FROWN.more, FROWN.lift]) assert.ok(list.split('|')[0] in VRM_ONLY_FACE_SHAPES, `${list} reaches a VRM's own shape`); assert.ok(WANTS_LOOK.frown.more <= 1);
});

test('curious goes in under a minute: settled, its next thought comes in seconds, and her small round mouth is a moment each time', () => {
  const run = (kind: 'jealous' | 'curious') => { const b = new WantsBeats(), seen: WantsBeat[] = []; b.start(kind, true); for (let i = 0; i < 30 * 40; i++) { const now = b.frame(1 / 30, 1, 5); if (seen.at(-1) !== now) seen.push(now); } return seen.filter(x => x === 'low').length; };
  assert.ok(run('curious') >= 1.4 * run('jealous'), `${run('curious')} against ${run('jealous')} in 40 s`);
  const beats = new WantsBeats(), drive = wantsDrive(wantsScene('mumi', 'curious').view(1)!, wantsScene('mumi', 'curious').view(1)!.snapshot.wants!); beats.start('curious', true);
  let open = 0, longest = 0, held = 0, spells = 0; const eyes: number[] = [], heads: number[] = [];
  for (let i = 0; i < 30 * 20; i++) { beats.frame(1 / 30, 1, 3.5); const p = wantsPose('curious', { drive, side: 1, beat: beats.now, t: beats.t, s: beats.s, age: i / 30, there: null, body: 1, face: 1, away: 1, eyes: true });
    if (p.open > 0.3) { open++; if (!held) spells++; held++; longest = Math.max(longest, held); } else held = 0; eyes.push(p.eyeYaw); heads.push(p.pitch + p.roll); }
  assert.ok(spells >= 3, `it comes back: ${spells}`); assert.ok(longest / 30 < 1.6, `${(longest / 30).toFixed(1)} s round at a stretch (6.6 s was a vacant look)`); assert.ok(open / 600 < 0.3, `open ${Math.round(open / 6)} % of it`);
  assert.ok(new Set(eyes.map(x => Math.round(x * 50))).size >= 5, 'her eyes go about over you'); assert.ok(Math.max(...heads) - Math.min(...heads) > 0.15, 'her head goes with it');
});

test('sleepy and jealous at once: her eyes stay open enough to be on you, not slits under a frown', () => {
  const shut = (A: number) => { const s = wantsScene('mumi', 'jealous'), face = new WindowFace(); let t = 0, out!: WindowFaceFrame; face.attach(syntheticRig({ slots: { a: 1, o: 2, u: 3, mouthPucker: 4, blink: 8, jitome: 5, angry: 14, browUp: 6 }, morphNames: [] }));
    for (let i = 0; i < 120; i++) { t += 1 / 30; const v = s.view(t); face.setMood({ ...v, fatigue: { ...v.fatigue, A } } as typeof v); out = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false, eyes: true, facing: 0, heightM: 1.6 }); }
    return { jitome: out.expr.jitome ?? 0, lids: out.softLids, all: (out.expr.jitome ?? 0) + 1.3 * out.softLids }; };
  const awake = shut(0.2), tired = shut(0.88); assert.ok(awake.jitome > 0.4, JSON.stringify(awake)); assert.ok(tired.lids > awake.lids + 0.05, 'low lids at that hour'); assert.ok(tired.all < awake.all + 0.05, `${JSON.stringify(tired)} awake ${JSON.stringify(awake)}`);
});

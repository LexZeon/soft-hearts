/**
 * 吃醋和好奇的样子 (I-312): what shows by her own word, on any model, coming to you and never turning from you; nothing shows without it. The view is the
 * real mood engine's on the bundled characters' own cards; the body's numbers are from the real window frame loop at 60 and 30 fps.
 */
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { WindowFace, type WindowFaceEnv, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { cheekSeen } from '../src/unbound/window-mode/window-wants';
import type { WindowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { puffTargets, facePuff } from '../src/stage/deform/puff/puff-drive';
import { besideOf } from '../src/unbound/company/beside';
import { setStanceOn } from '../shared/behaviors/stance';
import { setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { setWantsYou } from '../shared/foundation/mood-wants';
import { fitWants, restingWants, WANTS_WAYS, wantsShowing, wantsDrive, wantsTone, wantsWeights, WantsBeats, type WantsBeat } from '../shared/behaviors/wants-you';
import type { MoodView } from '../shared/mood';
import { dispositionsOf, HURT_MODELS, momentView, type HurtModel } from '../scripts/dev/i263-hurt/scenes';
import { standRun } from '../scripts/dev/i292-standing/run';
import { unexpected } from '../scripts/dev/i292-standing/stats';
import type { StandFrame } from '../scripts/dev/i292-standing/loop';
import { wantsScene, type WantsSceneName } from '../scripts/dev/wants-you/scenes';
import { syntheticRig } from './helpers/window-face-fixture';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
afterEach(() => { setWantsYou(null); setMoodShowOn(null); });
const env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false, eyes: true, facing: 0, heightM: 1.6 }, DEG = 180 / Math.PI;
const SLOTS = { a: 1, smileEyes: 2, mouthSmile: 3, sad: 4, angry: 14, jitome: 5, browUp: 6, surprise: 7, blink: 8, shy: 9, mouthPucker: 10, o: 11, u: 12 };
type Way = typeof WANTS_WAYS[number];

function player(model: HurtModel, state: WantsSceneName, way?: Way, rig: Partial<WindowFaceRig> = {}, before?: (face: WindowFace) => void) {
  const scene = wantsScene(model, state, way), face = new WindowFace(); let t = 0;
  face.attach(syntheticRig({ slots: SLOTS, morphNames: ['口角下げ', 'mouthLeft', 'mouthRight'], ...rig })); before?.(face);
  const run = (seconds: number, extra: Partial<WindowFaceEnv> = {}, view: (at: number) => MoodView = scene.view, each?: (f: WindowFaceFrame) => void) => {
    let out!: WindowFaceFrame;
    for (let i = 0; i < Math.max(1, Math.round(seconds * 30)); i++) { t += 1 / 30; face.setMood(view(t)); out = face.frame(1 / 30, { ...env, ...extra }); each?.(out); }
    return out;
  };
  return { face, run, scene };
}
const lean = (f: WindowFaceFrame) => f.torso.pitch * DEG, turned = (f: WindowFaceFrame) => (f.head.yaw + (f.neck?.yaw ?? 0) + f.torso.yaw) * DEG, down = (f: WindowFaceFrame) => (f.head.pitch + (f.neck?.pitch ?? 0)) * DEG;

test('without her word nothing of her is touched; the switch off gives none', () => {
  for (const state of ['calm', 'angry', 'shy', 'hurt'] as const) {
    const a = player('gene', state), b = player('gene', state, undefined, {}, face => { (face.held.wants as unknown as { apply: () => void }).apply = () => {}; });
    for (let i = 0; i < 40; i++) assert.deepEqual(a.run(0.1), b.run(0.1), state);
  }
  const scene = wantsScene('gene', 'jealous'); scene.view(1.5); assert.ok(wantsShowing(scene.view(2)));
  setWantsYou(false); assert.equal(wantsShowing(scene.view(2)), null);
});

/** A shut mouth with its corners down, by whichever shape this model has for it. */
const pouting = (f: { exprNamed: Record<string, number> }) => Math.max(0, ...Object.entries(f.exprNamed).filter(([names]) => /口角下げ|mouthSulk/u.test(names)).map(([, v]) => v));
test('jealous comes to you, in each way of hers: nearer, a full cheek, a pout, eyes on you; no blush (it was read as shy), no sad brows, no hanging head', () => {
  for (const model of HURT_MODELS) for (const way of [undefined, ...WANTS_WAYS]) {
    const calm = player(model, 'calm', way), her = player(model, 'jealous', way), base = calm.run(5), f = her.run(3.2), at = `${model} ${way ?? 'as she is'}`;
    let you = 0, there = 0; her.run(12, {}, undefined, x => { if (x.gaze.pull < 0.4 * base.gaze.pull) there++; else if (x.gaze.pull > 0.8 * base.gaze.pull) you++; });
    const g = her.run(0.4), d = (of: (x: WindowFaceFrame) => number) => of(f) - of(base);
    assert.ok(d(lean) > 0.8, `${at} leans to you ${d(lean)}`); assert.ok(lean(g) > lean(base) + 0.8 && (g.pelvis?.forward ?? 0) < (base.pelvis?.forward ?? 0) + 0.004, `${at} her upper body comes, not the whole of her (she looked about to fall)`);
    // Her eyes stay on you, and the gaze gives her head most of that look back (rendered, One: 75° asked, 28° seen).
    const seen = turned(f) + 0.6 * f.gaze.eyeYaw * DEG; assert.ok(Math.abs(seen) < 34, `${at} never away ${seen}`); if (Math.abs(turned(f)) > 15) assert.ok(turned(f) * f.gaze.eyeYaw < 0, `${at} eyes on you over her turn`); assert.ok(d(down) < 14, `${at} no hanging head ${d(down)}`);
    assert.ok((f.expr.angry ?? 0) < 0.97 && (f.expr.sad ?? 0) < 0.2 && f.blush < base.blush + 0.1, `${at} brows ${f.expr.angry} ${f.expr.sad} blush ${f.blush}`); assert.ok(pouting(f) > 0.4, `${at} pout ${pouting(f)}`);
    const cheeks = puffTargets({ action: 0, ...f.puff! }, false); assert.ok(Math.max(cheeks.left, cheeks.right) > 0.2 && Math.abs(cheeks.left - cheeks.right) > 0.03, `${at} one cheek ${JSON.stringify(cheeks)}`);
    assert.ok(you > 2 * there && there > 5, `${at} on you ${you}, over there ${there}`);
  }
});

test('curious is even and open: brows up, eyes on you the whole time, no pout, no blush, never narrow eyes', () => {
  for (const way of WANTS_WAYS) {
    const base = player('mumi', 'calm', way).run(4), her = player('mumi', 'curious', way), f = her.run(4);
    assert.ok((f.expr.browUp ?? 0) > (base.expr.browUp ?? 0) + 0.12, `${way} brows ${f.expr.browUp}`); assert.ok(Math.abs(f.head.roll - base.head.roll) * DEG > 4, `${way} tips her head`);
    assert.ok(!(f.expr.mouthPucker! > 0.05), `${way} no pout`); assert.equal(f.puff?.lean ?? 0, 0); assert.ok(f.blush <= base.blush + 0.02);
    // Displeased is what narrow eyes and a turned face were read as (One, 2026-12-26 review).
    her.run(8, {}, undefined, x => { assert.ok(x.gaze.pull > 0.8 * base.gaze.pull && (x.expr.jitome ?? 0) < 0.05 && (x.expr.angry ?? 0) < 0.05, `${way} open, on you`); assert.ok(Math.abs(turned(x) - turned(base)) < 12, `${way} not turned away ${turned(x)}`); });
  }
});

test('one thing after another: over there at once, the pout, off to the other side, then to you; her hands stay low; settled, a little of it comes again; never stuck in one pose', () => {
  for (const model of HURT_MODELS) for (const state of ['jealous', 'curious'] as const) {
    const her = player(model, state), base = player(model, 'calm').run(4), beats: WantsBeat[] = [], seen: { t: number; beat: WantsBeat; f: WindowFaceFrame }[] = []; let t = 0;
    her.run(26, {}, undefined, f => { t += 1 / 30; const beat = her.face.held.wants.state?.beat; if (!beat) return; if (beats.at(-1) !== beat) beats.push(beat); seen.push({ t, beat, f: structuredClone(f) }); });
    assert.deepEqual(beats.slice(0, state === 'jealous' ? 6 : 5), state === 'jealous' ? ['notice', 'sulk', 'peek', 'hmph', 'ask', 'low'] : ['notice', 'lean', 'wonder', 'other', 'low'], model);
    assert.ok(beats.slice(6).length >= 2 && !beats.slice(6).includes('notice'), `${model} ${state} comes again ${beats}`);
    const start = seen[0].t, settled = seen.find(s => s.beat === 'low')!.t, early = seen.filter(s => s.t < start + 0.5), last = (beat: WantsBeat) => seen.filter(s => s.beat === beat && s.t < settled).at(-1)!.f;
    assert.ok(early.some(s => (s.f.expr.browUp ?? 0) > (base.expr.browUp ?? 0) + 0.1), `${model} ${state} her face in half a second`);
    if (state === 'jealous') { assert.ok(early.some(s => s.f.gaze.pull < 0.5 * base.gaze.pull), `${model} her eyes are over there in half a second`);
      const first = seen.filter(s => s.beat === 'ask' && s.t < start + 12).at(-1)!.f, sulk = seen.filter(s => s.beat === 'sulk').at(-1)!.f; assert.ok(lean(first) > lean(sulk) + 1.5, `${model} comes to you ${lean(sulk)} ${lean(first)}`); // Up at her chest they were read as a salute (2026-12-27): low; and one holds her other arm, the one on the side her hip is out: it hangs over that hip (a long coat stood out there as a corner).
      for (const s of seen) if (s.f.handsPair) assert.ok(s.f.handsPair.up < 0.12, `${model} her hands stay low ${s.f.handsPair.up}`); assert.ok((sulk.handsPair?.hold ?? 0) * (sulk.pelvis?.lateral ?? 0) < 0 && Math.abs(sulk.handsPair!.hold!) > 0.6, `${model} holds her arm`); }
    else { assert.ok(last('lean').head.roll * last('other').head.roll < 0, `${model} her head goes over to the other side`); assert.ok(last('lean').handsPair!.up > 0.1); }
    // The first round stood for eight seconds: here no three seconds are the same (body, not lids).
    const of = (f: WindowFaceFrame) => [f.head.pitch, f.head.yaw, f.head.roll, f.torso.pitch, f.torso.yaw, f.hips?.roll ?? 0, 0.5 * (f.handsPair?.up ?? 0)];
    for (let i = 90; i < seen.length; i += 15) { const a = of(seen[i - 90].f), most = Math.max(...seen.slice(i - 90, i).map(s => Math.hypot(...of(s.f).map((v, k) => v - a[k])))); assert.ok(most * DEG > 1, `${model} ${state} still for 3 s at ${seen[i].t.toFixed(1)} (${(most * DEG).toFixed(2)}°)`); }
  }
  // Said again while it lasts: not the surprise again. A hand on her: nothing new begins.
  const b = new WantsBeats(); b.start('jealous', true); assert.equal(b.now, 'notice'); for (let i = 0; i < 600; i++) if (b.frame(1 / 30, 1, 4) === 'low') break;
  for (let i = 0; i < 600; i++) assert.equal(b.frame(1 / 30, 1, 4, false), 'low'); b.start('jealous', false); assert.equal(b.now, 'sulk');
});

test('told by her outline alone: hips out one way, her upper body and her head over the other, far more than she ever tips when calm or curious', () => {
  for (const model of HURT_MODELS) for (const way of [undefined, ...WANTS_WAYS]) {
    const shape = (state: WantsSceneName) => { const her = player(model, state, way); her.run(2.9); const f = her.run(0.4), roll = (r?: { roll: number }) => (r?.roll ?? 0) * DEG, trunk = roll(f.hips) + roll(f.torso) + roll(f.spine?.waist) + roll(f.spine?.chest); return { hip: f.pelvis?.lateral ?? 0, trunk, head: trunk + roll(f.neck) + roll(f.head) }; };
    const calm = shape('calm'), she = shape('jealous'), other = shape('curious'), at = `${model} ${way ?? 'as she is'} ${JSON.stringify(she)}`;
    assert.ok(Math.abs(she.hip - calm.hip) > 0.011, `${at} weight on one leg`); assert.ok((she.hip - calm.hip) * (she.trunk - calm.trunk) < 0 && Math.abs(she.trunk - calm.trunk) > 9, `${at} a bow, one shoulder up`);
    assert.ok(Math.abs(she.head - calm.head) > 18 && Math.abs(she.head - calm.head) > 1.3 * Math.abs(other.head - calm.head), `${at} head, curious ${other.head.toFixed(1)}`);
  }
});

test('a small one is small: the pout and a look at you, no hmph and no coming in, and it goes less far', () => {
  const run = (few: boolean) => { const b = new WantsBeats(), seen: WantsBeat[] = []; b.start('jealous', true); for (let i = 0; i < 30 * 40; i++) { const now = b.frame(1 / 30, 1, 3.6, true, few); if (seen.at(-1) !== now) seen.push(now); } return seen; };
  const small = run(true), big = run(false);
  assert.ok(!small.includes('hmph') && !small.includes('ask') && small.includes('sulk') && small.includes('peek'), String(small)); assert.ok(small.length < 0.7 * big.length, `${small.length} of ${big.length}`);
  const view = wantsScene('gene', 'jealous').view, at = (depth: number) => { const v = view(2); return wantsDrive({ ...v, snapshot: { ...v.snapshot, wants: { ...v.snapshot.wants!, depth } } } as MoodView, { ...v.snapshot.wants!, depth }); };
  assert.equal(at(15).few, true); assert.equal(at(45).few, false); assert.ok(at(15).size < 0.7 * at(50).size);
});

test('a full cheek is for the front: from the side it stood past her lips', () => { assert.equal(cheekSeen(0), 1); assert.equal(cheekSeen(null), 1); assert.equal(cheekSeen(NaN), 1); assert.ok(cheekSeen(0.5) < 0.8 && cheekSeen(-0.9) === 0); });

test('the hurt keeps its own cheek whichever way she faces, with the switch on or off: only the jealous one gives it back from the side', () => {
  for (const on of [false, true]) for (const facing of [0, 0.6, -0.9]) {
    setWantsYou(on); const view = momentView('gene', 'hurt', true), her = player('gene', 'hurt'); setWantsYou(on); let most = 0;
    her.run(6, { facing }, () => view, f => { const asked = Math.min(1, (her.face.hurt as unknown as { now: { pout: number } }).now.pout); most = Math.max(most, asked); if (asked > 0) assert.ok(f.puff!.pout >= asked - 1e-9, `facing ${facing}: ${f.puff!.pout} of ${asked}`); });
    assert.ok(most > 0.3, `she pouts ${most}`);
  }
});

test('the ways are a mix that moves with her numbers, never one of three boxes', () => {
  const at = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 }; let last = wantsWeights({ ...at, restrained: 0 });
  for (let r = 1; r <= 100; r++) { const now = wantsWeights({ ...at, restrained: r }); for (const w of WANTS_WAYS) { assert.ok(now[w] > 0 && now[w] < 1); assert.ok(Math.abs(now[w] - last[w]) < 0.06, `${w} at ${r}`); } last = now; }
  const of = (m: HurtModel) => wantsWeights(dispositionsOf(m));
  assert.ok(of('gene').direct > 0.7); assert.ok(of('mumi').quiet > 0.5); assert.ok(of('one').stubborn > of('gene').stubborn * 3);
});

test('she goes along with your hand; a hurt, sleep and her words come before it', () => {
  const hard = player('gene', 'eased', 'stubborn'); hard.run(6.8); const held = hard.run(0.1); hard.run(4); const partly = hard.run(1.3);
  assert.ok(Math.abs(turned(partly)) < 0.7 * Math.abs(turned(held)) && hard.face.held.wants.state?.eased === false, `hard to coax: some of the way round ${turned(held)} → ${turned(partly)}`);
  const patted = player('gene', 'eased', 'direct'); patted.run(6.8); const full = patted.run(0.1); patted.run(3.4); const done = patted.run(1);
  assert.ok(pouting(full) > 0.3 && pouting(done) < 0.08, `the pout lets go ${pouting(full)} ${pouting(done)}`); assert.ok((done.expr.mouthSmile ?? 0) > 0.08, `a small pride ${done.expr.mouthSmile}`);
  const hurt = momentView('gene', 'hurt', true), both = { ...hurt, snapshot: { ...hurt.snapshot, wants: { kind: 'jealous' as const, depth: 60, since: 0, coaxed: 0 } } } as MoodView;
  const a = player('gene', 'calm'); a.run(3, {}, () => both); assert.equal(a.face.held.wants.state, null); assert.ok(a.face.hurt.state);
  const asleep = { ...both, snapshot: { ...both.snapshot, hurt: undefined }, fatigue: { ...both.fatigue, sleeping: true, phase: 'asleep' } } as MoodView; assert.equal(wantsShowing(asleep), null);
});

test('a model with no shape for it still says it: the head and the lids', () => {
  const bare = player('gene', 'jealous', 'direct', { slots: { a: 1, blink: 8 }, morphNames: [] }), f = bare.run(4), base = player('gene', 'calm', 'direct', { slots: { a: 1, blink: 8 }, morphNames: [] }).run(4);
  assert.ok(lean(f) - lean(base) > 3); assert.ok(f.softLids > base.softLids + 0.05); for (const v of Object.values(f.expr)) assert.ok(Number.isFinite(v));
  const noEyes = player('gene', 'jealous', 'stubborn').run(4, { eyes: false }); assert.equal(noEyes.gaze.eyeYaw, player('gene', 'calm', 'stubborn').run(4, { eyes: false }).gaze.eyeYaw);
});

test('beside others on stage the look over there goes to the one you were with, else the nearest', () => {
  const others = [{ id: 'b', xM: -1.2 }, { id: 'c', xM: 0.6 }] as never;
  assert.ok(besideOf({ self: 'a', others, focus: 'b' }, 0)! < -0.3); assert.ok(besideOf({ self: 'a', others, focus: 'a' }, 0)! > 0.2); assert.equal(besideOf({ self: 'a', others: [] }, 0), null);
  const look = (there: number) => { const her = player('gene', 'jealous', 'direct'); let most = 0; her.run(1.8, { there }, undefined, f => { if (f.gaze.pull < 0.6 && Math.abs(f.gaze.eyeYaw) > Math.abs(most)) most = f.gaze.eyeYaw; } /* while she looks there; back on you, her eyes go against her turn */); return most; };
  assert.ok(look(0.4) > 0.15 && look(-0.4) < -0.15);
});

test('a VRoid face sulks by its own shut mouth alone: its u is an open oh, its down moves the whole mouth', () => {
  const p = { ...restingWants(), pout: 1, aside: 0.5, puff: 1 }, has = ['mouthcornersdown', 'mouthsulk', '口角下げ'];
  const fit = fitWants(p, { slot: () => true, named: list => list.split('|').some(n => has.includes(n.toLowerCase())) });
  assert.equal(fit.named['mouthSulk|Fcl_MTH_Angry'], 1); assert.ok(fit.slots.o! > 0.15 && fit.slots.o! < 0.4, 'open a little, to be seen'); assert.equal(fit.slots.mouthPucker ?? 0, 0); assert.equal(fit.slots.u ?? 0, 0); assert.equal(Object.keys(fit.named).some(n => n.includes('口角下げ')), false);
});

test('one cheek: the same in both when nothing leans it, and never over full', () => {
  const pout = facePuff([0.8], null, 1, 0.6), even = puffTargets({ action: 0, ...pout }, false), left = puffTargets({ action: 0, ...pout, lean: 0.6 }, false), right = puffTargets({ action: 0, ...pout, lean: -0.6 }, false);
  assert.equal(even.left, even.right); assert.deepEqual(puffTargets({ action: 0, ...pout, lean: 0 }, false), even); assert.ok(left.left > even.left && left.right < 0.6 * even.right); assert.equal(left.left, right.right); assert.ok(puffTargets({ action: 0, ...facePuff([1], null, 0, 1), lean: 1 }, false).left <= 1);
});

test('her voice leans by it, the quiet one lower, saying it straight higher; gone with it', () => {
  const only = (w: Way) => Object.fromEntries(WANTS_WAYS.map(x => [x, x === w ? 1 : 0])) as Record<Way, number>, wants = { kind: 'jealous' as const, depth: 50, since: 0, coaxed: 0 };
  assert.ok(wantsTone(wants, only('direct'))!.pitch > 0.2 && wantsTone(wants, only('stubborn'))!.pitch < -0.2 && wantsTone(wants, only('quiet'))!.rate < -0.2); assert.ok(wantsTone({ ...wants, kind: 'curious' }, only('quiet'))!.pitch > 0); assert.equal(wantsTone(null, only('quiet')), null);
});

const speed = (f: readonly StandFrame[], fps: number) => { let most = 0; for (let i = 1; i < f.length; i++) if (f[i].t > 0.9) most = Math.max(most, Math.hypot(f[i].headYaw - f[i - 1].headYaw, f[i].headPitch - f[i - 1].headPitch, f[i].headTilt - f[i - 1].headTilt) * fps); return most; };
test('her stance has that hip up already: it is not tilted twice, and nothing steps with both on', async () => {
  setStanceOn(true);
  try {
    const s = wantsScene('gene', 'jealous'), f = await standRun('gene', 60, { seconds: 15, pointer: () => ({ x: 0.1, y: 0.2 }), view: s.view, extra: t => ({ pat: s.pat(t) }) }, { dispositions: s.dispositions, characterId: s.id });
    const most = Math.max(...f.map(x => Math.abs(x.pelvisTilt))); assert.ok(most > 5 && most < 15, `her hips tilt ${most.toFixed(1)}°`); assert.ok(unexpected(f).worst < 0.2, `step ${unexpected(f).worst}`);
  } finally { setStanceOn(null); }
});

for (const model of HURT_MODELS) test(`${model}: on the real frame loop it comes, is coaxed and goes with no jump; 60 and 30 frames a second agree`, async () => {
  const play = async (state: WantsSceneName, fps: number) => { const s = wantsScene(model, state); return standRun(model, fps, { seconds: 15, pointer: () => ({ x: 0.1, y: 0.2 }), view: s.view, extra: t => ({ pat: s.pat(t) }) }, { dispositions: s.dispositions, characterId: s.id }); };
  const calm = await play('calm', 30);
  for (const state of ['jealous', 'eased', 'curious'] as const) {
    const at30 = await play(state, 30), at60 = await play(state, 60), v = [speed(at30, 30), speed(at60, 60)];
    if (process.env.WANTS_REPORT) console.log(model, state, 'head deg/s 30/60', v.map(x => x.toFixed(1)).join(' '), 'calm', speed(calm, 30).toFixed(1), 'unexpected 30/60', unexpected(at30).worst.toFixed(3), unexpected(at60).worst.toFixed(3), 'calm', unexpected(calm).worst.toFixed(3));
    assert.ok(v[0] < 75 && v[1] < 75, `${state} head ${v} deg/s`); assert.ok(Math.abs(v[0] - v[1]) < 8, `${state} the same at both ${v}`);
    // One hand alone in the air was the first round's worst fault: curious they stay together; jealous one goes to her other arm and back, never in a jump.
    const gap = (f: StandFrame) => Math.hypot(...f.handL.map((v, k) => v - f.handR[k])), start = gap(at30[48]); for (const f of at30) if (f.t > 1.6 && state === 'curious') assert.ok(Math.abs(gap(f) - start) < 12, `${state} hands ${start.toFixed(3)} → ${gap(f).toFixed(3)} at ${f.t.toFixed(1)}`);
    const pace = Math.max(...at60.slice(1).map((f, i) => f.t > 1.6 ? Math.abs(gap(f) - gap(at60[i])) * 60 : 0)); assert.ok(pace < 350, `${state} her hands go ${pace.toFixed(0)} mm/s`);
    assert.ok(unexpected(at60).worst < 0.3, `${state} unexpected step ${unexpected(at60).worst}`);
  }
});

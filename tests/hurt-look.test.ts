/**
 * 闹别扭的样子 (I-263): while something hurt her, her face, head, upper body and look say it at a glance, in her own way, on any model, and
 * she still answers you. Her mood view comes from the real mood engine on the bundled characters' own cards; the body's numbers from the
 * real window frame loop.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitHurt, HURT_LOOK, hurtDrive, hurtPose, hurtTemper, HURT_TEMPERS, HURT_POUT, type HurtDrive, type HurtTemper } from '../shared/behaviors/hurt-look';
import { POUT_NAMED, POUT_NAMED_SHARE } from '../shared/behaviors/part-mix/mouth';
import { DOWN_SHAPES } from '../shared/behaviors/taste-face';
import { EMPTY_CONTACT } from '../src/mood';
import { WindowFace, type WindowFaceEnv, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import type { WindowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import type { MoodView } from '../shared/mood';
import { cardOf, dispositionsOf, HURT_MODELS, hurtScript, momentView, type HurtModel } from '../scripts/dev/i263-hurt/scenes';
import { standRun } from '../scripts/dev/i292-standing/run';
import type { StandFrame } from '../scripts/dev/i292-standing/loop';
import { hurtView } from './helpers/hurt-scene';
import { syntheticRig } from './helpers/window-face-fixture';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false };
const DEG = 180 / Math.PI;
const turn = (r?: { pitch: number; yaw: number }) => Math.abs(r?.yaw ?? 0);
/** Her whole turn or droop asked of the body, degrees. */
const asked = (f: WindowFaceFrame) => ({ yaw: (turn(f.head) + turn(f.neck) + turn(f.torso)) * DEG, pitch: (f.head.pitch + (f.neck?.pitch ?? 0) + f.torso.pitch) * DEG });

/** The window face with every slot and both corners, stepped at 30 fps; a calm second first. */
function player(rig: Partial<WindowFaceRig> = {}, model: HurtModel = 'gene') {
  const face = new WindowFace();
  face.attach(syntheticRig({ slots: { a: 1, smileEyes: 2, mouthSmile: 3, sad: 4, angry: 14, jitome: 5, browUp: 6, surprise: 7, blink: 8, shy: 9, mouthPucker: 10, o: 11, u: 12 }, morphNames: ['口角下げ'], ...rig }));
  face.setMood(momentView(model, 'none', true));
  const run = (seconds: number, extra: Partial<WindowFaceEnv> = {}, each?: (f: WindowFaceFrame) => void) => {
    let out!: WindowFaceFrame;
    for (let i = 0; i < Math.max(1, Math.round(seconds * 30)); i++) { out = face.frame(1 / 30, { ...env, ...extra }); each?.(out); }
    return out;
  };
  run(1);
  return { face, run, mood: (view: MoodView) => face.setMood(view) };
}
const corners = (f: WindowFaceFrame) => f.exprNamed[DOWN_SHAPES] ?? 0;

test('her card decides how she sulks: Gene turns away, One is stubborn, Mumi goes quiet', () => {
  assert.deepEqual(Object.fromEntries(HURT_MODELS.map(m => [m, hurtTemper(dispositionsOf(m))])), { gene: 'turned', one: 'stubborn', mumi: 'quiet' });
  const at = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 };
  assert.equal(hurtTemper({ ...at, restrained: 90 }), 'stubborn');
  assert.equal(hurtTemper({ ...at, shy: 90 }), 'quiet');
  assert.equal(hurtTemper({ ...at, clingy: 90 }), 'turned');
});

test('without a hurt nothing of her face or body is touched, and the switch off gives none', () => {
  assert.equal(momentView('gene', 'hurt', false).snapshot.hurt, undefined);
  assert.equal(momentView('gene', 'hurt', true).snapshot.hurt?.kind, 'cross');
  for (const model of HURT_MODELS) {
    const a = player({}, model), b = player({}, model);
    (b.face.hurt as unknown as { apply: () => void }).apply = () => {};
    const view = momentView(model, 'hurt', false); a.mood(view); b.mood(view);
    for (let i = 0; i < 60; i++) assert.deepEqual(a.run(0.03), b.run(0.03));
    assert.ok(!('gazeRecenter' in a.run(0.03)) && !('idleRate' in a.run(0.03)));
  }
});

const mean = (f: readonly StandFrame[], key: 'headYaw' | 'headPitch' | 'chestYaw' | 'eyeYaw' | 'eyePitch', from: number, to: number) => {
  const w = f.filter(x => x.t >= from && x.t < to); return w.reduce((s, x) => s + x[key], 0) / w.length;
};
const speedOf = (f: readonly StandFrame[], fps: number) => {
  let most = 0; for (let i = 1; i < f.length; i++) if (f[i].t > 1.9) most = Math.max(most, Math.hypot(f[i].headYaw - f[i - 1].headYaw, f[i].headPitch - f[i - 1].headPitch) * fps);
  return most;
};
const runs = new Map<string, Promise<StandFrame[]>>();
const played = (model: HurtModel, moment: string, on: boolean, fps = 30) => {
  const key = `${model}/${moment}/${on}/${fps}`;
  if (!runs.has(key)) runs.set(key, standRun(model, fps, hurtScript(model, moment, on, 2, { seconds: 11 }), { dispositions: dispositionsOf(model), characterId: `i263-${model}` }));
  return runs.get(key)!;
};

for (const model of HURT_MODELS) test(`${model}: on the real frame loop the hurt is seen, she looks back, and nothing jumps`, async () => {
  const before = await played(model, 'hurt', false), after = await played(model, 'hurt', true), fine = await played(model, 'hurt', true, 60);
  const moved = (key: Parameters<typeof mean>[1]) => mean(after, key, 4.5, 6.4) - mean(before, key, 4.5, 6.4);
  if (model === 'gene') { assert.ok(moved('headYaw') > 30 && moved('chestYaw') > 18, `turned away: head ${moved('headYaw')}, chest ${moved('chestYaw')}`); assert.ok(mean(after, 'headYaw', 4.5, 6.4) < 60, 'never the back of her head'); }
  if (model === 'one') assert.ok(moved('headYaw') + moved('eyeYaw') > 30 && moved('headPitch') < -5, `chin up, looks aside: ${moved('headPitch')}`);
  if (model === 'mumi') assert.ok(moved('headPitch') > 18 && moved('eyePitch') > 22, `head down: ${moved('headPitch')}`);
  // A look back within ten seconds: her eyes come to you.
  const eyes = (f: StandFrame) => model === 'mumi' ? f.eyePitch : Math.abs(f.eyeYaw), away = mean(after, model === 'mumi' ? 'eyePitch' : 'eyeYaw', 4.5, 6.4);
  assert.ok(Math.min(...after.filter(f => f.t > 6.4).map(eyes)) < 0.4 * away, 'she looks back');
  // Coming in and looking back are never faster than twice her own idle's quickest turn, and 30 and 60 frames a second draw the same.
  assert.ok(speedOf(after, 30) < 2.2 * speedOf(before, 30) && speedOf(after, 30) < 70, `head ${speedOf(after, 30)} deg/s, her idle ${speedOf(before, 30)}`);
  assert.ok(Math.abs(speedOf(fine, 60) - speedOf(after, 30)) < 3);
  assert.ok(Math.abs(mean(fine, 'headYaw', 4.5, 6.4) - mean(after, 'headYaw', 4.5, 6.4)) < 1);
});

test('coaxed twice she comes part of the way round, and looks at you more', async () => {
  for (const model of HURT_MODELS) {
    const view = momentView(model, 'coaxed', true);
    assert.equal(view.snapshot.hurt?.coaxed, 2);
    const p = player({}, model), q = player({}, model); p.mood(momentView(model, 'hurt', true)); q.mood(view);
    const a = asked(p.run(3)), b = asked(q.run(1.6)), size = (x: typeof a) => x.yaw + Math.abs(x.pitch);
    assert.ok(size(b) < 0.72 * size(a) && size(b) > 0.2 * size(a), `${model}: ${size(a)} → ${size(b)}`);
    const watching = (r: typeof p) => { let n = 0; r.run(40, {}, () => { if (r.face.hurt.state?.peek) n++; }); return n; };
    assert.ok(watching(q) > 1.8 * watching(p), `${model} looks back more`);
  }
});

const source = (over: Partial<Parameters<typeof hurtDrive>[0]> = {}) => ({ temper: 'turned' as HurtTemper, depth: 60, coaxed: 0, baseline: cardOf('gene').baseline, felt: { ...cardOf('gene').baseline }, expression: 50, tired: null, ...over });

test('the same hurt plays by her own numbers: at her baseline it is the designed look', () => {
  const base = cardOf('gene').baseline, at = (felt: Partial<typeof base>, over = {}) => hurtDrive(source({ felt: { ...base, ...felt }, ...over }));
  const usual = at({});
  assert.equal(usual.size, 1); assert.equal(usual.speed, 1); assert.equal(usual.heavy, 0); assert.equal(usual.peekEvery, HURT_LOOK.peek.every);
  assert.deepEqual(hurtDrive(source({ felt: undefined })), usual, 'no numbers: the designed look');
  const up = at({ N: 95 }), low = at({ N: 15 }), near = at({ O: 90 }), far = at({ O: 15 }), sleepy = at({}, { tired: { A: 0.95, drowsy: false } });
  assert.ok(up.size > 1.2 && up.speed > 1.4 && low.size < 0.85 && low.speed < 0.7);
  assert.ok(near.peekEvery < 0.7 * usual.peekEvery && far.peekEvery > 1.2 * usual.peekEvery);
  assert.ok(sleepy.size < 0.7 && sleepy.speed < 0.65 && sleepy.heavy > 0.2 && sleepy.peekHold < 0.6 * usual.peekHold);
  // Relative to her own baseline: the same N is lively for a card with a low one.
  assert.ok(hurtDrive(source({ baseline: { ...base, N: 30 }, felt: { ...base, N: 55 } })).size > 1 && hurtDrive(source({ baseline: { ...base, N: 80 }, felt: { ...base, N: 55 } })).size < 1);
  assert.ok(hurtDrive(source({ depth: 25 })).size < 0.7 && hurtDrive(source({ depth: 100 })).size > 1, 'a deeper hurt shows more');
  assert.ok(hurtDrive(source({ expression: 0 })).size > 0.75, 'a card that shows little still shows it');
});

test('being coaxed counts once: all the way round, the looks back wait and last what the knobs say', () => {
  const usual = hurtDrive(source()), all = hurtDrive(source({ coaxed: 20 })), once = hurtDrive(source({ coaxed: 1 }));
  assert.ok(Math.abs(all.peekHold - usual.peekHold * HURT_LOOK.peek.coaxedHold) < 0.01, `${all.peekHold}`);
  assert.ok(Math.abs(all.peekEvery - usual.peekEvery * HURT_LOOK.peek.coaxedEvery) < 0.01);
  assert.ok(once.peekHold > usual.peekHold && once.peekHold < usual.peekHold + 0.6 * (all.peekHold - usual.peekHold), 'one coaxing brings her part of the way');
});

test('another character, or the scope lost, starts without her sulk; the same one in a new conversation keeps it', () => {
  const sulking = () => { const p = player(); p.mood(momentView('gene', 'hurt', true)); assert.ok(asked(p.run(3)).yaw > 20); return p; };
  const calm = () => { const p = player(); return asked(p.run(3)).yaw; };
  const next = momentView('one', 'none', true), other = sulking(); other.mood(next);
  const first = other.run(1 / 30);
  assert.equal(other.face.hurt.state, null); assert.ok(corners(first) < 1e-6 && !(first.expr.angry! > 0.01) && !('idleRate' in first));
  assert.ok(asked(first).yaw < calm() + 3);
  const lost = sulking(); lost.face.invalidate(); lost.mood(next); lost.run(1 / 30);
  assert.equal(lost.face.hurt.state, null);
  // Another who is hurt too comes into her own: nothing of the first one's weight or temper.
  const both = sulking(); both.mood(momentView('mumi', 'hurt', true)); both.run(1 / 30);
  assert.equal(both.face.hurt.state?.temper, 'quiet'); assert.ok(both.face.hurt.state!.weight < 0.1);
  const same = sulking(), was = asked(same.run(1 / 30)).yaw; same.mood({ ...momentView('gene', 'hurt', true), conversation: 'conv-2' } as MoodView);
  assert.ok(Math.abs(asked(same.run(1 / 30)).yaw - was) < 2, 'her mood is not the conversation\'s');
});

test('from the engine to her body: one hurt, livelier / flatter / tired, measurably different', () => {
  const p = cardOf('gene'), after = (before: object, tired?: number) => {
    const one = player(); one.mood(hurtView({ on: true, parameters: p, before, ...(tired === undefined ? {} : { tired }) }));
    const early = asked(one.run(0.5)).yaw; return { early, full: asked(one.run(2.5)).yaw, lids: one.run(0.03).softLids };
  };
  const up = after({ N: 30 }), usual = after({}), low = after({ N: -40 }), tired = after({}, 0.95);
  assert.ok(up.full > usual.full + 4 && usual.full > low.full + 4, `${up.full} > ${usual.full} > ${low.full}`);
  assert.ok(up.early > 1.25 * usual.early && usual.early > 1.25 * low.early, `${up.early} > ${usual.early} > ${low.early}`);
  assert.ok(tired.full < usual.full - 6 && tired.lids > usual.lids + 0.1);
});

test('she never turns her face out of sight: a pose that has her half turned already leaves less to turn', () => {
  // `stands`: where her face points without the hurt; the window reads it back with her own turn on it, as last drawn.
  const facing = (stands: number, moment = 'hurt') => {
    const p = player(); p.mood(momentView('gene', moment, true)); let shown = stands, most = 0, step = 0;
    for (let i = 0; i < 135; i++) { const f = p.run(1 / 30, { facing: shown }), own = (f.head.yaw + (f.neck?.yaw ?? 0) + f.torso.yaw), was = shown; shown = stands + own; most = Math.max(most, Math.abs(shown)); step = Math.max(step, Math.abs(shown - was)); }
    return { shown: Math.abs(shown) * DEG, own: Math.abs(shown - stands) * DEG, most: most * DEG, step: step * DEG };
  };
  const sign = (() => { const p = player(); p.mood(momentView('gene', 'hurt', true)); return Math.sign(p.run(3).torso.yaw); })();
  const front = facing(0), half = facing(sign * 30 / DEG), other = facing(-sign * 30 / DEG);
  assert.ok(front.own > 28 && front.shown < 52, `from the front: ${front.shown}`);
  assert.ok(half.shown > 38 && half.most < 58 && half.own > 8, `half turned already: ${half.shown}, at most ${half.most}`);
  assert.ok(other.own > 0.95 * front.own, 'turned the other way: her whole turn');
  assert.ok(half.step < 2.5 && facing(sign * 30 / DEG, 'up').most < 64, 'softly, and livelier too');
});

test('a poke or a pat is answered first: her answer has her face and her look at once, then the hurt comes back', () => {
  for (const model of HURT_MODELS) {
    const p = player({}, model), hurt = momentView(model, 'hurt', true); p.mood(hurt);
    const sulking = p.run(3), was = asked(sulking);
    assert.ok(corners(sulking) + (sulking.expr.sad ?? 0) > 0.5);
    // A poke: the host's picked face, as the window gets it.
    const now = Date.now(), poke = (view: MoodView) => ({ ...view, touchFace: { id: `poke-${model}`, kind: 'click', face: 'smile', smile: 0.6, eyelids: 0, at: now, until: now + 1200 } }) as unknown as MoodView;
    const same = player({}, model); same.run(3); same.mood(poke(momentView(model, 'none', true))); p.mood(poke(hurt));
    const answer = p.run(0.3), calmly = same.run(0.3);
    assert.ok(answer.expr.smileEyes! > 0.05 && answer.expr.smileEyes! > 0.85 * calmly.expr.smileEyes!, `${model}: the same answer as when nothing hurt her (${answer.expr.smileEyes} / ${calmly.expr.smileEyes})`);
    assert.ok(corners(answer) < 0.12 && (answer.expr.angry ?? 0) < 0.12 && (answer.expr.sad ?? 0) < 0.2, `${model}: the hurt is off her face`);
    assert.ok(answer.gaze.pull > 0.85 && Math.abs(answer.gaze.eyeYaw) < 0.05, `${model}: she looks at you`);
    const round = asked(p.run(0.3)); assert.ok(round.yaw + Math.abs(round.pitch) < 0.7 * (was.yaw + Math.abs(was.pitch)), `${model}: and comes round to you`);
    p.run(1.5); const back = asked(p.run(2.5));
    assert.ok(corners(p.run(0.03)) + (p.run(0.03).expr.sad ?? 0) > 0.4 && back.yaw + Math.abs(back.pitch) > 0.55 * (was.yaw + Math.abs(was.pitch)), `${model}: then the hurt comes back`);
    // A hand resting on her head keeps it so for as long as it is there.
    const calm = player({}, model); for (const x of [p, calm]) x.face.setContact({ ...EMPTY_CONTACT, contact: true, hover: 1 });
    const patted = p.run(1.5), usual = calm.run(1.5); assert.ok(corners(patted) < 0.02 && Math.abs(patted.gaze.pull - usual.gaze.pull) < 0.05, `${model}: patted ${patted.gaze.pull}, calm ${usual.gaze.pull}`);
  }
});

test('she still listens and talks: speaking brings her round and takes the mouth, asleep or held there is none of it, and it leaves softly', () => {
  const p = player({ morphNames: [] }), hurt = momentView('gene', 'hurt', true); p.mood(hurt);
  const still = p.run(3), quietTurn = asked(still).yaw, u = still.expr.u ?? 0;
  assert.ok(u > 0.5, 'a model without corners pouts with its lips');
  const talking = p.run(1.5, { speaking: true, voiced: true });
  assert.ok(asked(talking).yaw < 0.8 * quietTurn && talking.gaze.pull > 0.3);
  assert.ok(asked(p.run(1.5, { adjusting: true })).yaw < 2, 'a pull has her body');
  p.run(3);
  // Made up: it eases away, never in one frame.
  p.mood(momentView('gene', 'none', true));
  let last = asked(p.run(0.03)).yaw, step = 0; p.run(4, {}, f => { step = Math.max(step, Math.abs(asked(f).yaw - last)); last = asked(f).yaw; });
  assert.ok(step < 3 && last < 1 && p.face.hurt.state === null, `largest step ${step}`);
  const asleep = player(); asleep.mood({ ...hurt, fatigue: { A: 0.9, F: 0.9, W: 0, phase: 'asleep', sleeping: true, sleepEntryReady: true } } as unknown as MoodView);
  assert.equal(corners(asleep.run(2)), 0);
});

test('a model without the shapes, or without eye bones, says it with its lids and its head', () => {
  const drive = hurtDrive(source()) as HurtDrive, moment = { kind: 'cross' as const, side: 1 as const, drive, peek: false, body: 1, face: 1, away: 1 };
  assert.deepEqual({ ...HURT_POUT }, { named: POUT_NAMED, share: POUT_NAMED_SHARE }, 'the mouth rules know the pout by the same names');
  const all = { slot: () => true, named: () => true }, none = { slot: () => false, named: () => false };
  for (const temper of Object.keys(HURT_TEMPERS) as HurtTemper[]) for (const kind of ['cross', 'sad'] as const) {
    const pose = hurtPose({ ...moment, temper, kind, eyes: true }), full = fitHurt(pose, all, 1), bare = fitHurt(pose, none, 1);
    assert.deepEqual(bare.slots, {});
    assert.ok(bare.lids > 0.25, `${temper} ${kind}: half lids (${bare.lids})`);
    assert.ok(Math.hypot(pose.yaw + bare.head.yaw, pose.pitch + bare.head.pitch, bare.head.roll) >= Math.hypot(pose.yaw + full.head.yaw, pose.pitch + full.head.pitch, full.head.roll) - 1e-9);
    const blind = hurtPose({ ...moment, temper, kind, eyes: false });
    assert.equal(blind.eyeYaw, 0); assert.equal(blind.eyePitch, 0);
    assert.ok(Math.abs(blind.yaw) >= Math.abs(pose.yaw) && Math.hypot(blind.yaw - pose.yaw, blind.pitch - pose.pitch) > 0.05, `${temper}: the head turns the way the eyes would`);
    const left = hurtPose({ ...moment, temper, kind, side: -1, eyes: true }); assert.equal(left.yaw, -pose.yaw); assert.equal(left.pitch, pose.pitch);
  }
  // In the window itself: nothing but a blink slot, no eye bones.
  const p = player({ slots: { blink: 8 }, smile: null, morphNames: [] } as Partial<WindowFaceRig>, 'one'), q = player({}, 'one');
  p.mood(momentView('one', 'hurt', true)); q.mood(momentView('one', 'hurt', true));
  const bare = p.run(3, { eyes: false }), full = q.run(3);
  assert.ok(bare.softLids > 0.25 && asked(bare).yaw > asked(full).yaw + 8 && Math.abs(bare.gaze.eyeYaw) < 0.05);
});

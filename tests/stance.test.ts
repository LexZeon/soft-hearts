/** I-292: how she stands, the rules alone (shared/behaviors/stance/; docs/claude/2026-12-21-i292-standing-plan.md): every move has a reason, nothing steps, any body. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Glide, NO_STANCE, PLAIN_CHARACTER, STANCE_KNOBS, Stance, stanceManner, stanceOn, type StanceCharacter, type StanceFrame, type StanceInput, type StanceMood, type StancePhase } from '../shared/behaviors/stance';

const BODY = { legM: 0.75, ankleHalfM: 0.05, hipHalfM: 0.07, dropM: 0.06, standM: 0.74, forwardM: 0.03 };
const CALM: StanceMood = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };
type Script = (t: number) => Partial<StanceInput>;
function play(seconds: number, fps: number, script: Script = () => ({}), seed = 0.37) {
  const stance = new Stance(seed), frames: (StanceFrame & { t: number; w: number })[] = [];
  for (let i = 0; i <= Math.round(seconds * fps); i++) {
    const t = i / fps, f = stance.frame(i ? 1 / fps : 0, { phase: 'quiet', mood: CALM, body: BODY, owned: false, ...script(t) });
    frames.push({ ...f, t, w: stance.weight });
  }
  return { stance, frames };
}
/** You talk 4–9 s, she thinks to 12 s, says three sentences to 21 s. */
const CHAT: Script = t => {
  const voiced = (t >= 12 && t < 14.5) || (t >= 15.2 && t < 18) || (t >= 18.6 && t < 21);
  const phase: StancePhase = voiced ? 'speaking' : t >= 4 && t < 9 ? 'listening' : t >= 9 && t < 12 ? 'thinking' : 'quiet';
  return { phase, voiced };
};
/** Every goal on one scale: 0.01 is a millimetre or half a degree. */
const channels = (f: StanceFrame) => [f.pelvis.lateral * 10, f.pelvis.forward * 10, f.pelvis.vertical * 10, ...[f.hips, f.waist, f.chest, f.torso, f.head].flatMap(r => [r.pitch, r.yaw, r.roll])];

test('off by default', () => { assert.equal(STANCE_KNOBS.enabled, false); assert.equal(stanceOn(), false); });

test('a glide passes from goal to goal without a step in place, speed or acceleration, whatever the frame rate', () => {
  const run = (fps: number) => { const g = new Glide(), out: number[] = []; for (let i = 0; i <= 4 * fps; i++) { out.push(i ? g.step(1 / fps) : g.value); if (i === fps * 0.5) g.aim(1, 1.2); if (i === fps * 1) g.aim(-0.6, 1.4, 0.2); } return out; };
  const a = run(60), b = run(30);
  b.forEach((v, i) => assert.ok(Math.abs(v - a[i * 2]) < 1e-9, `${i}: ${v} ${a[i * 2]}`));
  const third = (fps: number) => { const v = run(fps); let top = 0; for (let i = 2; i < v.length; i++) top = Math.max(top, Math.abs(v[i] - 2 * v[i - 1] + v[i - 2])); return top; };
  assert.ok(third(120) / third(60) < 0.3, 'halving the step quarters the largest second difference: no corner');
  assert.ok(Math.abs(a.at(-1)! + 0.6) < 1e-9);
});

test('ten quiet minutes: every move of her weight follows a reason, and she is never straight', () => {
  const { stance, frames } = play(600, 30);
  const reasons = stance.reasons;
  assert.ok(reasons.length >= 12 && reasons.length <= 34, `about two changes a minute, was ${reasons.length}`);
  assert.deepEqual([...new Set(reasons.map(r => r.why))].sort(), ['start', 'tired']);
  for (let i = 1; i < frames.length; i++) if (Math.abs(frames[i].w - frames[i - 1].w) > 1e-6) {
    const t = frames[i].t; assert.ok(reasons.some(r => t >= r.t - 1e-6 && t <= r.t + 3.2), `her weight moved at ${t.toFixed(2)} s without a reason`);
  }
  reasons.slice(1).forEach((r, i) => assert.notEqual(r.side, reasons[i].side, 'tired of one leg, she takes the other'));
  const settled = frames.filter(f => !reasons.some(r => f.t >= r.t && f.t < r.t + 3.2));
  assert.ok(Math.min(...settled.map(f => Math.abs(f.pelvis.lateral))) > 0.02, 'her hips are over one foot whenever she has settled');
  assert.ok(Math.min(...settled.map(f => Math.abs(f.hips.roll))) > 0.05, 'and that hip is higher');
  assert.ok(settled.every(f => Math.sign(f.hips.roll) === -Math.sign(f.pelvis.lateral) && Math.sign(f.chest.roll) === Math.sign(f.pelvis.lateral) && Math.sign(f.waist.roll) === Math.sign(f.hips.roll)), 'the waist goes with the hips, the chest bends back over them: a curve, not a leaning post');
});

test('either leg carries her the same way: as far to the side, as low, as tilted', () => {
  const { stance, frames } = play(600, 30), before = stance.reasons.slice(2).map(r => frames.filter(f => f.t < r.t - 0.4).at(-1)!); // long on that leg, tired of it
  const side = (left: boolean, get: (f: StanceFrame) => number) => { const v = before.filter(f => (f.w > 0) === left).map(get); assert.ok(v.length > 3); return v.reduce((a, b) => a + b) / v.length; };
  for (const [what, get, near] of [['height', (f: StanceFrame) => f.pelvis.vertical, 0.0015], ['shift', (f: StanceFrame) => Math.abs(f.pelvis.lateral), 0.004], ['tilt', (f: StanceFrame) => Math.abs(f.hips.roll), 0.02]] as const)
    assert.ok(Math.abs(side(true, get) - side(false, get)) < near, `${what}: ${side(true, get)} on her left, ${side(false, get)} on her right`);
});

test('a talk moves her: gathers herself, back and over, toward you, lets go', () => {
  const { stance, frames } = play(40, 60, CHAT);
  const why = stance.reasons.map(r => r.why), at = (t: number) => frames.find(f => f.t >= t)!;
  assert.deepEqual(why.filter(w => w !== 'sentence' && w !== 'tired'), ['start', 'listening', 'thinking', 'speaking', 'settle']);
  assert.ok(Math.abs(at(8).w) < Math.abs(at(3.9).w) && Math.sign(at(8).w) === Math.sign(at(3.9).w), 'listening: steadier, on the same leg');
  assert.ok(Math.sign(at(11.8).w) !== Math.sign(at(8).w), 'thinking: on the other leg');
  assert.ok(at(11.8).torso.pitch < at(8).torso.pitch - 0.02 && at(14).torso.pitch > at(11.8).torso.pitch + 0.05, 'leans back to think, toward you to speak');
  assert.ok(Math.abs(at(14).pelvis.lateral) > 0.015, 'she does not stand straight to speak');
  const settle = stance.reasons.find(r => r.why === 'settle')!;
  assert.ok(settle.t > 21 + STANCE_KNOBS.phases.joinS - 0.1, 'the gaps between her sentences are not the end of her answer');
});

test('nothing steps, and 60 and 30 fps are the same path', () => {
  const a = play(40, 60, CHAT).frames, b = play(40, 30, CHAT).frames;
  // The same path: at 30 fps a reason of her own (a tired leg) is read up to a frame later, so each value lies where 60 fps has it within that frame.
  let far = 0; const wide = a.map(channels);
  b.forEach((f, i) => channels(f).forEach((v, k) => { const near = [-2, -1, 0, 1, 2].map(d => wide[i * 2 + d]?.[k]).filter(x => x !== undefined); far = Math.max(far, v - Math.max(...near), Math.min(...near) - v); }));
  assert.ok(far < 0.004, `the two paths differ by ${far}`);
  const jump = (frames: StanceFrame[]) => { let top = 0; for (let i = 2; i < frames.length; i++) channels(frames[i]).forEach((v, k) => { top = Math.max(top, Math.abs(v - 2 * channels(frames[i - 1])[k] + channels(frames[i - 2])[k])); }); return top; };
  const fine = jump(play(40, 120, CHAT).frames);
  assert.ok(fine < 0.32 * jump(a), `${fine} ${jump(a)}: the second difference falls with the square of the step: no jump, no kink`);
});

test('the foot that moves is the one she is not standing on', () => {
  const lively: StanceCharacter = { ...PLAIN_CHARACTER, lively: 90, size: 1.1 };
  const { frames } = play(400, 30, () => ({ character: lively }));
  let steps = 0;
  for (let i = 40; i < frames.length; i++) { const now = frames[i].feet!, was = frames[i - 1].feet!; if (now === was) continue;
    for (const side of [0, 1] as const) if (now[side].x !== was[side].x || now[side].z !== was[side].z || now[side].yaw !== was[side].yaw) { steps++; assert.ok(side === 0 ? frames[i].w < -0.4 : frames[i].w > 0.4, `foot ${side} moved with her weight at ${frames[i].w}`); } }
  assert.ok(steps >= 6, `she does move her feet (${steps})`);
  for (const f of frames) for (const foot of f.feet!) assert.ok(Math.hypot(foot.x, foot.z) < 0.08 && Math.abs(foot.yaw) < 0.6);
});

test('nobody stands duck-footed: a foot turns out as a relaxed person\'s does, the wide stance comes from where it stands', () => {
  for (const character of [PLAIN_CHARACTER, { ...PLAIN_CHARACTER, lively: 100, restrained: 0, size: 1.2 }, { ...PLAIN_CHARACTER, restrained: 100, shy: 100, size: 0.8 }]) {
    const feet = play(300, 30, () => ({ character })).frames.map(f => f.feet!);
    const out = Math.max(...feet.flatMap(f => [f[0].yaw, -f[1].yaw])) * 180 / Math.PI;
    assert.ok(out < 14, `${out.toFixed(1)}° out`);
    if (character.lively === 100) assert.ok(Math.max(...feet.map(f => f[0].x - f[1].x)) > 0.05, 'still wide');
  }
});

test('somebody else has her body: all of it eases out, nothing starts, her feet stay, and it comes back', () => {
  const { stance, frames } = play(30, 60, t => ({ owned: t >= 5 && t < 12, phase: t >= 6 && t < 9 ? 'speaking' : 'quiet' }));
  const at = (t: number) => frames.find(f => f.t >= t)!;
  assert.equal(at(5 + STANCE_KNOBS.yieldS + 0.05).on, 0);
  assert.ok(channels(at(8)).every(v => v === 0) && at(8).idleSway === 1);
  assert.equal(at(11.9).feet, at(4.9).feet, 'her feet stay where they stand');
  assert.ok(at(5.1).on > 0.8, 'eased, not cut');
  assert.ok(stance.reasons.every(r => r.t < 5 || r.t >= 12));
  assert.ok(at(14).on === 1);
});

test('a gesture on top: what moves finishes, nothing new starts', () => {
  const { stance, frames } = play(200, 30, t => ({ busy: t > 2 }));
  assert.deepEqual(stance.reasons.map(r => r.why), ['start']);
  assert.ok(frames.every(f => f.t < 1.5 || f.on === 1), 'she keeps standing her way under it');
});

test('mood, closeness and character each show, and none stands like a post', () => {
  const m = (mood: StanceMood, c: Partial<StanceCharacter> = {}) => stanceManner({ ...CALM, ...mood }, { ...PLAIN_CHARACTER, ...c }), plain = m({});
  assert.ok(m({ M: 70, D: 30 }).slump > plain.slump + 4 && m({ M: 70, D: 30 }).headDown > 3 && m({ M: 70 }).speed < plain.speed);
  assert.ok(m({ D: 85, N: 75 }).slump < plain.slump);
  assert.ok(m({ C: 90 }).depth < plain.depth && m({ E: 90 }).depth > plain.depth);
  assert.ok(m({ O: 90 }).lean > 1.5 && m({ O: 90 }).turnAway === 0 && m({ O: 10 }).lean < -1 && m({ O: 10 }).turnAway > 8);
  assert.ok(m({}, { clingy: 95 }).lean > plain.lean);
  assert.ok(m({}, { restrained: 90 }).depth < plain.depth && m({}, { lively: 90 }).depth > plain.depth && m({}, { shy: 90 }).headDown > 2 && m({}, { shy: 90 }).toeIn < 0);
  assert.ok(m({}, { often: 1.2 }).restless > m({}, { often: 0.8 }).restless);
  assert.deepEqual([plain.lean, plain.turnAway, plain.headDown, plain.slump].map(v => v + 0), [0, 0, 0, 0], 'all plain: nothing added');
  for (const character of [{}, { restrained: 100, shy: 100, lively: 0, size: 0.8, often: 0.8 }]) for (const mood of [{}, { C: 100, E: 0 }, { M: 100, D: 0 }]) {
    const frames = play(60, 30, () => ({ mood: { ...CALM, ...mood }, character: { ...PLAIN_CHARACTER, ...character } })).frames.filter(f => f.t > 2 && f.t < 12);
    assert.ok(Math.min(...frames.map(f => Math.abs(f.pelvis.lateral))) > 0.01, JSON.stringify({ character, mood }));
  }
});

test('another character moves by her own habits, without a jump', () => {
  const stance = new Stance(0.2), input = { phase: 'quiet' as const, mood: CALM, body: BODY, owned: false };
  let last: number[] = [], worst = 0;
  for (let i = 0; i <= 600; i++) { if (i === 300) stance.reseed(0.9); const v = channels(stance.frame(i ? 1 / 60 : 0, input)); if (i > 120) worst = Math.max(worst, ...v.map((x, k) => Math.abs(x - last[k]))); last = v; }
  assert.ok(worst < 0.1, `${worst}`);
});

test('broken numbers in, finite goals out', () => {
  const { frames } = play(20, 30, () => ({ mood: { D: NaN, O: Infinity, M: -5 } as StanceMood, body: { legM: NaN, ankleHalfM: 0, hipHalfM: Infinity, dropM: NaN, standM: 0, forwardM: Infinity }, character: { ...PLAIN_CHARACTER, size: NaN, speed: 0, often: NaN } }));
  assert.ok(frames.every(f => channels(f).every(Number.isFinite) && f.feet!.every(p => Number.isFinite(p.x + p.z + p.yaw))));
  assert.equal(NO_STANCE.on, 0);
});

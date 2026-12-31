/**
 * I-292: a hand on her or at her (a pat, the pointer only passing over her head, a pinched cheek, a snack) does not take her stance away.
 * She stays on the leg she is on, nothing new of her weight starts while the hand is there nor at once when it has left, her sinking and a
 * stance on its way back stop where they are, only her upper body comes toward you when she begins to answer, and what really needs her body
 * (a pull) still takes it. On the real frame loop, the contact handed in as the stage hands it (the face's and the body's).
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { STANCE_KNOBS, Stance, setStanceOn, type StanceInput } from '../shared/behaviors/stance';
import type { MoodContact } from '../src/mood/mood-feedback';
import { STAND_SCENES } from '../scripts/dev/i292-standing/cases';
import type { StandFrame, StandScript } from '../scripts/dev/i292-standing/loop';
import { ankles, at, noJump, run } from './helpers/stance-run';

afterEach(() => setStanceOn(null));
const quiet: StandScript = { ...STAND_SCENES.quiet, seconds: 14 };
const NONE: MoodContact = { contact: false, feeding: false, prepared: false, x: 0, y: 0, velocityX: 0, velocityY: 0, speed: 0 };
const PAT: MoodContact = { ...NONE, contact: true, hover: 1, y: -0.2 };
const PINCH: MoodContact = { ...NONE, contact: true, hover: 1, pinch: { hover: false, pinching: true, side: 'left', x: 0.1, y: 0 } };
const SNACK: MoodContact = { ...NONE, feeding: true, prepared: true, near: 1 };
/** `touch` at her over the spans, as the stage's setMoodContact hands it on: the face hears it, and a pat (contact) reaches the body. */
function hand(touch: MoodContact | ((t: number) => MoodContact), spans: readonly (readonly [number, number])[]): Partial<StandScript> {
  const now = (t: number) => spans.some(([a, b]) => t >= a && t < b) ? typeof touch === 'function' ? touch(t) : touch : NONE;
  return { before: (t, face) => face.setContact(now(t)), extra: t => ({ pat: now(t).contact }) };
}
/** A stroke: the hand moves to and fro over her head. */
const stroke = (t: number): MoodContact => ({ ...PAT, x: 0.4 * Math.sin(t * 5), velocityX: 2 * Math.cos(t * 5), speed: Math.abs(2 * Math.cos(t * 5)) });
/** The furthest her hips get (mm, sideways over her feet) from where the same seconds have them with no hand at all (her idle sways under both; left alone she sinks on into her leg, up to some 10 mm by then; a stance taken away is 30 to 50). */
const travel = (f: readonly StandFrame[], free: readonly StandFrame[], from: number, to: number) => Math.max(...f.flatMap((x, i) => x.t >= from && x.t < to ? [Math.abs(x.hipX - free[i].hipX)] : []));
/** Why she moved, after her first frames. */
const whys = (f: readonly StandFrame[]) => f.filter(x => x.t > 1.5).map(x => x.why!.why);

const HANDS: Record<string, readonly [MoodContact | ((t: number) => MoodContact), readonly (readonly [number, number])[]]> = {
  'the pointer passing over her head': [PAT, [[5, 5.3], [7, 7.15]]],
  'a hand resting on her head': [PAT, [[5, 9]]],
  'a hand stroking her head': [stroke, [[5, 9]]],
  'a pinched cheek': [PINCH, [[5, 9]]],
  'a snack at her mouth': [SNACK, [[5, 9]]],
};
for (const [what, [touch, spans]] of Object.entries(HANDS)) test(`${what} does not take her stance: she stays on her leg, nothing jumps`, async () => {
  for (const [model, fps] of [['gene', 60], ['gene', 30], ['one', 30], ['mumi', 30]] as const) {
    const script = { ...quiet, ...hand(touch, spans) }, on = await run(model, fps, script, true), off = await run(model, fps, script, false), free = await run(model, fps, quiet, true);
    noJump(on, off, fps, `${what}, ${model}`);
    assert.ok(Math.abs(at(on, 4.9).pelvisTilt) > 3, 'she stood on one leg');
    assert.ok(on.filter(f => f.t >= 5 && f.t < 12).every(f => Math.sign(f.pelvisTilt) === Math.sign(at(on, 4.9).pelvisTilt) && Math.abs(f.pelvisTilt) > 3), `${what}, ${model}: still on that leg`);
    assert.ok(travel(on, free, 5, 12) < 12, `${what}, ${model}, ${fps}: her hips went ${travel(on, free, 5, 12).toFixed(1)} mm from under the hand`);
    ankles(at(on, 11.9)).forEach((v, k) => assert.ok(Math.abs(v - ankles(at(on, 4.9))[k]) < 1, 'her feet stayed'));
  }
});

test('a tired leg under a resting hand: she changes only a while after the hand has gone, and then as ever', async () => {
  const FROM = 3, TO = 70; // a leg is tired after 26..52 s: without the hand she would have changed
  for (const fps of [30]) {
    const on = await run('gene', fps, { ...quiet, seconds: 90, ...hand(PAT, [[FROM, TO]]) }, true);
    assert.ok(whys(on.filter(f => f.t < TO + STANCE_KNOBS.hand.restS[0])).every(w => w === 'start'), 'no change of legs under the hand, nor at once after it');
    assert.ok(whys(on).find(w => w !== 'start') === 'tired', 'the leg gets tired of her again once she is left to herself');
  }
});

test('what you say and she answers under a resting hand moves her weight only after the hand has gone: her upper body alone answers', async () => {
  const chat: StandScript = { seconds: 30, typing: [[4, 7]], sent: [7], waiting: [[7, 9]], speaking: [[9, 12]] };
  const moves = (f: readonly StandFrame[]) => [...new Set(whys(f))];
  const free = await run('gene', 30, chat, true);
  assert.ok(moves(free).includes('thinking') && moves(free).includes('speaking'), 'left alone, the talk moves her');
  for (const [what, touch] of [['a hand on her head', PAT], ['a snack at her mouth', SNACK], ['the pointer on her cheek', { ...NONE, hover: 1 }]] as const) {
    const held = await run('gene', 30, { ...chat, ...hand(touch, [[3, 16]]) }, true), under = held.filter(f => f.t >= 5 && f.t < 16 + STANCE_KNOBS.hand.restS[0]).map(f => f.pelvisTilt);
    assert.deepEqual(moves(held.filter(f => f.t < 16 + STANCE_KNOBS.hand.restS[0])), ['start', 'speaking'], what);
    assert.ok(under.every(v => Math.sign(v) === Math.sign(under[0]) && Math.abs(v) > 3), `${what}: her hip line moved from ${Math.min(...under).toFixed(1)}° to ${Math.max(...under).toFixed(1)}°`);
    assert.ok(moves(held).includes('settle'), 'once the hand has gone she lets go as after any answer');
  }
});

test('a pat that grows into a pull hands over without a jump; a pull still takes her body', async () => {
  for (const fps of [60, 30]) {
    const script: StandScript = { ...quiet, ...hand(PAT, [[5, 7]]), pulled: [[7, 10]] };
    const on = await run('gene', fps, script, true), off = await run('gene', fps, script, false);
    noJump(on, off, fps, 'pat into pull');
    assert.ok(Math.abs(at(on, 8.5).pelvisTilt) < 1.6, `level hips under the pull: ${at(on, 8.5).pelvisTilt}`);
    assert.ok(Math.abs(at(on, 13.5).pelvisTilt) > 3, 'and back on one leg after it');
  }
});

test('the hand on her as the pull ends: her stance waits for the hand to go, then comes back without a jump', async () => {
  const script: StandScript = { ...quiet, seconds: 24, pulled: [[5, 8]], ...hand(PAT, [[7, 12]]) };
  const on = await run('gene', 30, script, true), off = await run('gene', 30, script, false);
  noJump(on, off, 30, 'pull under a hand');
  assert.ok(Math.abs(at(on, 11.9).pelvisTilt) < 1.6, 'nothing slides back under the hand');
  assert.ok(Math.abs(at(on, 20).pelvisTilt) > 3, 'and it is back once she is left alone');
});

test('a leg she is sinking into: under a resting hand her hips stay as low as they are, for a minute', async () => {
  for (const model of ['gene', 'one', 'mumi'] as const) {
    const on = await run(model, 30, { ...quiet, seconds: 66, ...hand(PAT, [[3, 66]]) }, true);
    const mean = (from: number, to: number, of: (f: StandFrame) => number) => { const v = on.filter(f => f.t >= from && f.t < to).map(of); return v.reduce((a, b) => a + b, 0) / v.length; };
    const aside = Math.abs(mean(58, 66, f => f.hipX) - mean(4, 12, f => f.hipX)), down = Math.abs(mean(58, 66, f => f.hipY) - mean(4, 12, f => f.hipY));
    assert.ok(aside < 2.5 && down < 1.5, `${model}: her hips went ${aside.toFixed(1)} mm aside and ${down.toFixed(1)} mm down`);
  }
});

test('a hand that comes while she is on her way back from a pull: she stops there, softly, and goes on when it has gone', async () => {
  for (const [model, fps] of [['gene', 60], ['gene', 30], ['one', 30], ['mumi', 30]] as const) {
    const script: StandScript = { ...quiet, seconds: 24, pulled: [[5, 8]], ...hand(PAT, [[8.3, 14]]) };
    const on = await run(model, fps, script, true), off = await run(model, fps, script, false);
    noJump(on, off, fps, `back under a hand, ${model}`);
    const tilts = on.filter(f => f.t >= 9.5 && f.t < 14 + STANCE_KNOBS.hand.restS[0]).map(f => Math.abs(f.pelvisTilt));
    assert.ok(Math.max(...tilts) < 2.5, `${model}, ${fps}: her hip line tilted ${Math.max(...tilts).toFixed(1)}° under the hand`);
    assert.ok(Math.abs(at(on, 23).pelvisTilt) > 3, 'and she stands her way again afterwards');
  }
});

test('she answers while she is patted: she comes out of her thinking lean toward you, and her head does not slide from under the hand', async () => {
  for (const [model, fps, scene, from] of [['gene', 60, 'quiet', 7], ['gene', 30, 'quiet', 7], ['one', 30, 'sad', 7], ['mumi', 30, 'sad', 7], ['gene', 30, 'distant', 5], ['mumi', 30, 'close', 3]] as const) {
    const talk: StandScript = { seconds: 13, mood: STAND_SCENES[scene].mood, sent: [4], waiting: [[4, 8]], speaking: [[8, 13]], ...hand(PAT, [[from, 13]]) };
    const on = await run(model, fps, talk, true), off = await run(model, fps, talk, false), was = at(on, 7.9), said = on.filter(f => f.t >= 8), what = `${model}, ${scene}, ${fps}`;
    noJump(on, off, fps, what);
    // What her stance adds to her lean, before and after her first word: from behind her hips to toward you.
    const lean = (t: number) => at(on, t).lean - at(off, t).lean;
    assert.ok(lean(11) - lean(7.9) > (from === 3 ? 0.8 : 1.8), `${what}: she stayed leaning back (${lean(7.9).toFixed(1)}° to ${lean(11).toFixed(1)}°)`);
    const aside = Math.max(...said.map(f => Math.abs(f.crownX - was.crownX)));
    assert.ok(aside < 12, `${what}: the top of her head went ${aside.toFixed(1)} mm sideways`);
    assert.ok(said.every(f => Math.abs(f.hipX - was.hipX) < 3 && Math.abs(f.pelvisTilt - was.pelvisTilt) < 1), `${what}: her weight stayed`);
    ankles(said.at(-1)!).forEach((v, k) => assert.ok(Math.abs(v - ankles(was)[k]) < 1, 'her feet stayed'));
  }
});

const BODY = { legM: 0.75, ankleHalfM: 0.05, hipHalfM: 0.07, dropM: 0.06, standM: 0.74, forwardM: 0.03 };
test('rules: a hand keeps her wholly on her stance at any frame rate, and no foot leaves the floor under it', () => {
  for (const fps of [60, 30]) for (const seed of [0.11, 0.37, 0.83]) {
    const stance = new Stance(seed), values = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };
    let feet = '', weight = 0;
    for (let i = 0; i <= 40 * fps; i++) {
      const t = i / fps, held = t >= 8 && t < 30;
      const input: StanceInput = { phase: t >= 9 && t < 14 ? 'listening' : t >= 14 && t < 18 ? 'thinking' : 'quiet', mood: t > 20 ? { ...values, M: 90, D: 10 } : values, body: BODY, owned: false, hand: held };
      const f = stance.frame(i ? 1 / fps : 0, input);
      if (t < 8) { feet = JSON.stringify(f.feet); weight = stance.weight; continue; }
      if (!held) continue;
      assert.equal(f.on, 1); assert.equal(JSON.stringify(f.feet), feet, `a foot moved at ${t}`);
      assert.ok(Math.abs(stance.weight - weight) < 1e-9, `her weight moved at ${t}: ${stance.weight} from ${weight}`);
    }
    assert.ok(stance.reasons.some(r => r.t > 30 + STANCE_KNOBS.hand.restS[0] - 1e-6), 'afterwards she goes on');
    assert.ok(!stance.reasons.some(r => r.t > 8 && r.t < 30 + STANCE_KNOBS.hand.restS[0] - 1e-6), 'and not before');
  }
});

test('rules: a hand that comes right after a change of legs: the foot that was to step waits, and she does not sink further', () => {
  const values = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };
  for (const seed of [0.11, 0.37, 0.83]) {
    const play = (from: number) => {
      const stance = new Stance(seed);
      return Array.from({ length: 90 * 30 }, (_, i) => ({ t: i / 30, f: stance.frame(i ? 1 / 30 : 0, { phase: 'quiet', mood: values, body: BODY, owned: false, hand: i / 30 >= from && i / 30 < from + 12 }),
        why: stance.reasons.at(-1)! }));
    };
    const change = play(Infinity).find(x => x.why.why === 'tired')!.why.t;
    const under = play(change + 0.1).filter(x => x.t >= change + 0.1 && x.t < change + 12.1);
    const feet = JSON.stringify(under[0].f.feet), settled = under.filter(x => x.t > change + 4);
    assert.ok(under.every(x => JSON.stringify(x.f.feet) === feet), `seed ${seed}: a foot stepped under the hand`);
    assert.ok(Math.max(...settled.map(x => x.f.pelvis.lateral)) - Math.min(...settled.map(x => x.f.pelvis.lateral)) < 1e-9, `seed ${seed}: her weight went on moving`);
  }
});

const VALUES = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };
/** The rules alone at 60 fps; `sunk`: how far she has given in to the leg she is on (STANCE_KNOBS.rest.fresh: just on it, 1: tired of it). */
function rules(seed: number, seconds: number, input: (t: number) => Partial<StanceInput>) {
  const stance = new Stance(seed), fps = 60;
  return Array.from({ length: seconds * fps }, (_, i) => {
    const t = i / fps, f = stance.frame(i ? 1 / fps : 0, { phase: 'quiet', mood: VALUES, body: BODY, owned: false, ...input(t) });
    return { t, f, weight: stance.weight, sunk: Math.abs(f.hips.roll) / (STANCE_KNOBS.pose.hipTilt * Math.PI / 180 * Math.abs(stance.weight) * Math.max(1e-9, f.on)), why: stance.reasons.at(-1)! };
  });
}
type Ruled = ReturnType<typeof rules>[number];
const spread = (f: readonly Ruled[], of: (x: Ruled) => number) => Math.max(...f.map(of)) - Math.min(...f.map(of));

test('rules: her sinking stops under a hand and goes on after it; the tiredness of the leg she has just left goes all the same', () => {
  for (const seed of [0.11, 0.37, 0.83]) {
    const change = rules(seed, 60, () => ({})).find(x => x.why.why === 'tired')!.why.t;
    const late = rules(seed, Math.ceil(change) + 60, t => ({ hand: t >= change + 10 && t < change + 13 })), under = late.filter(x => x.t >= change + 10 && x.t < change + 13 + STANCE_KNOBS.hand.restS[0]);
    assert.ok(under[0].sunk > STANCE_KNOBS.rest.fresh + 0.005 && under[0].sunk < 0.99, `seed ${seed}: she was sinking (${under[0].sunk})`);
    assert.ok(spread(under, x => x.f.pelvis.vertical) < 1e-9 && spread(under, x => x.f.pelvis.lateral) < 1e-9, `seed ${seed}: she went on sinking`);
    const after = late.filter(x => x.t >= change + 13 && x.why.t <= change + 1e-6);
    assert.ok(Math.max(...after.map(x => x.sunk)) > under[0].sunk + 0.02, `seed ${seed}: and never after the hand`);
    const soon = rules(seed, Math.ceil(change) + 10, t => ({ hand: t >= change + 0.1 })).at(-1)!;
    assert.ok(Math.abs(soon.sunk - STANCE_KNOBS.rest.fresh) < 1e-6, `seed ${seed}: a fresh leg, stood on as a tired one: ${soon.sunk}`);
  }
});

test('rules: a hand on her way back slows her stance to a stop and lets it go on, never at a corner', () => {
  for (const late of [0.05, 0.4, 0.8, 0.95]) {
    const f = rules(0.37, 30, t => ({ owned: t >= 5 && t < 8, hand: t >= 8 + late && t < 14 })), on = f.map(x => x.f.on), stop = 8 + late + STANCE_KNOBS.hand.stopS + 0.02;
    const held = f.filter(x => x.t >= stop && x.t < 14 + STANCE_KNOBS.hand.restS[0]);
    assert.ok(spread(held, x => x.f.on) === 0 && held[0].f.on < 1, `${late}: she went on back to ${held.at(-1)!.f.on}`);
    assert.equal(on.at(-1), 1);
    // Her way back alone changes its pace by less than this from one frame to the next.
    const kink = (from: number, to: number) => Math.max(...f.flatMap((x, i) => i > 1 && x.t >= from && x.t < to ? [Math.abs(on[i] - 2 * on[i - 1] + on[i - 2])] : []));
    assert.ok(kink(8, 30) < 0.004, `${late}: ${kink(8, 30)}`);
  }
});

test('rules: under a hand only her first word moves her, once; the hand gone in the middle of a sentence starts nothing', () => {
  for (const seed of [0.05, 0.11, 0.37, 0.52, 0.83, 0.95]) {
    const phase = (t: number) => t < 6 ? 'quiet' as const : t < 8 ? 'listening' as const : t < 12 ? 'thinking' as const : t < 40 ? 'speaking' as const : 'quiet' as const;
    const f = rules(seed, 60, t => ({ phase: phase(t), hand: t >= 10 && t < 20 })), before = f.find(x => x.t >= 11.99)!, during = f.filter(x => x.t >= 12 && x.t < 20), after = during.at(-1)!;
    assert.ok(before.f.torso.pitch < 0 && after.f.torso.pitch > 0, `seed ${seed}: back ${before.f.torso.pitch}, then toward you ${after.f.torso.pitch}`);
    assert.ok(spread(during, x => x.weight) < 1e-9 && new Set(during.map(x => JSON.stringify(x.f.feet))).size === 1, `seed ${seed}: her weight and her feet stay`);
    assert.deepEqual([...new Set(f.filter(x => x.t >= 12 && x.t < 40).map(x => `${x.why.why} ${x.why.t.toFixed(1)}`))].length, 1, `seed ${seed}: one move from her first word to her last`);
    assert.equal(f.find(x => x.t >= 42)!.why.why, 'settle');
    // Thinking alone starts nothing under a hand; nor does her answer while somebody has her body.
    const idle = rules(seed, 20, t => ({ phase: t < 8 ? 'quiet' : t < 12 ? 'listening' : 'thinking', hand: t >= 6 })), pulled = rules(seed, 20, t => ({ phase: t < 8 ? 'quiet' : 'speaking', hand: t >= 6, owned: t >= 7 }));
    assert.equal(idle.at(-1)!.why.why, 'start'); assert.equal(pulled.at(-1)!.why.why, 'start');
  }
});

for (const fps of [60, 30]) test(`a stance somebody else's hold has taken whole waits under a hand, and eases back once it has gone (${fps} fps)`, () => {
  const stance = new Stance(0.37), body = { legM: 0.75, ankleHalfM: 0.05, hipHalfM: 0.07, dropM: 0.06, standM: 0.74, forwardM: 0.03 };
  const step = (more: Partial<StanceInput>) => stance.frame(1 / fps, { phase: 'quiet', mood: null, body, owned: false, ...more });
  for (let i = 0; i < 3 * fps; i++) step({ owned: true });
  for (let i = 0; i < 2 * fps; i++) { const f = step({ hand: true }); assert.equal(f.on, 0); assert.equal(Math.abs(f.pelvis.lateral), 0); }
  let was = 0, most = 0;
  for (let i = 0; i < 6 * fps; i++) { const { on } = step({}); most = Math.max(most, on - was); was = on; }
  assert.equal(was, 1, 'she comes back');
  assert.ok(most < 3 / fps, `no step on the way back (${most.toFixed(3)} in one frame)`);
});

/**
 * Her weight while her small window is dragged (I-308 prototype, off by default; docs/claude/2026-12-23-window-inertia.md): the numbers, on
 * the window's real frame loop and real bundled models. tests/helpers/window-inertia-run.ts drives it.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { inertiaFeel, WINDOW_INERTIA_KNOBS as K, WindowInertia, YankFaces, windowInertiaOn, windowPlace, type WindowPlace } from '../shared/behaviors/window-inertia';
import type { HerMood } from '../shared/mood';
import { hurtView } from './helpers/hurt-scene';
import { gap, HAND, handAt, inertiaRun, NEUTRAL, peaks, rideRun, slid, steps, type InertiaAsk } from './helpers/window-inertia-run';

const calm: HerMood = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 }, usual = inertiaFeel({ lively: 50, restrained: 50, shy: 50 }, calm);
const PX_M = 280;
/** The drive alone: a hand's path (CSS px), read as the page reads it. */
function play(moves: readonly { at: number; over: number; dx: number; dy?: number }[], { fps = 60, seconds = 4, held = (_t: number) => true, place = (t: number) => handAt(moves, t), feel = usual }: { fps?: number; seconds?: number; held?: (t: number) => boolean; place?: (t: number) => WindowPlace; feel?: typeof usual } = {}) {
  const drive = new WindowInertia(), out = [];
  for (let i = 0; i <= Math.round(fps * seconds); i++) { const t = i / fps, p = place(t); out.push({ t, moving: false, ...structuredClone(drive.frame(1 / fps, { x: p.x / PX_M, y: -p.y / PX_M }, held(t), feel)) }); out.at(-1)!.moving = drive.moving; }
  return out;
}
const far = (values: number[]) => Math.max(...values.map(Math.abs));

test('it is off as shipped, and needs its switch', () => { assert.equal(K.enabled, false); assert.equal(windowInertiaOn(), false); });

test('a slow move is exactly nothing; a drag leaves her behind, her hips first, her head last; stopping swings her past and she comes to rest', () => {
  assert.equal(far(play(HAND.slow, { seconds: 6 }).flatMap(p => [p.hips.x, p.hips.y, p.chest.x, p.head.x, p.head.y, p.hair.x, p.hair.y])), 0);
  const run = play(HAND.yank, { seconds: 5 }), at = (part: 'hips' | 'chest' | 'head') => peaks(run.map(p => p[part].x), 60), hips = at('hips'), chest = at('chest'), head = at('head');
  for (const p of [hips, chest, head]) { assert.ok(p.first < -0.4, `left behind: ${p.first}`); assert.ok(p.back > 0.25, `past it once it stops: ${p.back}`); }
  assert.ok(hips.firstAt <= chest.firstAt && chest.firstAt < head.firstAt, `${hips.firstAt} ${chest.firstAt} ${head.firstAt}`);
  assert.ok(hips.backAt < chest.backAt && chest.backAt < head.backAt, `${hips.backAt} ${chest.backAt} ${head.backAt}`);
  assert.equal(run.at(-1)!.moving, false, 'still again a few seconds later');
});

test('30, 60 and 144 frames a second sway alike, and a window that arrives in steps does not shake her', () => {
  const at = (fps: number) => play(HAND.yank, { fps }).filter((_, i) => i % (fps / (fps === 144 ? 6 : 30)) === 0), slow = at(30), quick = at(60);
  for (let i = 0; i < slow.length; i++) for (const part of ['hips', 'chest', 'head'] as const) assert.ok(Math.abs(slow[i][part].x - quick[i][part].x) < 0.06, `${part} ${i / 30}s`);
  // As measured in the real app: whole pixels, and the page sees the window move every two or three frames only.
  const seen = (moves: Parameters<typeof play>[0]) => (t: number) => { const i = Math.round(t * 60), h = (Math.floor(i / 5) * 5 + (i % 5 >= 3 ? 3 : 0)) / 60, p = handAt(moves, h); return { x: Math.round(p.x), y: Math.round(p.y) }; }, jumpy = seen(HAND.yank);
  assert.equal(far(play(HAND.slow, { seconds: 6, place: seen(HAND.slow) }).flatMap(p => [p.head.x, p.hair.x])), 0, 'and a slow move in steps is still nothing');
  const clean = play(HAND.yank), rough = play(HAND.yank, { place: jumpy }), change = (r: typeof clean) => far(r.slice(2).map((p, i) => p.head.x - 2 * r[i + 1].head.x + r[i].head.x));
  assert.ok(change(rough) < 1.6 * change(clean), `${change(rough)} against ${change(clean)}`);
  // One pixel back and forth under a still hand is not a move.
  assert.equal(far(play([], { place: t => ({ x: Math.round(t * 60) % 2, y: 0 }) }).map(p => p.head.x)), 0);
});

test('only your hand carries her: the app moving its own window, another screen, a stall: nothing', () => {
  assert.equal(far(play(HAND.yank, { held: () => false }).flatMap(p => [p.head.x, p.hair.x])), 0);
  // Your hand has gone and she still swings: the app putting its window somewhere now changes nothing of it.
  const after = [{ at: 0.5, over: 0.24, dx: 520 }], let_go = { held: (t: number) => t < 0.8 }, moved = play([...after, { at: 1, over: 0.2, dx: -500 }], let_go), alone = play(after, let_go);
  assert.ok(far(alone.slice(66).map(p => p.head.x)) > 0.1); assert.deepEqual(moved.map(p => p.head), alone.map(p => p.head));
  assert.equal(far(play([], { place: t => ({ x: t > 1 ? 1900 : 0, y: 0 }) }).map(p => p.head.x)), 0);
  assert.equal(far(play([], { place: t => t > 1 && t < 1.2 ? { x: NaN, y: 0 } : { x: 0, y: 0 } }).map(p => p.head.x)), 0);
});

test('she steadies once when it stops: down, not up, and more after a yank than after a small move', () => {
  const low = (run: ReturnType<typeof play>) => Math.min(...run.map(p => p.hips.y)), yank = low(play(HAND.yank)), small = low(play([{ at: 0.5, over: 0.7, dx: 260 }]));
  assert.ok(yank < -0.3 && small < -0.03 && small > yank * 0.75, `${yank} ${small}`);
  const run = play(HAND.yank), dips = run.filter((p, i) => i > 0 && i < run.length - 1 && p.hips.y < -0.2 && p.hips.y < run[i - 1].hips.y && p.hips.y <= run[i + 1].hips.y);
  assert.equal(dips.length, 1);
});

test('however hard the pull, she and her hair are bounded', () => {
  const mad = play(Array.from({ length: 30 }, (_, i) => ({ at: i * 0.1, over: 0.1, dx: i % 2 ? -600 : 600, dy: i % 3 ? 400 : -400 })), { feel: { ...usual, size: 1.35 } });
  for (const p of mad) { assert.ok(Math.hypot(p.hair.x, p.hair.y) <= K.hairLimit); for (const part of [p.hips, p.chest, p.head]) assert.ok(Math.abs(part.x) <= 1.25 * 1.35 && Math.abs(part.y) <= 1.25 * 1.35); }
});

test('who she is and how she feels: size, tempo, settling and the face', () => {
  assert.deepEqual([usual.size, usual.tempo, usual.damping, usual.eyes], [1, 1, 0, 1]);
  const lively = inertiaFeel({ lively: 90, restrained: 20, shy: 30 }, calm), quiet = inertiaFeel({ lively: 20, restrained: 85, shy: 75 }, calm);
  assert.ok(lively.size > 1.2 && quiet.size < 0.85 && lively.startle > 2 * quiet.startle && lively.smile > quiet.smile && quiet.lips > 0.8 && lively.lips === 0 && usual.lips === 0);
  const sleepy = inertiaFeel(null, { ...calm, A: 0.75 }), tense = inertiaFeel(null, { ...calm, C: 85 }), alert = inertiaFeel(null, { ...calm, N: 85 }), glad = inertiaFeel(null, { ...calm, E: 85, D: 75 });
  assert.ok(sleepy.tempo < 0.75 && sleepy.eyes < 0.2); assert.ok(tense.size < 0.8 && tense.damping > 0.15 && tense.tempo > 1); assert.ok(alert.startle > usual.startle * 1.2); assert.ok(glad.smile > usual.smile * 1.2);
  const settledAt = (feel: typeof usual) => { const run = play(HAND.yank, { seconds: 8, feel }); return Math.max(...run.map((p, i) => Math.abs(p.head.x) > 0.04 ? i : 0)) / 60; };
  assert.ok(settledAt(tense) < settledAt(usual) && settledAt(usual) < settledAt(sleepy));
});

test('her face: a quick yank only, once each, and the start wears off while the look at you stays; asleep: nothing, and nothing kept for later', () => {
  const faces = new YankFaces(), seen: { surprise: number; smile: number; glance: number }[] = [];
  const yank = (speed: number, off = false) => { let surprise = 0, smile = 0, glance = 0; for (let i = 0; i < 240; i++) { const f = faces.frame(1 / 60, i < 12 ? speed : 0, off, usual); if (f) { surprise = Math.max(surprise, f.surprise); smile = Math.max(smile, f.smile); glance = Math.max(glance, f.glance); } } return { surprise, smile, glance }; };
  assert.deepEqual(yank(0.4), { surprise: 0, smile: 0, glance: 0 }, 'an ordinary move is not a yank');
  for (let i = 0; i < 6; i++) seen.push(yank(0.95));
  assert.ok(seen[0].surprise > 0.3 && seen[5].surprise < 0.45 * seen[0].surprise, `${seen[0].surprise} ${seen[5].surprise}`);
  assert.ok(seen[5].glance > 0.9 && seen[5].smile > 0.6 * seen[0].smile);
  assert.deepEqual(yank(0.95, true), { surprise: 0, smile: 0, glance: 0 }); assert.equal(faces.active, false);
  for (let i = 0; i < 60 * 60 * 15; i++) faces.frame(1 / 60, 0, false, usual);
  assert.ok(yank(0.95).surprise > 0.9 * seen[0].surprise, 'new again after a quarter of an hour');
});

test('an everyday move (440 px in 0.7 s) sways her and leaves her face alone; a yank does not', () => {
  const shows = (moves: Parameters<typeof play>[0]) => { const faces = new YankFaces(); return play(moves).some(p => faces.frame(1 / 60, p.speed, false, usual) !== null); };
  assert.ok(far(play([{ at: 0.5, over: 0.7, dx: 440 }]).map(p => p.head.x)) > 0.3);
  assert.equal(shows([{ at: 0.5, over: 0.7, dx: 440 }]), false); assert.equal(shows(HAND.yank), true);
});

test('a still hand is no pull, whatever the scale she is drawn at does: the camera eases, the window grows, Windows puts it on another screen\'s grid', async () => {
  const sway = async (at: Parameters<typeof rideRun>[0]['at']) => far((await rideRun({ at, seconds: 2.5 })).flatMap(p => [p.head.x, p.head.y, p.hair.x, p.speed]));
  assert.equal(await sway(t => ({ x: 1900, y: 700, height: 640 - 90 * Math.min(1, Math.max(0, (t - 0.5) / 0.4)) })), 0);
  assert.equal(await sway(t => ({ x: 1900, y: 700, height: t > 1 ? 768 : 640 })), 0);
  assert.equal(await sway(t => t > 1 ? { x: 1583, y: 583, height: 768, ratio: 2.4 } : { x: 1900, y: 700, height: 640, ratio: 2 }), 0);
});

test('her face answers your hand, not how small she is drawn: an everyday move in a small window is still no yank, a yank is one in a large one', async () => {
  const face = async (move: { at: number; over: number; dx: number }, height: number) => (await rideRun({ at: t => ({ ...handAt([move], t), height }), seconds: 2.5 })).some(p => p.face);
  for (const height of [320, 480, 640, 1000]) {
    for (const [dx, over] of [[440, 0.7], [420, 0.6], [700, 1]]) assert.equal(await face({ at: 0.5, over, dx }, height), false, `${dx} px in ${over} s, a window ${height} px high`);
    assert.equal(await face(HAND.yank[0], height), true, `a yank, ${height} px high`);
  }
});

test('hurt or in tears she does not smile at a yank: closed lips and a look', async () => {
  const at = (t: number) => handAt(HAND.yank, t), most = async (ask: Partial<Parameters<typeof rideRun>[0]>) => { const run = await rideRun({ at, seconds: 3, ...ask }); return { smile: Math.max(...run.map(p => p.slots.mouthSmile ?? 0)), lips: Math.max(...run.map(p => p.slots.mouthPucker ?? 0)) }; };
  assert.ok((await most({})).smile > 0.3);
  for (const ask of [{ hurt: 'cross' }, { hurt: 'sad' }, { crying: true }] as const) { const m = await most(ask); assert.equal(m.smile, 0, JSON.stringify(ask)); assert.ok(m.lips > 0.15, JSON.stringify(ask)); }
  // The same through the app's own mood view.
  const view = hurtView({ on: true, kind: 'cross' }), on = await inertiaRun('gene', { moves: HAND.yank, seconds: 2.4, script: { view: () => view } });
  assert.ok(Math.max(...on.frames.map(f => f.slots.mouthSmile)) < 0.05); assert.ok(Math.max(...on.frames.map(f => f.slots.surprise)) > 0.3);
});

test('a stalled frame in the middle of a swing: she swings on from where she was, not back upright at once', async () => {
  const run = await rideRun({ at: t => handAt(HAND.yank, t), seconds: 3, gaps: [[0.74, 1.05]] }), i = run.findIndex(p => p.t > 1), before = run[i - 1].head.x, after = run[i].head.x;
  assert.ok(Math.abs(before) > 0.3, `${before}`); assert.ok(Math.abs(after - before) < 0.6 * Math.abs(before), `${before} then ${after}`);
  assert.ok(far(run.slice(-10).map(p => p.head.x)) < 0.02);
});

test('the page reads this window; a place that is not a number is no place', () => {
  assert.deepEqual(windowPlace({ screenX: -300, screenY: 12 }, true), { x: -300, y: 12, held: true }); assert.equal(windowPlace({ screenX: NaN, screenY: 0 }, true), null);
});

for (const model of ['gene', 'mumi', 'one'] as const) test(`${model}: dragged on the real frame loop with her hair's physics`, async () => {
  const ask: InertiaAsk = { moves: HAND.yank, physics: true, seconds: 3.4 }, off = await inertiaRun(model, { ...ask, ride: false }), on = await inertiaRun(model, ask), slow = await inertiaRun(model, { ...ask, moves: HAND.slow });
  // A slow move: every bone and every tip of her hair exactly where they are without any of this.
  for (let i = 0; i < off.frames.length; i++) { assert.deepEqual(slow.frames[i].tips, off.frames[i].tips, `tips ${i}`); assert.ok(slow.frames[i].turns.every((q, k) => q.equals(off.frames[i].turns[k])), `turns ${i}`); }
  const crown = peaks(gap(on, off, f => f.crownX), 60), hips = peaks(gap(on, off, f => f.hipX), 60), sink = Math.min(...gap(on, off, f => f.hipY));
  assert.ok(crown.first < -50 && crown.first > -130 && crown.back > 25, `her head: ${crown.first} then ${crown.back} mm`);
  assert.ok(hips.firstAt < crown.firstAt && hips.backAt < crown.backAt, 'her hips lead');
  assert.ok(sink < -14 && sink > -32, `her knees take ${sink} mm`);
  assert.ok(slid(on) < 1.5, `her feet stay: ${slid(on)} mm`);
  const tips = Math.max(...on.frames.map((f, i) => far(f.tips.map((v, k) => v - off.frames[i].tips[k])))), rest = far(on.frames.at(-1)!.tips.map((v, k) => v - off.frames.at(-1)!.tips[k]));
  assert.ok(tips > 15 && tips < 320 && on.frames.every(f => f.tips.every(Number.isFinite)), `her hair flies ${tips} mm`); assert.ok(rest < 12, `and settles: ${rest} mm`);
  // Behind her while she is carried, not ahead of her (a yank to the right: to the left), and past her once she stops; her face shows it.
  const lag = (from: number, to: number) => { const f = on.frames.map((v, i) => [v, off.frames[i]] as const).filter(([v]) => v.t > from && v.t < to); return f.reduce((sum, [a, b]) => sum + a.tips.reduce((q, v, k) => k % 2 ? q : q + v - b.tips[k], 0) / (a.tips.length / 2), 0) / f.length; };
  assert.ok(lag(0.62, 0.8) < 0.5, `her hair is thrown back: ${lag(0.62, 0.8)} mm`);
  assert.ok(Math.max(...on.frames.map(f => f.slots.surprise)) > 0.4 && Math.max(...off.frames.map(f => f.slots.surprise)) < 0.05, 'her eyes go wide');
  const s = steps(on); assert.ok(s.step < 3.2 && s.jerk < 1.6, `degrees a frame ${s.step}, its change ${s.jerk}`);
  assert.ok(Math.abs(gap(on, off, f => f.crownX).at(-1)!) < 3);
});

test('her long coat swings past once and hangs still again; it does not flap on for seconds, and her hair is the last to settle', async () => {
  const ask: InertiaAsk = { moves: HAND.usual, physics: true, seconds: 3 }, off = await inertiaRun('one', { ...ask, ride: false }), on = await inertiaRun('one', ask);
  const low = on.frames[0].tips.flatMap((y, i) => i % 2 && y < -900 ? [i - 1] : []), high = on.frames[0].tips.flatMap((y, i) => i % 2 && y > -500 ? [i - 1] : []);
  assert.ok(low.length >= 4 && high.length >= 4);
  // Her own idle sway goes on in both runs; what is left is the drag's.
  const left = (tips: number[], from: number, to: number) => Math.max(...on.frames.flatMap((f, i) => f.t < from || f.t > to ? [] : tips.map(k => Math.abs(f.tips[k] - off.frames[i].tips[k]))));
  assert.ok(left(low, 0.5, 1.2) > 20, 'it does swing'); assert.ok(left(low, 1.95, 3) < 4, `a second after: ${left(low, 1.95, 3)} mm`);
  assert.ok(left(high, 1.6, 2) > left(low, 1.6, 2), 'her hair still moves then');
});

test('whoever holds her wins: held or patted, her body is left alone and comes back eased; asleep, neither body nor face', async () => {
  const base = { moves: HAND.yank, seconds: 2.6 } satisfies InertiaAsk, crown = (on: Awaited<ReturnType<typeof inertiaRun>>, off: typeof on) => far(gap(on, off, f => f.crownX));
  for (const script of [{ handHeld: [[-1, 9]] as const }, { extra: () => ({ pat: true }) }]) {
    const off = await inertiaRun('gene', { ...base, script, ride: false }), on = await inertiaRun('gene', { ...base, script });
    assert.ok(crown(on, off) < 0.01, `${Object.keys(script)}: ${crown(on, off)}`); assert.ok(on.frames.every(f => !f.ride!.face));
  }
  const script = { noSleepPose: true, fatigue: () => 'asleep' as const }, on = await inertiaRun('gene', { ...base, script }), off = await inertiaRun('gene', { ...base, script, ride: false });
  assert.ok(crown(on, off) < 0.01, `asleep: ${crown(on, off)}`); assert.ok(on.frames.every(f => !f.ride!.face));
  // Taken in the middle of the swing: the change is spread over frames.
  const taken = { extra: (t: number) => ({ pat: t > 2.7 }) }, mid = await inertiaRun('gene', { ...base, script: taken });
  assert.ok(steps(mid).step < 3.4, `${steps(mid).step}`);
});

test('her character shows on the real body', async () => {
  const size = async (who: typeof NEUTRAL) => { const ask = { moves: HAND.yank, seconds: 2.4, who }; return far(gap(await inertiaRun('gene', ask), await inertiaRun('gene', { ...ask, ride: false }), f => f.crownX)); };
  assert.ok(await size({ ...NEUTRAL, lively: 90, restrained: 20 }) > 1.35 * await size({ ...NEUTRAL, lively: 20, restrained: 85 }));
});

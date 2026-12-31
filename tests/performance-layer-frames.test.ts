/**
 * 表演层 step 1 (I-290, docs/claude/2026-12-14-performance-layer-step1.md) on the real Gene frame loop in the window stage's order
 * (tests/helpers/window-perf-run.ts), at 60 and 30 fps. What must hold:
 *  - switched off it is the stage from before the layer, byte for byte (every bone, her centre, every morph: the recorded golden,
 *    scripts/dev/perf-step1/write-off-golden.ts; all four scenes, here and in the script's --check, which fails on any difference);
 *  - on, no handoff is a jump: the unexpected step (R29c, surprises) stays within 1.25× of the same scene switched off (floors 0.15° at
 *    60 fps, 0.6° at 30 fps, as T-790's);
 *  - the chain exists: an expression's mouth before its eyes (a smile), her head before her chest; her weight moves between her feet;
 *  - her mouth belongs to speech: a laugh's open mouth stays until just before the sound the voice announced, then gives way;
 *  - an owner (a pull) during an expression takes its small body move away with the rest of the layer (DeepSeek C-578 item 1).
 *  - over her default stand (its head track is not a pick) the layer works; a picked stand and a pull still take it (Codex X-1132).
 * PERF_REPORT=1 prints the numbers in the record.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PERF_SCENES, frameHash, perfRun, type PerfFrame, type PerfScript } from './helpers/window-perf-run';
import { PERF_EXTRA_SCENES } from './helpers/perf-scenes';
import { surprises, type ShownFrame } from './helpers/frame-stats';
import { setPerformanceOn } from '../shared/behaviors/performance';

const REPORT = process.env.PERF_REPORT === '1';
const DEG = 180 / Math.PI;
const FLOOR: Record<number, number> = { 60: 0.15, 30: 0.6 };
const GOLDEN = JSON.parse(readFileSync(new URL('./fixtures/performance-off-golden.json', import.meta.url), 'utf8')).frames as Record<string, string[]>;
const report = (line: string) => { if (REPORT) console.log(line); };
const runs = new Map<string, Promise<PerfFrame[]>>();
type Scene = keyof typeof PERF_SCENES;
function run(scene: Scene, fps: number, on: boolean, script: PerfScript = PERF_SCENES[scene].script, seconds = PERF_SCENES[scene].seconds): Promise<PerfFrame[]> {
  const key = `${scene}@${fps}:${on}`;
  if (script === PERF_SCENES[scene].script && runs.has(key)) return runs.get(key)!;
  // The switch is read every frame: hold it for the whole run (runs here go one after another).
  const made = (async () => { setPerformanceOn(on); try { return await perfRun(fps, seconds, script); } finally { setPerformanceOn(null); } })();
  if (script === PERF_SCENES[scene].script) runs.set(key, made);
  return made;
}
const shown = (frames: readonly PerfFrame[]) => frames.map(f => ({ t: f.t, world: f.turns }) as unknown as ShownFrame);
function surprise(frames: readonly PerfFrame[]): number { let top = 0; surprises(shown(frames)).forEach(bone => bone.forEach(v => { top = Math.max(top, v); })); return top; }
function largestStep(frames: readonly PerfFrame[]): number {
  let top = 0;
  for (let i = 1; i < frames.length; i++) frames[i].turns.forEach((q, b) => { top = Math.max(top, q.angleTo(frames[i - 1].turns[b]) * DEG); });
  return top;
}
/** The first frame time at or after `from` where `value` departs from its value at `from` by more than `share` of its largest departure. */
function onset(frames: readonly PerfFrame[], value: (f: PerfFrame) => number, from: number, to: number, share = 0.1): { onset: number; peak: number } {
  const span = frames.filter(f => f.t >= from - 1e-9 && f.t <= to + 1e-9), base = value(span[0]);
  const away = span.map(f => Math.abs(value(f) - base)), top = Math.max(...away);
  return { onset: span[away.findIndex(v => v > share * top)]?.t ?? NaN, peak: span[away.indexOf(top)].t };
}

for (const fps of [60, 30]) {
  test(`${fps} fps: switched off it is the stage from before the layer, byte for byte`, { timeout: 600_000 }, async () => {
    for (const scene of Object.keys(PERF_SCENES) as Scene[]) { // all four (DeepSeek C-578 item 9: this checked two)
      const off = await run(scene, fps, false), golden = GOLDEN[`${scene}@${fps}`];
      assert.equal(off.length, golden.length);
      off.forEach((f, i) => assert.equal(frameHash(f), golden[i], `${scene} frame ${i}`));
    }
  });

  test(`${fps} fps: on, no handoff is a jump (R29 unexpected step within 1.25× of off)`, { timeout: 900_000 }, async () => {
    for (const scene of Object.keys(PERF_SCENES) as Scene[]) {
      const off = await run(scene, fps, false), on = await run(scene, fps, true);
      const s = surprise(on), base = surprise(off), step = largestStep(on), stepOff = largestStep(off);
      report(`${fps} fps ${scene}: unexpected step ${s.toFixed(3)}° (off ${base.toFixed(3)}°); largest frame step ${step.toFixed(3)}° (off ${stepOff.toFixed(3)}°)`);
      assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `${scene}: ${s} vs ${base}`);
    }
  });
}

test('60 fps: the chain: a smile\'s mouth before its eyes, the head before the chest; a laugh moves her head and chest', { timeout: 600_000 }, async () => {
  const on = await run('smile-laugh', 60, true), off = await run('smile-laugh', 60, false);
  const mouth = onset(on, f => f.expr.mouthSmile ?? 0, 0.5, 2), eyes = onset(on, f => f.expr.smileEyes ?? 0, 0.5, 2);
  const head = onset(on, f => f.head.pitch, 3, 4.5), chest = onset(on, f => f.torso.pitch, 3, 4.5);
  const headOff = onset(off, f => f.head.pitch, 3, 4.5);
  report(`smile: mouth goal onset ${mouth.onset.toFixed(3)} s peak ${mouth.peak.toFixed(3)}; eyes onset ${eyes.onset.toFixed(3)} peak ${eyes.peak.toFixed(3)}`);
  report(`laugh: head goal onset ${head.onset.toFixed(3)} peak ${head.peak.toFixed(3)}; chest onset ${chest.onset.toFixed(3)} peak ${chest.peak.toFixed(3)} (off: head ${headOff.onset}, ${headOff.peak})`);
  assert.ok(mouth.onset < eyes.onset, 'mouth first');
  // A performed laugh: her head moves first, her eyes start closing about 0.45 s later (Codex T-919: 400–567 ms on real clips).
  const laughEyes = onset(on, f => f.expr.smileEyes ?? 0, 3, 4.5), laughEyesOff = onset(off, f => f.expr.smileEyes ?? 0, 3, 4.5);
  report(`laugh: eyes closing onset ${laughEyes.onset.toFixed(3)} s (off ${laughEyesOff.onset.toFixed(3)}); head goal onset ${head.onset.toFixed(3)} s`);
  assert.ok(laughEyes.onset > head.onset + 0.25, 'a laugh: head first, eyes later');
  assert.ok(head.onset <= chest.onset && head.peak < chest.peak + 0.2, 'head then chest');
  const pitchOn = Math.max(...on.filter(f => f.t > 3 && f.t < 5).map(f => Math.abs(f.torso.pitch))), pitchOff = Math.max(...off.filter(f => f.t > 3 && f.t < 5).map(f => Math.abs(f.torso.pitch)));
  report(`laugh: chest goal up to ${(pitchOn * DEG).toFixed(2)}° (off ${(pitchOff * DEG).toFixed(2)}°)`);
  assert.ok(pitchOn > pitchOff + 0.01);
});

test('60 fps: a smile alone: its mouth first, its eyes after; it falls slower and keeps a tail', { timeout: 600_000 }, async () => {
  const script = { shows: [{ at: 0.5, name: 'warm-smile' }] };
  const fall = (frames: PerfFrame[], key: string) => {
    const v = frames.map(f => f.expr[key] ?? 0), peak = v.indexOf(Math.max(...v)), floor = v[v.length - 1];
    const gone = v.findIndex((x, i) => i > peak && x - floor < 0.02 * (v[peak] - floor));
    return { rise: frames[v.findIndex(x => x >= 0.5 * v[peak])].t, peak: frames[peak].t, fall: frames[gone].t - frames[peak].t, floor };
  };
  const on = await run('smile-laugh', 60, true, script, 7), off = await run('smile-laugh', 60, false, script, 7);
  for (const key of ['mouthSmile', 'smileEyes']) {
    const a = fall(on, key), b = fall(off, key);
    report(`smile alone ${key}: half-way up ${a.rise.toFixed(3)} s (off ${b.rise.toFixed(3)}), peak ${a.peak.toFixed(3)} (off ${b.peak.toFixed(3)}), from the peak to its rest ${a.fall.toFixed(2)} s (off ${b.fall.toFixed(2)})`);
    assert.ok(a.fall > b.fall + 0.2, `${key} falls slower`);
  }
  assert.ok(fall(on, 'mouthSmile').rise < fall(on, 'smileEyes').rise, 'mouth first');
});

test('60 fps: a head turn to you: eyes, then head, then chest; where she looks does not move', { timeout: 600_000 }, async () => {
  const seen: Record<string, { eyes: number; head: number; chest: number; chestEnd: number; eyesEnd: number; headEnd: number; side: number; you: number }> = {};
  for (const on of [false, true]) {
    const { script, seconds } = PERF_EXTRA_SCENES.look;
    const frames = await run('turn', 60, on, script, seconds), ref = frames.find(g => g.t >= 2.5)!;
    // The world yaw turned since the pointer moved (deg), and when half of its final turn was reached.
    const yaw = (i: number) => (g: PerfFrame) => { const q = g.turns[i].clone().multiply(ref.turns[i].clone().invert()); return 2 * Math.asin(q.y) * DEG; };
    const half = (i: number) => { const v = frames.map(yaw(i)), end = v[v.length - 1]; return { t: frames[v.findIndex((x, k) => frames[k].t >= 2.5 && Math.abs(x) >= 0.5 * Math.abs(end))].t, end }; };
    const e = half(11), h = half(4), c = half(2);
    // Where her eyes point in the world (yaw from the first frame, when on and off are the same): while she looks to the side, and at you.
    const first = frames[0], eyesYaw = (g: PerfFrame) => { const q = g.turns[11].clone().multiply(first.turns[11].clone().invert()); return 2 * Math.asin(q.y) * DEG; };
    const side = eyesYaw(frames.find(g => g.t >= 2.45)!), you = eyesYaw(frames[frames.length - 1]);
    seen[on ? 'on' : 'off'] = { eyes: e.t, head: h.t, chest: c.t, chestEnd: c.end, eyesEnd: e.end, headEnd: h.end, side, you };
    report(`  her eyes in the world: to the side ${side.toFixed(2)}°, at you ${you.toFixed(2)}°`);
    report(`look at you after 2.5 s to the side (${on ? 'on' : 'off'}): half-way eyes ${e.t.toFixed(3)} s, head ${h.t.toFixed(3)} s, chest ${c.t.toFixed(3)} s; at 6 s eyes ${e.end.toFixed(2)}°, head ${h.end.toFixed(2)}°, chest ${c.end.toFixed(2)}°`);
  }
  const { on, off } = seen;
  assert.ok(on.eyes < on.head && on.head < on.chest, 'eyes, head, chest');
  assert.ok(Math.abs(on.chestEnd) > Math.abs(off.chestEnd) + 2, 'her chest follows the look');
  // Within 2°: the chest turns about its own up and the head gives back about the head's, which lean differently (measured 12-14: 1.65° short
  // of a 30° look to the side, 0.4° at you).
  assert.ok(Math.abs(on.side - off.side) < 2 && Math.abs(on.you - off.you) < 1, 'and where she looks stays');
});

test('60 fps: idle: her weight moves between her feet; two laughs are not the same twice', { timeout: 600_000 }, async () => {
  const on = await run('idle', 60, true), off = await run('idle', 60, false);
  const range = (frames: PerfFrame[]) => Math.max(...frames.map(f => f.centre.x)) - Math.min(...frames.map(f => f.centre.x));
  const lateral = Math.max(...on.map(f => Math.abs(f.lateral)));
  report(`idle: centre side to side ${range(on).toFixed(1)} mm (off ${range(off).toFixed(1)} mm); hips goal up to ${(lateral * 1000).toFixed(1)} mm`);
  assert.ok(lateral > 0.005, 'a weight shift within 6 s');
  const twice = await run('smile-laugh', 60, true, { shows: [{ at: 0.5, name: 'laugh' }, { at: 3.5, name: 'laugh' }] }, 6.5);
  const curve = (from: number) => twice.filter(f => f.t >= from && f.t < from + 2).map(f => f.torso.pitch);
  const a = curve(0.5), b = curve(3.5), differ = Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? v))));
  report(`two laughs: the chest goal curves differ by up to ${(differ * DEG).toFixed(2)}°`);
  assert.ok(differ > 0.02 / DEG, 'not the same twice');
});

test('60 fps: her mouth belongs to speech: the laugh\'s open mouth stays until just before the announced sound, then gives way', { timeout: 600_000 }, async () => {
  const on = await run('speech', 60, true), off = await run('speech', 60, false);
  const at = (frames: PerfFrame[], t: number) => frames.find(f => f.t >= t - 1e-9)!.expr.a ?? 0;
  report(`speech: laugh open mouth goal at 0.85 s ${at(on, 0.85).toFixed(3)} (off ${at(off, 0.85).toFixed(3)}); at 1.2 s (sound) ${at(on, 1.2).toFixed(3)} (off ${at(off, 1.2).toFixed(3)})`);
  assert.ok(at(on, 0.85) > at(off, 0.85) + 0.1, 'kept while she is only about to speak');
  assert.ok(at(on, 1.25) < 0.25 * at(on, 0.85), 'given way by the time she speaks');
});

// DeepSeek C-578 item 1: the expression's small move of her head and chest is the layer's too: a pull during a laugh takes it away over
// yieldS with the follow chain and her weight, and it comes back (eased) if the laugh still holds when the pull ends.
for (const fps of [60, 30]) {
  test(`${fps} fps: a pull during a laugh takes the laugh's head and chest move away with the layer; no jump either way`, { timeout: 600_000 }, async () => {
    const pulled: [number, number][] = [[0.9, 2.2]], yieldS = 0.45;
    const script: PerfScript = { shows: [{ at: 0.5, name: 'laugh' }], pulled }, plain: PerfScript = { pulled };
    const laugh = await run('smile-laugh', fps, true, script, 4), none = await run('smile-laugh', fps, true, plain, 4), off = await run('smile-laugh', fps, false, script, 4);
    const at = (frames: PerfFrame[], from: number, to: number) => frames.filter(f => f.t >= from && f.t <= to);
    const extra = (from: number, to: number) => Math.max(...at(laugh, from, to).map((f, i) => {
      const g = at(none, from, to)[i];
      return Math.max(Math.abs(f.torso.pitch - g.torso.pitch), Math.abs(f.head.pitch - g.head.pitch), Math.abs(f.head.roll - g.head.roll));
    }));
    const before = extra(0.75, 0.9), held = extra(0.9 + yieldS + 2 / fps, 2.2);
    report(`${fps} fps laugh under a pull: the laugh's own head/chest goal ${(before * DEG).toFixed(2)}° before the pull, ${(held * DEG).toFixed(4)}° while pulled`);
    assert.ok(before > 0.01, `the laugh moves her before the pull (${before})`);
    // The body move itself is exactly 0 once the layer has yielded; what is left (0.01° measured, 12-14) is the follow chain's head give-back
    // still easing home on the chest's spring (window-performance.ts giveBack), which the laugh's head tilt had fed before the pull.
    assert.ok(held < 0.01 * before, `while pulled the laugh's body move is gone (${held} rad of ${before})`);
    const s = surprise(laugh), base = surprise(off);
    report(`${fps} fps laugh under a pull: unexpected step ${s.toFixed(3)}° (off ${base.toFixed(3)}°)`);
    assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `${s} vs ${base}`);
  });
}

// C-578 follow-up (Codex X-1132): the real window plays her default stand, and the bundled stand moves her head a hair, so the face's raw
// head block is on all the time. The layer must take the same rule as the head rhythm (window-face-rig.ts headHeld: a picked motion
// holds her head, her default stand does not): over the default stand it works as in the step-1 numbers; a picked stand and a pull still
// take it. (The step-1 numbers had no stand blocks at all; before this fix the layer gave way from the first 0.45 s on.)
for (const fps of [60, 30]) {
  test(`${fps} fps: over her default stand the layer works; a picked stand or a pull still takes it`, { timeout: 900_000 }, async () => {
    const look = PERF_EXTRA_SCENES.look;
    const chest = (frames: PerfFrame[]) => { const ref = frames.find(g => g.t >= 2.5)!, q = frames[frames.length - 1].turns[2].clone().multiply(ref.turns[2].clone().invert()); return 2 * Math.asin(q.y) * DEG; };
    const hips = (frames: PerfFrame[]) => Math.max(...frames.map(f => Math.abs(f.lateral)));
    const lookOff = chest(await run('turn', fps, false, { ...look.script, stand: 'default' }, look.seconds));
    const results: Record<string, { hips: number; chest: number }> = {};
    for (const stand of ['default', 'picked'] as const) {
      const idle = await run('idle', fps, true, { ...PERF_SCENES.idle.script, stand }, PERF_SCENES.idle.seconds);
      const turned = await run('turn', fps, true, { ...look.script, stand }, look.seconds);
      results[stand] = { hips: hips(idle), chest: chest(turned) };
      report(`${fps} fps ${stand} stand: hips goal up to ${(results[stand].hips * 1000).toFixed(1)} mm; chest follows the look ${results[stand].chest.toFixed(2)}° (off ${lookOff.toFixed(2)}°)`);
    }
    assert.ok(results.default.hips > 0.005, `over the default stand her weight shifts (${results.default.hips})`);
    assert.ok(Math.abs(results.default.chest) > Math.abs(lookOff) + 2, `over the default stand her chest follows the look (${results.default.chest}° vs ${lookOff}°)`);
    assert.ok(results.picked.hips < 0.0005, `a picked stand holds her head: no weight shift (${results.picked.hips})`);
    assert.ok(Math.abs(results.picked.chest - lookOff) < 0.5, `a picked stand holds her head: no chest follow (${results.picked.chest}° vs ${lookOff}°)`);
    // A pull over the default stand still takes the layer (and the laugh's body move with it).
    const pulled: [number, number][] = [[0.9, 2.2]], yieldS = 0.45;
    const laugh = await run('smile-laugh', fps, true, { shows: [{ at: 0.5, name: 'laugh' }], pulled, stand: 'default' }, 4);
    const none = await run('smile-laugh', fps, true, { pulled, stand: 'default' }, 4);
    const at = (frames: PerfFrame[], from: number, to: number) => frames.filter(f => f.t >= from && f.t <= to);
    const extra = (from: number, to: number) => Math.max(...at(laugh, from, to).map((f, i) => {
      const g = at(none, from, to)[i];
      return Math.max(Math.abs(f.torso.pitch - g.torso.pitch), Math.abs(f.head.pitch - g.head.pitch), Math.abs(f.head.roll - g.head.roll));
    }));
    const before = extra(0.75, 0.9), held = extra(0.9 + yieldS + 2 / fps, 2.2);
    report(`${fps} fps default stand, laugh under a pull: ${(before * DEG).toFixed(2)}° before, ${(held * DEG).toFixed(4)}° while pulled`);
    assert.ok(before > 0.01 && held < 0.01 * before, `a pull takes the layer over the default stand (${held} of ${before})`);
  });
}

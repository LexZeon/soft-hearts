/**
 * I-292: her stance while something is still going on: the switch turned, somebody taking her, her weight turning back or the talk moving on while a foot
 * is in the air or about to leave. Rules: a foot is never put somewhere else in one frame, a foot that carries her does not step, a foot does not leave
 * while somebody has her, and after her answer she lets go instead of listening to nobody.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { PLAIN_CHARACTER, STANCE_KNOBS, Stance, setStanceOn, type StanceInput, type StancePhase } from '../shared/behaviors/stance';
import { CHARACTERS, CHAT, STAND_SCENES } from '../scripts/dev/i292-standing/cases';
import type { Span, StandScript } from '../scripts/dev/i292-standing/loop';
import { Gait } from '../src/unbound/gait';
import { FOOTHOLD_STEP_S } from '../src/unbound/gait-tuning';
import type { Foothold } from '../src/unbound/gait-types';
import { listenOver } from '../src/unbound/window-mode/window-listening';
import { talkedTo } from '../src/unbound/window-mode/window-stance';
import { ankleKick, ankles, at, loadedStep, noJump, run } from './helpers/stance-run';
import type { ListenModel } from './helpers/window-listen-run';

afterEach(() => setStanceOn(null));
const quiet: StandScript = { ...STAND_SCENES.quiet, seconds: 14 };
const kick = (fps: number) => fps === 60 ? 0.6 : 2.4;
const MODELS = [['gene', 60], ['gene', 30], ['mumi', 30], ['one', 30]] as const;
/** A character who is tired of her first leg early (8 s): when that is on each body, and when her free foot leaves for it. */
const EARLY = { characterId: 's3' }, changes = new Map<string, { change: number; leaves: number }>();
async function changeAt(model: ListenModel, fps: number): Promise<{ change: number; leaves: number }> {
  const key = `${model}${fps}`, known = changes.get(key); if (known) return known;
  const f = await run(model, fps, { ...quiet, seconds: 13 }, true, EARLY), change = f.find(x => x.why?.why === 'tired')!.t, still = at(f, change).feet;
  const found = { change, leaves: f.find(x => x.t > change && Math.max(x.feet[1] - still[1], x.feet[4] - still[4]) > 0.05)!.t }; changes.set(key, found); return found;
}

test('another spot for a foot that is in the air: at any moment of the step it goes on without a jump, and gets there', () => {
  const BODY = { hipHeight: 0.85, ankleHeight: 0.08, legLength: 0.79, home: [{ x: 0.05, z: 0 }, { x: -0.05, z: 0 }], foot: { length: 0.22, width: 0.08, heel: 0.05 }, toe: { forward: 0.12, drop: 0.06 } };
  const open: [Foothold, Foothold] = [{ x: 0.03, z: 0.036, yaw: 0.2 }, { x: 0, z: 0, yaw: 0 }], back: [Foothold, Foothold] = [{ x: 0.02, z: -0.036, yaw: 0.05 }, { x: 0, z: 0, yaw: 0 }];
  for (const fps of [60, 30]) for (const to of [back, [{ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, yaw: 0 }] as [Foothold, Foothold]]) {
    const path = (after: number) => {
      const g = new Gait(BODY as never, { x: 0, z: 0, heading: 0 }), out: { x: number; z: number; lift: number; yaw: number }[] = []; let since = -1;
      for (let i = 0; i < fps * 5; i++) {
        if (i === fps) g.setKnobs({ footholds: open });
        g.step(1 / fps); const f = g.footStates[0]; out.push({ x: f.x, z: f.z, lift: f.lift, yaw: f.yaw });
        if (since < 0 && f.phase === 'swing') since = i;
        if (since >= 0 && i - since === Math.round(after * fps)) g.setKnobs({ footholds: to });
      }
      return out;
    };
    const jump = (p: ReturnType<typeof path>) => { let mm = 0, deg = 0; for (let i = 2; i < p.length; i++) { const d = (k: 'x' | 'z' | 'lift' | 'yaw') => p[i][k] - 2 * p[i - 1][k] + p[i - 2][k]; mm = Math.max(mm, Math.hypot(d('x'), d('z'), d('lift')) * 1000); deg = Math.max(deg, Math.abs(d('yaw')) * 180 / Math.PI); } return { mm, deg }; };
    const whole = jump(path(4));
    for (let after = 0; after < FOOTHOLD_STEP_S; after += 1 / 30) {
      const p = path(after), j = jump(p), end = p.at(-1)!, want = to[0];
      // In mm, not as a share of a whole step: that one got smoother (its lift goes by its length), and the same going on then failed (0.92 before, 0.89 now).
      assert.ok(j.mm < (fps === 60 ? 0.95 : 3.5) && j.deg < (fps === 60 ? 0.15 : 0.6), `${fps} fps, ${after.toFixed(2)} s into the step: ${j.mm.toFixed(2)} mm ${j.deg.toFixed(2)}° (a whole step ${whole.mm.toFixed(2)} mm ${whole.deg.toFixed(2)}°)`);
      assert.ok(Math.hypot(end.x - 0.05 - want.x, end.z - want.z) < 0.004, `it stands at ${end.x} ${end.z}`);
    }
  }
});

test('the switch turned while one of her feet is in the air, or on and off again at once: nothing jumps', async () => {
  for (const [model, fps] of MODELS) {
    const off = await run(model, fps, quiet, false), { leaves } = await changeAt(model, fps);
    const check = async (what: string, seconds: number, on: (t: number) => boolean) => {
      const f = await run(model, fps, { ...quiet, seconds, before: t => setStanceOn(on(t)) }, on(0), EARLY);
      noJump(f, off, fps, `${what}, ${model}`);
      assert.ok(ankleKick(f) < kick(fps), `${what}, ${model}, ${fps} fps: an ankle changed its way by ${ankleKick(f).toFixed(1)} mm in a frame`);
      assert.ok(loadedStep(f) < 0.45, `${what}, ${model}, ${fps} fps: a foot stepped with her hips ${loadedStep(f).toFixed(2)} of the way over it`);
      return f;
    };
    for (const s of [1.3, 1.5, 1.6]) { // on for a moment: then she stands as she did
      const f = await check(`on for ${s} s`, 14, t => t >= 6 && t < 6 + s);
      ankles(f.at(-1)!).forEach((v, k) => assert.ok(Math.abs(v - ankles(off.at(-1)!)[k]) < 20, 'her feet are under her again'));
      assert.ok(Math.abs(f.at(-1)!.pelvisTilt - at(off, 14).pelvisTilt) < 0.7 && Math.abs(f.at(-1)!.hipY - at(off, 14).hipY) < 1.5, 'and all of it is gone');
    }
    for (const s of [0.3, 0.7, 1.5]) { const f = await check(`off for ${s} s`, 12, t => t < 5 || t >= 5 + s); assert.ok(Math.abs(f.at(-1)!.pelvisTilt) > 3, 'she stands her way again'); }
    for (const s of [0.1, 0.3, 0.45]) await check(`off ${s} s after a foot left`, leaves + 5, t => t < leaves + s);
  }
});

test('on again while both her feet are stepping home: her weight waits for them, it never comes onto a foot in the air', async () => {
  for (const [model, characterId] of [['gene', 's208'], ['gene', 's386'], ['mumi', 's208']] as const) { // both stand on the leg whose foot is the last to be home
    const change = (await run(model, 30, { ...quiet, seconds: 13 }, true, { characterId })).find(f => f.why?.why === 'tired')!.t, off = change + 3.5;
    const f = await run(model, 30, { ...quiet, seconds: change + 9, before: t => setStanceOn(t < off || t >= off + 0.8) }, true, { characterId });
    assert.ok(loadedStep(f) < 0.45, `${model}, ${characterId}: ${loadedStep(f).toFixed(2)}`);
    noJump(f, await run(model, 30, { ...quiet, seconds: change + 9 }, false, { characterId }), 30, `on again, ${model}, ${characterId}`);
    assert.ok(Math.abs(f.at(-1)!.pelvisTilt) > 3, 'and then she stands her way');
  }
});

/** A pull, a held hand, a dance beginning at `from` (a pat takes nothing: tests/stance-hand.test.ts). */
const TAKES: Record<string, (from: number) => Partial<StandScript>> = {
  'a pull': a => ({ pulled: [[a, a + 4]] }), 'a held hand': a => ({ handHeld: [[a, a + 4]] }), 'a dance': a => ({ extra: t => ({ music: { beat: null, dancing: t >= a && t < a + 4 } }) }),
};
for (const [who, take] of Object.entries(TAKES)) test(`${who} just after she changed legs: her free foot stays while it lasts, and goes when she stands by herself again`, async () => {
  for (const [model, fps] of who === 'a pull' ? MODELS : MODELS.slice(1, 3)) {
    const { change, leaves } = await changeAt(model, fps);
    for (const [s, gone] of [[0.3, false], [leaves - change + 0.05, false], [leaves - change + 0.3, true]] as const) { // before it leaves, just lifted, half way
      const a = change + s, script = { ...quiet, seconds: a + 7, ...take(a) }, on = await run(model, fps, script, true, EARLY), off = await run(model, fps, script, false, EARLY);
      noJump(on, off, fps, `${who} ${s} s after a change of legs, ${model}`);
      assert.ok(ankleKick(on) < kick(fps));
      const had = [at(on, a), at(on, a + 3.9)].map(ankles), moved = Math.max(...had[0].map((v, k) => Math.abs(v - had[1][k])));
      if (!gone) { assert.ok(moved < 5, `${model}, ${fps} fps, ${s} s: her foot went ${moved.toFixed(0)} mm while she was held`); const end = ankles(on.at(-1)!); assert.ok(Math.max(...end.map((v, k) => Math.abs(v - had[1][k]))) > 15, 'the step is taken after it'); }
      else { const down = ankles(at(on, a + 0.6)); assert.ok(Math.max(...down.map((v, k) => Math.abs(v - had[1][k]))) < 1, 'a foot on its way lands, and then stays'); }
    }
  }
});

/** A quick talk: turns of `turn()` seconds that begin before the last move is over. */
function quickTalk(seed: number): (t: number) => Partial<StanceInput> {
  let r = seed * 7919 + 13; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647, spans: [number, StancePhase][] = []; let t = 1.5;
  while (t < 60) for (const phase of ['listening', 'thinking', 'speaking', 'quiet'] as const) { spans.push([t, phase]); t += (phase === 'quiet' ? 1.4 : 0.3) + 2.4 * rnd(); }
  return now => { const phase = spans.filter(s => now >= s[0]).at(-1)?.[1] ?? 'quiet'; return { phase, voiced: phase === 'speaking' }; };
}
test('a quick talk turns her weight back before her foot has left: the foot that carries her stays, whatever was planned', () => {
  let moves = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const stance = new Stance(seed / 61), talk = quickTalk(seed), character = { ...PLAIN_CHARACTER, ...[{}, { lively: 90, size: 1.2, speed: 1.2 }, { restrained: 90, shy: 80, size: 0.8 }][seed % 3] }; let was: readonly Foothold[] | null = null, air = { foot: -1, until: 0 };
    for (let i = 0; i < 60 * 30; i++) {
      const t = i / 30, f = stance.frame(i ? 1 / 30 : 0, { phase: 'quiet', mood: null, character, body: { legM: 0.75, ankleHalfM: 0.05, hipHalfM: 0.07, dropM: 0.06, standM: 0.74, forwardM: 0.03 }, owned: false, ...talk(t) });
      if (was && f.feet !== was) for (const foot of [0, 1]) if (f.feet![foot].x !== was[foot].x || f.feet![foot].z !== was[foot].z) {
        if (air.foot === foot && t - (air.until - FOOTHOLD_STEP_S) <= STANCE_KNOBS.feet.turnBackS + 1e-6) { air = { foot: -1, until: 0 }; continue; } // lifted a moment ago, put back down
        moves++; air = { foot, until: t + FOOTHOLD_STEP_S };
        assert.ok(stance.weight * (foot ? 1 : -1) > 0.29, `seed ${seed}: foot ${foot} left at ${t.toFixed(2)} s with her weight at ${stance.weight.toFixed(2)}`);
      }
      if (t < air.until) assert.ok(stance.weight * (air.foot ? -1 : 1) < -0.2, `seed ${seed}: her weight came toward foot ${air.foot} in the air at ${t.toFixed(2)} s (${stance.weight.toFixed(2)})`);
      was = f.feet;
    }
  }
  assert.ok(moves > 60, `she does move her feet (${moves})`);
});

/** Four quick turns by the clock: you type and send, she thinks, says one to three sentences, and so on (24 of these were measured; these are the ones that went wrong). */
function chat(n: number): StandScript {
  let r = 7919 * (n + 3), t = 3; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647, typing: Span[] = [], sent: number[] = [], waiting: Span[] = [], preparing: Span[] = [], speaking: Span[] = [];
  for (let k = 0; k < 4; k++) {
    const typed = 0.5 + 3 * rnd(); typing.push([t, t + typed]); t += typed; sent.push(t);
    const wait = 0.4 + 2 * rnd(); waiting.push([t + 0.1, t + 0.1 + wait]); t += 0.1 + wait; preparing.push([t - 0.1, t + 0.2]); t += 0.2;
    const count = 1 + Math.floor(3 * rnd()); for (let q = 0; q < count; q++) { const long = 0.5 + 2 * rnd(); speaking.push([t, t + long]); t += long + 0.3 + 0.8 * rnd(); }
    t += 0.3 + 3 * rnd();
  }
  return { ...CHAT, beats: [], typing, sent, waiting, preparing, speaking, seconds: t + 4 };
}
test('quick chats on her body: no foot steps under her weight, and no leg snaps straight as she passes the middle with a foot behind her', async () => {
  for (const [n, fps, who] of [[3, 60, 'neutral'], [7, 60, 'lively'], [19, 30, 'lively'], [22, 30, 'lively']] as const) {
    const options = { dispositions: CHARACTERS[who].dispositions, characterId: `c${n}` }, on = await run('gene', fps, chat(n), true, options);
    noJump(on, await run('gene', fps, chat(n), false, options), fps, `chat ${n}`);
    assert.ok(loadedStep(on) < 0.2, `chat ${n}: ${loadedStep(on).toFixed(2)}`);
  }
});

test('her answer is over: she lets go and sinks a little, she does not listen to nobody; a pause in it is not its end', async () => {
  for (const [model, id] of [['gene', 'a'], ['gene', 'b'], ['mumi', 'c'], ['one', 'd']] as const) {
    const whys = async (script: StandScript) => { const out: string[] = []; let was: unknown = null; for (const f of await run(model, 30, script, true, { characterId: id })) if (f.why !== was) { was = f.why; if (f.why!.why !== 'sentence' && f.why!.why !== 'tired') out.push(f.why!.why); } return out; };
    assert.deepEqual(await whys(CHAT), ['start', 'listening', 'thinking', 'speaking', 'settle']);
    // Her words are all there before her voice ends: the answer is over for the listening in the first gap already.
    assert.deepEqual(await whys({ ...CHAT, speaking: [[14.8, 17.3], [18.6, 21.2]] }), ['start', 'listening', 'thinking', 'speaking', 'settle']);
  }
  assert.deepEqual([talkedTo({ lean: 0.05 }), talkedTo({ lean: 0.05, answering: true }), talkedTo({ lean: 0.05, lettingGo: true }), talkedTo({ lean: 0 }), talkedTo(null)], [true, false, false, false, false]);
  // The listening says so itself: only while it attends is somebody talking.
  const life = { lateral: 0, torsoRoll: 0, neckRoll: 0, headRoll: 0, smile: 0, look: 0, rate: 1 };
  assert.deepEqual((['attend', 'answering', 'after', 'resume'] as const).map(phase => talkedTo(listenOver(life, { level: 2, phase, eyes: 1, body: 0.6, rate: 0.5 }, 0.05))), [true, false, false, false]);
  // The breath let go: lower than before and after it, by what the knob says.
  const stance = new Stance(0.37), body = { legM: 0.75, ankleHalfM: 0.05, hipHalfM: 0.07, dropM: 0.06, standM: 0.74, forwardM: 0.03 }, low: number[] = [];
  for (let i = 0; i <= 30 * 16; i++) { const t = i / 30; low.push(stance.frame(i ? 1 / 30 : 0, { phase: t < 8 ? 'speaking' : t < 9 ? 'listening' : 'quiet', voiced: t < 8, mood: null, body, owned: false }).pelvis.vertical); }
  const settle = stance.reasons.find(r => r.why === 'settle')!; assert.ok(settle && !stance.reasons.some(r => r.why === 'listening'));
  const span = (a: number, b: number) => low.slice(Math.round((settle.t + a) * 30), Math.round((settle.t + b) * 30));
  assert.ok(Math.min(...span(0.8, 2.2)) < Math.min(low[Math.round(settle.t * 30)], ...span(5.5, 6.2)) - 0.6 * STANCE_KNOBS.phases.settle.drop * body.legM, `${Math.min(...span(0.8, 2.2))}`);
});

test('one length of a step for her stance and her gait', () => assert.equal(STANCE_KNOBS.feet.stepS, FOOTHOLD_STEP_S));

/**
 * I-292 (docs/claude/2026-12-22-touch-stance-smile.md): her character changes while she stands (another character on the same body, a tendency moved):
 * how far her toes turn out and how wide she stands are another person's from then on. A foot takes that up when it steps; the one that carries her
 * keeps its place until her weight has left it. Before, both feet were put anew at the free one's next step, and she lifted the foot she stood on.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { Stance, setStanceOn, type StanceBody, type StanceCharacter } from '../shared/behaviors/stance';
import { CHARACTERS, STAND_SCENES } from '../scripts/dev/i292-standing/cases';
import type { StandFrame } from '../scripts/dev/i292-standing/loop';
import { Gait } from '../src/unbound/gait';
import { run } from './helpers/stance-run';

afterEach(() => setStanceOn(null));
const DEG = 180 / Math.PI, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const MOOD = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 0, M: 0 };
const PLAIN: StanceCharacter = { shy: 50, clingy: 50, lively: 50, restrained: 50, size: 1, speed: 1, often: 1 };
const SHY = { ...PLAIN, shy: 100 }, LIVELY = { ...PLAIN, lively: 100, size: 1.3, speed: 1.2 }, RESERVED = { ...PLAIN, restrained: 100, shy: 80, size: 0.7 };
const body = (leg: number, half: number, foot: number): [StanceBody, object] => [{ legM: leg, ankleHalfM: half, hipHalfM: half + 0.02, dropM: 0.08 * leg, standM: 0.985 * leg, forwardM: 0.03 },
  { hipHeight: 1.13 * leg, ankleHeight: 0.1 * leg, legLength: 1.05 * leg, home: [{ x: half, z: 0 }, { x: -half, z: 0 }], foot: { length: foot, width: 0.4 * foot, heel: 0.23 * foot }, toe: { forward: 0.55 * foot, drop: 0.08 * leg } }];
const BODIES = { small: body(0.45, 0.035, 0.14), usual: body(0.75, 0.05, 0.22), tall: body(1, 0.09, 0.27) };

for (const fps of [60, 30]) test(`${fps} fps: whoever she becomes, the foot that carries her stays where it stands; each foot stands the new way once it has stepped`, () => {
  for (const [name, [stanceBody, gaitBody]] of Object.entries(BODIES)) for (const [from, to] of [[SHY, PLAIN], [LIVELY, RESERVED], [RESERVED, LIVELY]]) for (const seed of [0.2, 0.61]) {
    const stance = new Stance(seed), gait = new Gait(gaitBody as never, { x: 0, z: 0, heading: 0 }), steps = [0, 0];
    let was: { x: number; z: number; yaw: number; swing: boolean }[] | null = null, feet = stance.frame(0, { phase: 'quiet', mood: MOOD, character: from, body: stanceBody, owned: false }).feet!;
    for (let i = 0; i < 90 * fps; i++) {
      const t = i / fps, changed = t >= 14;
      feet = stance.frame(1 / fps, { phase: 'quiet', mood: MOOD, character: changed ? to : from, body: stanceBody, owned: false }).feet!;
      gait.setKnobs({ footholds: feet }); gait.step(1 / fps);
      const now = gait.footStates.map(f => ({ x: f.x, z: f.z, yaw: f.yaw, swing: f.phase === 'swing' }));
      if (was && t > 2) for (const k of [0, 1] as const) {
        if (now[k].swing && !was[k].swing && changed) steps[k]++;
        if (stance.weight * (k ? -1 : 1) <= 0.3) continue;
        const moved = Math.hypot(now[k].x - was[k].x, now[k].z - was[k].z), turned = Math.abs(wrap(now[k].yaw - was[k].yaw)) * DEG;
        assert.ok(!now[k].swing && moved < 1e-9 && turned < 1e-6, `${name}, ${t.toFixed(2)} s: the foot with ${stance.weight.toFixed(2)} of her weight moved ${(moved * 1000).toFixed(2)} mm, ${turned.toFixed(3)}°`);
      }
      was = now;
    }
    assert.ok(steps.every(n => n > 0), `${name}: both feet have stepped since (${steps})`);
    // Now they stand as someone does who was always like that: the same turn of the toes on both spots she can have.
    const always = new Stance(seed), ways = [new Set<string>(), new Set<string>()];
    for (let i = 0; i < 400 * 10; i++) always.frame(0.1, { phase: 'quiet', mood: MOOD, character: to, body: stanceBody, owned: false }).feet!.forEach((f, k) => ways[k].add(JSON.stringify(f)));
    feet.forEach((f, k) => assert.ok(ways[k].has(JSON.stringify(f)), `${name}: foot ${k} stands her new way`));
  }
});

test('somebody takes her while her foot is in the air and she has just become another: it goes back to the very place it left', () => {
  const [stanceBody] = BODIES.usual; let tried = 0;
  for (const seed of [0.2, 0.37, 0.61]) {
    const stance = new Stance(seed), frame = (character: StanceCharacter, owned = false) => stance.frame(1 / 60, { phase: 'quiet', mood: MOOD, character, body: stanceBody, owned }).feet!;
    let stood = frame(SHY).map(f => ({ ...f })); for (let i = 0; i < 90; i++) stood = frame(SHY).map(f => ({ ...f }));
    for (let i = 0; i < 120 * 60; i++) {
      const feet = frame(PLAIN).map(f => ({ ...f })), left = feet.findIndex((f, k) => JSON.stringify(f) !== JSON.stringify(stood[k]));
      if (left < 0) continue;
      assert.deepEqual(feet[1 - left], stood[1 - left], 'only the one that steps has another place');
      frame(PLAIN, true); assert.deepEqual(frame(PLAIN, true).map(f => ({ ...f })), stood); tried++; break;
    }
  }
  assert.equal(tried, 3);
});

/** The most a foot under her weight turned in all and in one frame (deg), and went (mm), on her own body in the window's frame loop. */
function loaded(frames: readonly StandFrame[]): { turned: number; most: number; went: number } {
  const yaw = (f: StandFrame, s: number) => Math.atan2(f.feet[6 + s * 3] - f.feet[s * 3], f.feet[8 + s * 3] - f.feet[2 + s * 3]), out = { turned: 0, most: 0, went: 0 };
  for (let i = 1; i < frames.length; i++) if (frames[i].t > 3) for (const s of [0, 1]) {
    const now = frames[i], was = frames[i - 1];
    if ((s ? -1 : 1) * now.hipX / ((now.feet[0] - now.feet[3]) / 2) < 0.3) continue;
    const d = Math.abs(wrap(yaw(now, s) - yaw(was, s))) * DEG;
    out.turned += d; out.most = Math.max(out.most, d); out.went += Math.hypot(now.feet[s * 3] - was.feet[s * 3], now.feet[s * 3 + 2] - was.feet[s * 3 + 2]);
  }
  return out;
}
for (const [model, fps] of [['gene', 60], ['gene', 30], ['mumi', 30], ['one', 30]] as const) test(`${model}, ${fps} fps, in the window: another character on her body, and the foot she stands on is not turned under her`, async () => {
  const as = (o: object) => ({ ...CHARACTERS.neutral.dispositions, ...o });
  const [before, after] = [as({ restrained: 95, shy: 90 }), as({ lively: 95 })];
  const frames = await run(model, fps, { ...STAND_SCENES.quiet, seconds: 40, who: t => ({ characterId: 's3', dispositions: t < 5 ? before : after }) }, true, { characterId: 's3', dispositions: before });
  const { turned, most, went } = loaded(frames);
  assert.ok(turned < 0.05 && went < 0.5, `turned ${turned.toFixed(2)}° (${most.toFixed(3)}° in a frame), went ${went.toFixed(2)} mm`);
});

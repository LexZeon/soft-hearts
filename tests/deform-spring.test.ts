/**
 * The soft layer's grab spring (src/stage/deform/grab/grab-spring.ts; I-256): the harder you pull the less more it gives; what is drawn never
 * passes the limit whatever the input; let go it comes back to zero, past it once by a bounded amount, in about half a second; the same
 * input gives the same motion at 30, 60 and 144 frames a second; inward (nose, into the face) hardly gives.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFORM_BOUNDS, DEFORM_CAP, DEFORM_TOOLS, FEELS, defaultDeformKnobs, defaultDeformTuning, knobsOff, normalizeDeformKnobs, normalizeDeformTuning } from '../shared/stage/deform-tuning';
import { defaultDeformSettings, deformOff, normalizeDeformSettings, resolveDeform } from '../shared/stage/deform-settings';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { normalizeModelPhysicsTuning, tuningSignature, isNeutralTuning } from '../shared/stage/physics-tuning';
import { softCap } from '../src/stage/deform/deform-shader';
import { GrabSpring, INWARD, pullTarget, rubber, springTo, type Vec3 } from '../src/stage/deform/grab/grab-spring';
import { grabFalloff } from '../src/stage/deform/grab/field';
import { grabReach } from '../src/stage/deform/grab/pinch-tool';

const { hold, release, amount } = FEELS.soft; // the softest springs: the hardest case for the limits
const HEAD = 2, LIMIT = amount * HEAD;
const size = (v: readonly number[]) => Math.hypot(...v);

test('the farther the hand, the harder it is to pull, and never past the limit', () => {
  let last = 0, lastStep = Infinity;
  for (let d = 0.05; d < 3; d += 0.05) {
    const now = rubber(d, LIMIT), step = now - last;
    assert.ok(now > last && step < lastStep, `at ${d.toFixed(2)}: more than before (${step}), by less than before (${lastStep})`);
    assert.ok(now < LIMIT);
    last = now; lastStep = step;
  }
  assert.ok(rubber(LIMIT * 0.2, LIMIT) > LIMIT * 0.15, 'a small drag follows closely');
  assert.ok(rubber(LIMIT * 4, LIMIT) > LIMIT * 0.99, 'pulled out fully it is at its limit');
  for (const bad of [NaN, Infinity]) assert.deepEqual(pullTarget([bad, 0, 0], 1, HEAD, LIMIT), [0, 0, 0]);
  assert.deepEqual(pullTarget([1, 0, 0], 1, HEAD, 0), [0, 0, 0]);
});

test('toward the nose and into the face it hardly gives; a plain press pinches a little out and forward; both cheeks mirror', () => {
  const out = pullTarget([0.3, 0, 0], 1, HEAD, LIMIT), inward = pullTarget([-0.3, 0, 0], 1, HEAD, LIMIT);
  assert.ok(out[0] > 0.15 && Math.abs(inward[0]) < INWARD * out[0] + 0.02, `${out[0].toFixed(3)} out, ${inward[0].toFixed(3)} in`);
  assert.ok(Math.abs(pullTarget([0, 0, -0.3], 1, HEAD, LIMIT)[2]) < 0.5 * pullTarget([0, 0, 0.3], 1, HEAD, LIMIT)[2]);
  const press = pullTarget([0, 0, 0], 1, HEAD, LIMIT);
  assert.ok(press[0] > 0 && press[2] > 0 && size(press) < 0.3 * LIMIT);
  const mirrored = pullTarget([-0.3, 0.1, 0.05], -1, HEAD, LIMIT), right = pullTarget([0.3, 0.1, 0.05], 1, HEAD, LIMIT);
  assert.deepEqual(mirrored.map((v, i) => i ? v : -v), right);
});

test('whatever the hand does, what is drawn stays under the limit', () => {
  const spring = new GrabSpring();
  let peak = 0, random = 7;
  const next = () => (random = (random * 16807) % 2147483647) / 2147483647 - 0.5;
  for (let i = 0; i < 4000; i++) {
    const held = Math.floor(i / 40) % 3 !== 2, hand: Vec3 = [next() * 40, next() * 40, next() * 40];
    spring.step([1 / 30, 1 / 60, 1 / 144, 0.2][i % 4], held ? pullTarget(hand, 1, HEAD, LIMIT) : [0, 0, 0], held ? hold : release, i % 40 === 0);
    const shown = size(spring.shown(LIMIT));
    peak = Math.max(peak, shown);
    assert.ok(Number.isFinite(shown) && shown <= LIMIT, `frame ${i}: ${shown} > ${LIMIT}`);
  }
  assert.ok(peak > 0.9 * LIMIT, 'it was really pulled');
  spring.x[0] = 1.6 * LIMIT; // flicked out and let go: the spring itself may swing past
  assert.ok(size(spring.shown(LIMIT)) <= LIMIT);
});

test('let go: back to zero, past it once by a bounded amount, still within about half a second', () => {
  const spring = new GrabSpring();
  for (let i = 0; i < 120; i++) spring.step(1 / 60, [LIMIT * 0.97, 0, 0], hold, i === 0);
  const from = spring.shown(LIMIT)[0];
  assert.ok(from > 0.9 * LIMIT);
  let past = 0, calm = 0;
  for (let i = 1; i <= 90; i++) {
    spring.step(1 / 60, [0, 0, 0], release, i === 1);
    const x = spring.shown(LIMIT)[0];
    past = Math.min(past, x);
    if (Math.abs(x) > 0.05 * from) calm = i / 60;
  }
  assert.ok(past < -0.1 * from && past > -0.4 * from, `past its place once, bounded: ${(past / from).toFixed(3)} of the pull`);
  assert.ok(calm > 0.2 && calm < 0.55, `visibly moving for ${calm.toFixed(2)} s`);
  for (let i = 0; i < 120; i++) spring.step(1 / 60, [0, 0, 0], release, false);
  assert.ok(spring.still(HEAD));
});

{
  // The hand's turns fall on frames of all three rates (straight in between).
  const at = (t: number) => t <= 0.5 ? t / 0.5 : t <= 2 / 3 ? 1 : 1 - (t - 2 / 3) * 1.5;
  test('the same at 30, 60 and 144 frames a second: the hand drawing out and back, then let go', () => {
    const run = (fps: number) => {
      const spring = new GrabSpring(), out = new Map<number, Vec3>();
      const frames = Math.round(2 * fps);
      for (let i = 1; i <= frames; i++) {
        const t = i / fps, held = t <= 1 + 1e-9, target: Vec3 = held ? [LIMIT * at(t), LIMIT * 0.3 * at(t), 0] : [0, 0, 0];
        spring.step(1 / fps, target, held ? hold : release, i === 1 ? false : !held && (i - 1) / fps <= 1 + 1e-9);
        if (i % (fps / 6) === 0) out.set(Math.round(t * 6), [...spring.x]);
      }
      return out;
    };
    const a = run(30), b = run(60), c = run(144);
    assert.equal(a.size, 12);
    let moved = 0;
    for (const [key, x] of a) for (const other of [b, c]) {
      const d = size(x.map((v, i) => v - other.get(key)![i]));
      moved = Math.max(moved, size(x));
      assert.ok(d < 1e-9, `at ${key}/6 s: ${d}`);
    }
    assert.ok(moved > 0.5 * LIMIT);
  });
}

test('realistic, the start: let go it rings a little more than once and is still; pressed it follows softly, without swinging past', () => {
  const spring = new GrabSpring(), limit = FEELS.real.amount * HEAD; let past = 0, again = 0, over = 0;
  for (let i = 0; i < 120; i++) { spring.step(1 / 60, [limit * 0.9, 0, 0], FEELS.real.hold, i === 0); over = Math.max(over, spring.x[0] / (limit * 0.9)); if (i === 0) assert.ok(spring.x[0] < 0.3 * limit, 'softly'); }
  assert.ok(over < 1.005, `no swing while held: ${over}`);
  const from = spring.x[0];
  for (let i = 1; i <= 60; i++) { spring.step(1 / 60, [0, 0, 0], FEELS.real.release, i === 1); past = Math.min(past, spring.x[0] / from); if (past < -0.02 && spring.x[0] / from > 0) again = Math.max(again, spring.x[0] / from); }
  assert.ok(past < -0.08 && past > -0.2, `past once: ${past.toFixed(3)}`); assert.ok(again < 0.04, `and hardly again: ${again.toFixed(3)}`);
});

test('the spring solution itself: matches a fine integration for soft, critical and stiff damping, with a moving target', () => {
  for (const damping of [0.35, 1, 1.4]) {
    const spring = { hz: 4.5, damping }, w = 2 * Math.PI * spring.hz;
    let x = 0.3, v = -2; const n = 200_000, h = 0.1 / n;
    for (let i = 0; i < n; i++) { const g = 0.1 + 0.4 * (i + 0.5) / n; v += (w * w * (g - x) - 2 * damping * w * v) * h; x += v * h; }
    const [ex, ev] = springTo(0.3, -2, 0.1, 0.5, spring, 0.1);
    assert.ok(Math.abs(ex - x) < 1e-5 && Math.abs(ev - v) < 1e-3, `damping ${damping}: ${ex} / ${x}, ${ev} / ${v}`);
  }
  const still = new GrabSpring(); still.step(0, [1, 1, 1], hold, true); still.step(NaN, [1, 1, 1], hold, true); still.step(1 / 60, [NaN, 0, 0], hold, true);
  assert.equal(still.size, 0);
});

test('how much around the spot comes along: all of it at the spot, none at the reach, never folding over itself even at the widest pull', () => {
  assert.equal(grabFalloff(0, 1), 1); assert.equal(grabFalloff(1, 1), 0); assert.equal(grabFalloff(2, 1), 0); assert.equal(grabFalloff(0.1, 0), 0);
  for (const a of [DEFORM_BOUNDS.grab.amount[0], amount, DEFORM_BOUNDS.grab.amount[1]]) for (const scale of DEFORM_BOUNDS.grab.reach) {
    const reach = grabReach(a, HEAD, scale); let steepest = 0;
    for (let d = 0; d < reach; d += reach / 500) steepest = Math.max(steepest, (grabFalloff(d, reach) - grabFalloff(d + reach / 500, reach)) / (reach / 500));
    assert.ok(a * HEAD * steepest < 1, `amount ${a}: two neighbours never swap places (${(a * HEAD * steepest).toFixed(2)})`);
  }
});

test('the total cap: untouched below the knee, never past the limit, and no jump at the knee', () => {
  const { knee, limit } = DEFORM_CAP;
  assert.ok(knee >= DEFORM_BOUNDS.grab.amount[1], 'the widest allowed pinch alone is drawn as it is');
  assert.equal(softCap(knee * 0.99, knee, limit), knee * 0.99);
  let last = 0;
  for (let l = 0; l < 5; l += 0.001) { const now = softCap(l, knee, limit); assert.ok(now >= last && now <= limit && now - last < 0.00101); last = now; }
});

test('the settings: off unless a real true, every number held to its bounds, a part keeps the rest, another version or junk is off', () => {
  assert.equal(deformOff(undefined), true); assert.equal(deformOff(defaultDeformSettings()), true, 'the defaults are off');
  for (const bad of [null, 7, 'x', [], { enabled: 'true' }, { enabled: 1 }, { version: 2, enabled: true }]) assert.deepEqual(normalizeDeformSettings(bad), defaultDeformSettings());
  const on = normalizeDeformSettings({ enabled: true, softness: 9, tools: { grab: { amount: 99, rebound: -3 }, puff: { enabled: true } }, path: 'x' });
  assert.deepEqual(on, { version: 1, enabled: true, softness: 1, tools: { ...defaultDeformSettings().tools, grab: { enabled: true, feel: 'real', amount: 0.3, rebound: 0 }, puff: { enabled: true, amount: 0.047 } } });
  const soft = normalizeDeformSettings({ tools: { grab: { feel: 'soft' } } }, on);
  assert.deepEqual([soft.tools.grab.feel, soft.tools.grab.amount], ['soft', FEELS.soft.amount], 'another feel brings its amount');
  assert.equal(normalizeDeformSettings({ tools: { grab: { feel: 'soft', amount: 0.1 } } }, on).tools.grab.amount, 0.1);
  assert.equal(normalizeDeformSettings({ tools: { grab: { feel: 'jelly' } } }, on).tools.grab.feel, 'real');
  assert.deepEqual([defaultDeformSettings().tools.grab.feel, defaultDeformSettings().tools.grab.amount], ['real', 0.065], 'realistic is the start');
  assert.deepEqual(normalizeDeformSettings({ tools: { grab: { amount: 0.1 } } }, on), { ...on, tools: { ...on.tools, grab: { ...on.tools.grab, amount: 0.1 } } });
  assert.equal(deformOff(normalizeDeformSettings({ tools: { grab: { enabled: false }, puff: { enabled: false } } }, on)), true, 'the switch on with every tool off is off');
  assert.equal(deformOff(normalizeDeformSettings({ tools: { grab: { enabled: false } } }, on)), false, 'one tool left on keeps it on');
});

test('the settings with a model\'s expert knobs on top: what the layer runs on, bounded whatever they say; neutral knobs change nothing', () => {
  const settings = normalizeDeformSettings({ enabled: true });
  assert.deepEqual(resolveDeform(settings), { ...defaultDeformKnobs(), enabled: true });
  assert.deepEqual(resolveDeform(settings, defaultDeformTuning()), resolveDeform(settings));
  assert.equal(knobsOff(resolveDeform(null, normalizeDeformTuning({ grab: { amountScale: 2 } }))), true, 'a model\'s knobs never switch it on');
  for (const feel of ['real', 'soft', 'toon'] as const) {
    const knobs = resolveDeform(normalizeDeformSettings({ tools: { grab: { feel } } }, settings)).grab, { amount, hold, release } = FEELS[feel];
    assert.deepEqual({ amount: knobs.amount, hold: knobs.hold, release: knobs.release }, { amount, hold, release }, feel);
  }
  const soft = resolveDeform({ ...settings, softness: 1 }), firm = resolveDeform({ ...settings, softness: 0 });
  assert.ok(soft.grab.amount > settings.tools.grab.amount && firm.grab.amount < settings.tools.grab.amount);
  for (const tool of DEFORM_TOOLS) assert.ok(soft[tool].amount > firm[tool].amount, `${tool}: the one softness reaches every tool (c640 #6: the eyes were left out)`);
  const quick = resolveDeform({ ...settings, tools: { ...settings.tools, grab: { ...settings.tools.grab, rebound: 1 } } });
  assert.ok(quick.grab.release.hz > 5 && resolveDeform(settings).grab.release.hz === 3.6);
  const wild = resolveDeform({ ...settings, softness: 1, tools: { ...settings.tools, grab: { enabled: true, feel: 'real', amount: 5, rebound: 1 } } }, normalizeDeformTuning({ grab: { amountScale: 99, reachScale: 0, hold: { hzScale: 1e9, dampingScale: -5 }, release: { hzScale: 50, dampingScale: NaN } } }));
  assert.deepEqual(wild.grab, { enabled: true, amount: 0.3, reach: 0.6, hold: { hz: 18, damping: 0.6 }, release: { hz: 9, damping: 0.5 } });
  assert.deepEqual(normalizeDeformKnobs({ enabled: 'yes', grab: { enabled: 1, amount: -1 } }).enabled, false);
  assert.deepEqual(normalizeDeformKnobs({ grab: { enabled: 1, amount: -1 } }).grab.amount, 0.03);
});

test('the model\'s knobs are saved with its tuning and never a reason to rebuild physics; the settings ride with the physics switches', () => {
  const base = { version: 1, rig: '1/2/3', groups: {} };
  assert.equal(normalizeModelPhysicsTuning(base)!.deform, undefined, 'absent stays absent');
  const saved = normalizeModelPhysicsTuning({ ...base, deform: { grab: { amountScale: 7 }, enabled: true } })!;
  assert.deepEqual(saved.deform, { ...defaultDeformTuning(), grab: { ...defaultDeformTuning().grab, amountScale: 2 } });
  assert.equal(isNeutralTuning(saved), true); assert.equal(tuningSignature({ ...saved, substepHz: 120 }), tuningSignature({ ...normalizeModelPhysicsTuning(base)!, substepHz: 120 }));
  assert.equal(normalizeModelPhysicsSettings({ hair: { enabled: true } }, { deform: { enabled: true } }).deform, undefined, 'only from the value itself');
  assert.equal(normalizeModelPhysicsSettings({ deform: { enabled: true, softness: 40 } }).deform!.softness, 1);
});

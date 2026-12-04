// The idle-rhythm measurement's numbers (scripts/lib/idle-rhythm-metrics.mjs) on signals whose answer is known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANNELS, PAIRS, STEPS, PX, channelTable, leadTable, stepTable, visible } from '../scripts/dev/idle-rhythm.mjs';
import { across, blinks, crossLag, describe, quantile, spectrum, stepResponse } from '../scripts/lib/idle-rhythm-metrics.mjs';

const FPS = 60;
const wave = (seconds, make) => Array.from({ length: Math.round(seconds * FPS) }, (_, i) => make(i / FPS));
const sine = (hz, amp = 1, lag = 0, offset = 0) => t => offset + amp * Math.sin(2 * Math.PI * hz * (t - lag));

test('a known sine: its frequency, its rms and its P95-P05 come back', () => {
  const report = describe(wave(60, sine(0.5, 2, 0, 3)), FPS);
  assert.ok(Math.abs(report.peakHz - 0.5) < 0.02, `peak ${report.peakHz}`);
  assert.ok(Math.abs(report.rms - Math.SQRT2) < 0.01, `rms ${report.rms}`);
  // P95-P05 of a sine of amplitude 2: 2 * 2 * sin(0.45 pi) = 3.95
  assert.ok(Math.abs(report.p95p05 - 4 * Math.sin(0.45 * Math.PI)) < 0.05, `p95-p05 ${report.p95p05}`);
  // speed rms of a sine is amp * 2 pi f / sqrt 2
  assert.ok(Math.abs(report.speedRms - 2 * 2 * Math.PI * 0.5 / Math.SQRT2) < 0.05, `speed ${report.speedRms}`);
  assert.deepEqual(describe(wave(10, () => 1.25), FPS).peakHz, null, 'a held value has no frequency');
});

test('energy lands in the band the signal was made in', () => {
  const slowAndFast = describe(wave(60, t => sine(0.05, 1)(t) + sine(1.5, 0.3)(t)), FPS);
  // Powers 1 and 0.09: about 92% below 0.1 Hz, 8% above 0.5 Hz, nothing in the middle.
  assert.ok(Math.abs(slowAndFast.share.slow - 0.917) < 0.04, `slow ${slowAndFast.share.slow}`);
  assert.ok(Math.abs(slowAndFast.share.fast - 0.083) < 0.04, `fast ${slowAndFast.share.fast}`);
  assert.ok(slowAndFast.share.mid < 0.03, `mid ${slowAndFast.share.mid}`);
  assert.equal(Math.round(describe(wave(60, sine(0.3)), FPS).peakHz * 100) / 100, 0.3);
  const total = Object.values(describe(wave(60, sine(0.7, 1)), FPS).share).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, 'shares add up to one');
  assert.ok(spectrum(wave(20, sine(1)), FPS).every(bin => bin.power >= 0));
});

test('who leads whom: a copy 200 ms late is behind by 200 ms; the other way round is negative; unrelated signals have no coupling', () => {
  const driver = wave(60, t => sine(0.4)(t) + sine(0.9, 0.5, 0.13)(t));
  const late = wave(60, t => sine(0.4)(t - 0.2) + sine(0.9, 0.5, 0.13)(t - 0.2));
  const ahead = crossLag(driver, late, FPS), behind = crossLag(late, driver, FPS);
  assert.ok(Math.abs(ahead.lagMs - 200) <= 1000 / FPS, `lag ${ahead.lagMs}`);
  assert.ok(ahead.corr > 0.99);
  assert.ok(Math.abs(behind.lagMs + 200) <= 1000 / FPS, `lag ${behind.lagMs}`);
  const other = wave(60, sine(1.37, 1, 0.05));
  assert.ok(Math.abs(crossLag(driver, other, FPS).corr) < 0.3, 'unrelated: weak correlation');
  assert.equal(crossLag(driver, wave(60, () => 0), FPS), null, 'a still channel has nothing to lead');
  const slowDrift = wave(60, t => 5 * t + sine(1.2)(t)), slowLate = wave(60, t => 5 * t + sine(1.2)(t - 0.1));
  assert.ok(Math.abs(crossLag(slowDrift, slowLate, FPS, { highpassS: 2 }).lagMs - 100) <= 1000 / FPS, 'the drift does not hide the quick lag once high-passed');
});

/** A second-order step response (damping ratio z, natural frequency hz) starting at `from` seconds, unit plateau. */
const secondOrder = (z, hz, from) => t => {
  if (t < from) return 0;
  const w = 2 * Math.PI * hz, wd = w * Math.sqrt(1 - z * z), x = t - from;
  return 1 - Math.exp(-z * w * x) * (Math.cos(wd * x) + z / Math.sqrt(1 - z * z) * Math.sin(wd * x));
};

test('a step reply with a known overshoot and half time', () => {
  const z = 0.5, hz = 1.5;
  const up = secondOrder(z, hz, 8), down = secondOrder(z, hz, 12);
  const delta = wave(20, t => 2 * (up(t) - down(t)));
  const report = stepResponse(delta, FPS);
  const expected = 100 * Math.exp(-Math.PI * z / Math.sqrt(1 - z * z));
  assert.ok(Math.abs(report.overshootPct - expected) < 1, `overshoot ${report.overshootPct} vs ${expected}`);
  assert.ok(Math.abs(report.plateau - 2) < 0.02);
  // The half time, found independently by walking the formula.
  let half = 0;
  while (secondOrder(z, hz, 0)(half) < 0.5) half += 0.0005;
  assert.ok(Math.abs(report.t50Ms - half * 1000) <= 1000 / FPS + 1, `t50 ${report.t50Ms} vs ${half * 1000}`);
  assert.ok(report.onsetMs <= report.t50Ms);
  assert.ok(report.peakAbs > 2 * (1 + expected / 100) * 0.99 && report.peakMs > report.t50PeakMs, `peak ${report.peakAbs} at ${report.peakMs} ms, half of it by ${report.t50PeakMs} ms`);
  assert.ok(report.returnMs > 0 && report.returnMs < 1500, `back after ${report.returnMs} ms`);
  const dead = stepResponse(wave(20, () => 0), FPS);
  assert.equal(dead.none, true);
  const pulse = stepResponse(wave(20, t => (t > 8.5 && t < 8.6 ? 1 : 0)), FPS);
  assert.equal(pulse.pulse, true, 'a blip that is gone before the step ends is not a step');
  assert.ok(Math.abs(pulse.peakMs - 510) <= 40);
});

test('blinks: count, rate, gap and how long the eye stays shut', () => {
  const lid = wave(60, t => ((t % 4) >= 1 && (t % 4) < 1.2 ? 1 : 0)); // 15 closures of 0.2 s, every 4 s
  const report = blinks(lid, FPS);
  assert.equal(report.count, 15);
  assert.ok(Math.abs(report.perMinute - 15) < 0.01);
  assert.ok(Math.abs(report.medianGapS - 4) < 1e-9);
  assert.ok(Math.abs(report.medianClosedS - 0.2) < 1 / FPS);
  assert.equal(blinks(wave(10, () => 0.3), FPS).count, 0);
  assert.equal(blinks(wave(10, () => 0.3), FPS).medianGapS, null);
});

test('quantile and across behave at the edges', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([1, 2], 0.5), 1.5);
  assert.ok(Number.isNaN(quantile([], 0.5)));
  assert.deepEqual(across([3, 1, 2, NaN]), { median: 2, min: 1, max: 3, n: 3 });
  assert.equal(across([]), null);
});

// ---- the report layer on made-up runs: the same columns the capture writes ------------------------------------------------------------

/** A run in the capture's format whose channels are given by `make(name, t)`. */
function fakeRun({ seed = 1, state = 'idle', step = false, variant = 'default', model = 'gene', seconds = 20, make }) {
  const names = [...new Set([...CHANNELS.map(c => c[1]), ...PAIRS.flatMap(p => [p[1], p[2]]), ...STEPS.map(s => s[1]), 'blink.natural'])];
  const rows = Array.from({ length: seconds * FPS }, (_, i) => names.map(name => make(name, i / FPS)));
  return { meta: { model, variant, state, seed, step, amount: step ? 0.25 : 0, fps: FPS, seconds, heightM: 1.6 }, names, rows };
}

test('report: a head turning 10 degrees at 0.2 Hz comes out as 20 degrees P95-P05 near 0.2 Hz, about 42 px on the small window; a still hair tip is invisible', () => {
  const make = (name, t) => name === 'head.yaw' ? 10 * Math.sin(2 * Math.PI * 0.2 * t) : 0;
  const rows = channelTable([fakeRun({ make, seconds: 40 })], 'gene', 'default', 'idle');
  const head = rows.find(row => row.name === 'head.yaw'), hair = rows.find(row => row.name === 'hair.rel.x');
  assert.ok(Math.abs(head.peakHz - 0.2) < 0.02);
  assert.ok(Math.abs(head.p95p05 - 2 * 10 * Math.sin(0.45 * Math.PI)) < 0.3);
  assert.ok(Math.abs(head.px - head.p95p05 * PX.head) < 1e-9);
  assert.equal(hair.look, visible(0));
  assert.equal(visible(0), '看不出');
  assert.equal(visible(2), '隐约');
  assert.equal(visible(10), '看得出');
});

test('report: the lead table finds a head 300 ms behind the eye, and the step table a reply that is 1 s late with 20% overshoot', () => {
  const drive = t => Math.sin(2 * Math.PI * 0.3 * t) + 0.5 * Math.sin(2 * Math.PI * 0.8 * t + 1);
  const lag = make => fakeRun({ seconds: 40, make });
  const run = lag((name, t) => name === 'eyeBone.yaw' ? drive(t) : name === 'head.yaw' ? drive(t - 0.3) : 0);
  const lead = leadTable([run], 'gene', 'idle').find(row => row.label.startsWith('眼球→头 偏航'));
  assert.ok(Math.abs(lead.rawLagMs - 300) <= 1000 / FPS + 1, `eye leads head by ${lead.rawLagMs} ms`);
  const reply = secondOrder(0.5, 1.5, 9);
  const down = secondOrder(0.5, 1.5, 12);
  const stepped = fakeRun({ step: true, seconds: 20, make: (name, t) => name === 'head.yaw' ? 3 * (reply(t) - down(t)) : 0 });
  const base = fakeRun({ seconds: 20, make: () => 0 });
  const row = stepTable([stepped, base], 'gene', 'idle').find(item => item.name === 'head.yaw');
  assert.ok(Math.abs(row.plateau - 3) < 0.05);
  assert.ok(row.onsetMs > 1000 && row.onsetMs < 1300, `it starts ${row.onsetMs} ms after the step`);
  assert.ok(Math.abs(row.overshootPct - 100 * Math.exp(-Math.PI * 0.5 / Math.sqrt(0.75))) < 1.5);
  assert.equal(row.quietBefore, 0, 'nothing moved before the step');
});

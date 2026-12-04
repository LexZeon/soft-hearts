// Pure numbers for the idle-rhythm measurement (docs/claude/2026-12-01-idle-rhythm.md). No engine, no files: samples in, numbers out,
// so the tests can feed signals whose frequency, phase lag and overshoot are known and check the energy lands where it should.
// The ideas (peak frequency, P95-P05, speed, who leads whom, half-time and overshoot of a step) follow the reading Codex's T-631 report
// used so the two sets of numbers sit side by side; the code is written here.

const TWO_PI = 2 * Math.PI;
export const BANDS = Object.freeze({ slow: [0, 0.1], mid: [0.1, 0.5], fast: [0.5, Infinity] });

const mean = values => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

/** Linear-interpolated quantile of an ascending array. */
export function quantile(sorted, probability) {
  if (!sorted.length) return NaN;
  const at = (sorted.length - 1) * probability, low = Math.floor(at);
  return sorted[low] + (at - low) * (sorted[Math.ceil(at)] - sorted[low]);
}

/** Hann-windowed power at each frequency of a grid (Hz). Mean removed first. */
export function spectrum(samples, fps, { minHz = 0.033, maxHz = 3, stepHz = 1 / 60 } = {}) {
  const n = samples.length, centre = mean(samples), out = [];
  const windowed = samples.map((value, i) => (value - centre) * 0.5 * (1 - Math.cos(TWO_PI * i / Math.max(1, n - 1))));
  for (let hz = minHz; hz <= maxHz + 1e-9; hz += stepHz) {
    let re = 0, im = 0;
    const w = TWO_PI * hz / fps;
    for (let i = 0; i < n; i++) { re += windowed[i] * Math.cos(w * i); im -= windowed[i] * Math.sin(w * i); }
    out.push({ hz, power: re * re + im * im, re, im });
  }
  return out;
}

/** How one channel moves: the amplitude (P95-P05), rms, speed, the strongest frequency and where the energy sits (slow < 0.1 Hz <= mid < 0.5 Hz <= fast). */
export function describe(samples, fps) {
  const sorted = [...samples].sort((a, b) => a - b), centre = mean(samples);
  const span = sorted[sorted.length - 1] - sorted[0];
  const rms = Math.sqrt(mean(samples.map(value => (value - centre) ** 2)));
  const steps = samples.slice(1).map((value, i) => (value - samples[i]) * fps);
  const base = { p95p05: quantile(sorted, 0.95) - quantile(sorted, 0.05), span, rms,
    speedRms: Math.sqrt(mean(steps.map(step => step * step))), speedP95: quantile(steps.map(Math.abs).sort((a, b) => a - b), 0.95) };
  if (span < 1e-6) return { ...base, peakHz: null, share: null };
  const bins = spectrum(samples, fps), total = bins.reduce((sum, bin) => sum + bin.power, 0) || 1;
  let peak = bins[0];
  for (const bin of bins) if (bin.power > peak.power) peak = bin;
  const share = {};
  for (const [name, [low, high]] of Object.entries(BANDS)) share[name] = bins.filter(bin => bin.hz >= low && bin.hz < high).reduce((sum, bin) => sum + bin.power, 0) / total;
  return { ...base, peakHz: peak.hz, share };
}

/**
 * Who leads whom. Positive `lagMs`: `a` is ahead of `b` (b(t) is a(t - lag)). `corr` (-1..1) says how much of b this explains at that lag:
 * near 0 means there is no real coupling and the lag is noise. Both are put through a moving-average high-pass of `highpassS` seconds first
 * (0: only the mean removed), so a slow drift in both does not hide the quick coupling.
 */
export function crossLag(a, b, fps, { maxMs = 1500, highpassS = 0 } = {}) {
  const prepare = samples => {
    if (!highpassS) { const centre = mean(samples); return samples.map(v => v - centre); }
    const half = Math.max(1, Math.round(highpassS * fps / 2)), out = [];
    for (let i = 0; i < samples.length; i++) {
      const from = Math.max(0, i - half), to = Math.min(samples.length - 1, i + half);
      let sum = 0;
      for (let k = from; k <= to; k++) sum += samples[k];
      out.push(samples[i] - sum / (to - from + 1));
    }
    return out;
  };
  const x = prepare(a), y = prepare(b), max = Math.min(Math.round(maxMs * fps / 1000), x.length - 2);
  const energy = values => values.reduce((sum, v) => sum + v * v, 0);
  if (energy(x) < 1e-12 || energy(y) < 1e-12) return null;
  let best = { lag: 0, corr: -Infinity };
  for (let lag = -max; lag <= max; lag++) {
    let cross = 0, ex = 0, ey = 0;
    for (let i = Math.max(0, lag); i < Math.min(y.length, x.length + lag); i++) { const p = x[i - lag], q = y[i]; cross += p * q; ex += p * p; ey += q * q; }
    const corr = ex > 0 && ey > 0 ? cross / Math.sqrt(ex * ey) : 0;
    if (corr > best.corr) best = { lag, corr };
  }
  return { lagMs: best.lag * 1000 / fps, corr: best.corr };
}

/**
 * The reply of one channel to a step in the target: `delta` is the channel with the step minus the same run without it, the target going
 * up at `startS` and back at `endS`. onsetMs: first frame past 5% of the plateau; t50Ms: first frame at half; overshootPct: the peak above
 * the plateau (the median of the last second before the step ends); returnMs: after the step ends, until it stays within 10% of the plateau
 * for good. peakMs/t50PeakMs: when the biggest value came, and when half of it was there (for a channel that hands over to another, like the eye to the head,
 * the plateau is small and the peak is the thing). A channel whose plateau is under 20% of its peak is a pulse, not a step: only its peak and when it came.
 */
export function stepResponse(delta, fps, { startS = 8, endS = 12 } = {}) {
  const from = Math.round(startS * fps), to = Math.round(endS * fps);
  const active = delta.slice(from, to), tail = delta.slice(to - fps, to).sort((a, b) => a - b);
  const plateau = quantile(tail, 0.5), peakAbs = Math.max(...active.map(Math.abs));
  if (!(peakAbs > 1e-6)) return { plateau, peakAbs, none: true };
  const peakMs = active.findIndex(value => Math.abs(value) === peakAbs) * 1000 / fps;
  if (Math.abs(plateau) < 0.2 * peakAbs) return { plateau, peakAbs, peakMs, pulse: true };
  const unit = active.map(value => value / plateau), at = test => { const i = unit.findIndex(test); return i < 0 ? null : i * 1000 / fps; };
  let lastOut = -1;
  const after = delta.slice(to);
  after.forEach((value, i) => { if (Math.abs(value / plateau) > 0.1) lastOut = i; });
  const half = active.findIndex(value => Math.abs(value) >= 0.5 * peakAbs) * 1000 / fps;
  return { plateau, peakAbs, peakMs, t50PeakMs: half, onsetMs: at(value => value >= 0.05), t50Ms: at(value => value >= 0.5),
    overshootPct: 100 * Math.max(0, Math.max(...unit) - 1), returnMs: (lastOut + 1) * 1000 / fps };
}

/** Closures of an eyelid channel (0 open .. 1 closed): how many, per minute, the median gap between them and how long one stays shut. */
export function blinks(lid, fps, threshold = 0.75) {
  const starts = [], lengths = [];
  let run = -1;
  lid.forEach((value, i) => {
    if (value > threshold && run < 0) run = i;
    if (value <= threshold && run >= 0) { starts.push(run); lengths.push(i - run); run = -1; }
  });
  if (run >= 0) { starts.push(run); lengths.push(lid.length - run); }
  const gaps = starts.slice(1).map((s, i) => (s - starts[i]) / fps);
  const median = values => values.length ? quantile([...values].sort((a, b) => a - b), 0.5) : null;
  return { count: starts.length, perMinute: starts.length * 60 * fps / lid.length, medianGapS: median(gaps), medianClosedS: median(lengths.map(l => l / fps)) };
}

/** Medians (and the range) across seeds of one number. */
export function across(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? { median: quantile(sorted, 0.5), min: sorted[0], max: sorted[sorted.length - 1], n: sorted.length } : null;
}

// I-286 step 2: the small DSP pieces of the vowel reader (no state shared between callers, no I/O).
// Textbook methods: windowed-sinc decimation, autocorrelation LPC with Levinson-Durbin, formant peaks on the LPC envelope,
// normalised autocorrelation for voicing. Written from the equations; no library.

/** Windowed-sinc low-pass FIR (Hamming), unity gain at DC. cutoff is a share of the sampling rate (0..0.5). */
export function lowpassTaps(taps: number, cutoff: number): Float64Array {
  const h = new Float64Array(taps);
  const mid = (taps - 1) / 2;
  let sum = 0;
  for (let k = 0; k < taps; k++) {
    const x = k - mid;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const w = taps === 1 ? 1 : 0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (taps - 1));
    h[k] = sinc * w;
    sum += h[k];
  }
  for (let k = 0; k < taps; k++) h[k] /= sum;
  return h;
}

/** Streaming integer decimator: any chunk lengths give the same output samples. */
export class Decimator {
  readonly factor: number;
  private readonly h: Float64Array;
  private pend: Float64Array;

  constructor(factor: number) {
    this.factor = Math.max(1, Math.round(factor));
    this.h = this.factor === 1 ? new Float64Array([1]) : lowpassTaps(8 * this.factor + 1, 0.45 / this.factor);
    this.pend = new Float64Array((this.h.length - 1) >> 1); // leading zeros: the output is centred on its own time (no delay)
  }

  /** Feed input samples; returns the new output samples (output m is centred on input sample m * factor). */
  push(x: Float32Array): Float64Array {
    const { h, factor } = this;
    const taps = h.length;
    const n = this.pend.length + x.length;
    const buf = new Float64Array(n);
    buf.set(this.pend, 0);
    for (let i = 0; i < x.length; i++) buf[this.pend.length + i] = x[i];
    const count = n >= taps ? Math.floor((n - taps) / factor) + 1 : 0;
    const out = new Float64Array(count);
    let p = 0;
    for (let m = 0; m < count; m++, p += factor) {
      let acc = 0;
      for (let k = 0; k < taps; k++) acc += h[k] * buf[p + k];
      out[m] = acc;
    }
    this.pend = buf.slice(p);
    return out;
  }

  reset(): void { this.pend = new Float64Array((this.h.length - 1) >> 1); }
}

/** Growable sample store addressed by absolute index; old samples can be dropped. Missing indices read as 0. */
export class Track {
  private data: Float64Array;
  private start = 0;
  private len = 0;
  readonly stride: number;

  constructor(stride = 1, capacity = 4096) { this.stride = stride; this.data = new Float64Array(capacity * stride); }

  /** Number of entries ever pushed (the next absolute index). */
  get end(): number { return this.start + this.len; }

  push(values: ArrayLike<number> | number): void {
    const s = this.stride;
    if ((this.len + 1) * s > this.data.length) {
      const bigger = new Float64Array(this.data.length * 2);
      bigger.set(this.data.subarray(0, this.len * s));
      this.data = bigger;
    }
    const o = this.len * s;
    if (typeof values === 'number') this.data[o] = values;
    else for (let k = 0; k < s; k++) this.data[o + k] = values[k];
    this.len++;
  }

  pushMany(xs: Float64Array): void { for (let i = 0; i < xs.length; i++) this.push(xs[i]); }

  get(i: number, k = 0): number {
    const r = i - this.start;
    return r < 0 || r >= this.len ? 0 : this.data[r * this.stride + k];
  }

  /** Forget everything before absolute index `before`. */
  drop(before: number): void {
    const cut = Math.min(this.len, Math.max(0, before - this.start));
    if (cut < 2048) return;
    this.data.copyWithin(0, cut * this.stride, this.len * this.stride);
    this.start += cut; this.len -= cut;
  }

  clear(): void { this.start = 0; this.len = 0; }
}

/** Levinson-Durbin: autocorrelation r[0..order] -> predictor a[1..order] for A(z) = 1 + sum a[k] z^-k (a[0] is unused, 1). */
export function levinson(r: Float64Array, order: number, a: Float64Array, tmp: Float64Array): number {
  a.fill(0); a[0] = 1;
  let err = r[0];
  if (!(err > 0)) return 0;
  for (let i = 1; i <= order; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / err;
    for (let j = 1; j < i; j++) tmp[j] = a[j] + k * a[i - j];
    for (let j = 1; j < i; j++) a[j] = tmp[j];
    a[i] = k;
    err *= 1 - k * k;
    if (!(err > 0)) break;
  }
  return err;
}

/** Cosine and sine tables for evaluating |A(e^jw)| on a frequency grid with spacing gridHz up to maxHz. */
export function envelopeGrid(rate: number, order: number, gridHz: number, maxHz: number) {
  const points = Math.floor(Math.min(maxHz, rate / 2 - gridHz) / gridHz) + 1;
  const cos = new Float64Array(points * (order + 1)), sin = new Float64Array(points * (order + 1));
  for (let g = 0; g < points; g++) {
    const w = (2 * Math.PI * g * gridHz) / rate;
    for (let k = 0; k <= order; k++) { cos[g * (order + 1) + k] = Math.cos(w * k); sin[g * (order + 1) + k] = Math.sin(w * k); }
  }
  return { points, gridHz, order, cos, sin };
}
export type EnvelopeGrid = ReturnType<typeof envelopeGrid>;

/** log of the LPC envelope 1/|A|^2 on the grid (natural log, up to a constant gain). */
export function logEnvelope(a: Float64Array, grid: EnvelopeGrid, out: Float64Array): void {
  const { order, points, cos, sin } = grid;
  for (let g = 0; g < points; g++) {
    let re = 1, im = 0;
    const o = g * (order + 1);
    for (let k = 1; k <= order; k++) { re += a[k] * cos[o + k]; im -= a[k] * sin[o + k]; }
    out[g] = -Math.log(re * re + im * im + 1e-30);
  }
}

export interface Peak { hz: number; db: number; prominence: number }

/** Local maxima of the log envelope (parabolic interpolation), with prominence (natural-log units, converted to dB) over the deeper side trough. */
export function envelopePeaks(env: Float64Array, points: number, gridHz: number, minHz: number, maxHz: number, out: Peak[]): number {
  let n = 0;
  const lo = Math.max(1, Math.ceil(minHz / gridHz)), hi = Math.min(points - 2, Math.floor(maxHz / gridHz));
  for (let g = lo; g <= hi; g++) {
    if (!(env[g] > env[g - 1] && env[g] >= env[g + 1])) continue;
    const a = env[g - 1], b = env[g], c = env[g + 1];
    const den = a - 2 * b + c;
    const off = den === 0 ? 0 : (0.5 * (a - c)) / den;
    let left = b, right = b;
    for (let i = g - 1; i >= 0; i--) { if (env[i] < left) left = env[i]; if (env[i] > b) break; }
    for (let i = g + 1; i < points; i++) { if (env[i] < right) right = env[i]; if (env[i] > b) break; }
    const prom = (b - Math.max(left, right)) * (10 / Math.LN10);
    const slot = out[n] ?? (out[n] = { hz: 0, db: 0, prominence: 0 });
    slot.hz = (g + off) * gridHz; slot.db = b * (10 / Math.LN10); slot.prominence = prom;
    n++;
  }
  return n;
}

/**
 * Voicing from periodicity: the best normalised autocorrelation (0..1) over lags for pitchMinHz..pitchMaxHz, on a signal that has
 * been reduced to a few kHz by block averaging (pitch lives low; this keeps the cost to a few thousand multiplications).
 */
export function periodicity(x: ArrayLike<number>, from: number, count: number, rate: number, pitchMinHz: number, pitchMaxHz: number): number {
  const lagMin = Math.max(2, Math.floor(rate / pitchMaxHz)), lagMax = Math.min(count - 8, Math.ceil(rate / pitchMinHz));
  let best = 0;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    let xy = 0, xx = 0, yy = 0;
    for (let n = 0; n + lag < count; n++) {
      const u = x[from + n], v = x[from + n + lag];
      xy += u * v; xx += u * u; yy += v * v;
    }
    const d = Math.sqrt(xx * yy);
    if (d > 1e-12) { const c = xy / d; if (c > best) best = c; }
  }
  return best;
}

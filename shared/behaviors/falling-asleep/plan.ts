/**
 * I-078 step 4: the timelines of her nodding off, getting comfortable, and the shape of a sleeper's breath. Pure: seconds and shares, no
 * bones. The random source is passed in, so no two nights are alike and tests can repeat one.
 *
 * Sizes and times keep every move under the R29 bound (about 540 deg/s², 0.15° unexpected at 60 fps): the quickest one is the catch
 * (about 20° in 0.75 s or more, about 210 deg/s²).
 */
export type Rng = () => number;
/** [seconds, value], read with src/mood sampleKeys (monotone cubic, zero speed at both ends and at every turn). */
export type Keys = [number, number][];

export interface Nodding {
  readonly duration: number;
  /** How far down her head is, 0 upright .. 1 the deepest. */
  readonly head: Keys;
  /** Her lids over what they are: 1 shut .. 0 as they are .. -1 wide open (the catch). */
  readonly lids: Keys;
  /** Which side she tips toward. */
  readonly side: 1 | -1;
}

/**
 * Nodding off: each dip goes lower than the one before, each catch comes back less far, until (standing, `over` false) the last one brings
 * her up with a blink, or (`over`: seated, about to lie down) the last one is not caught at all and stays down.
 */
export function noddingOff(dips: number, seconds: number | null, over: boolean, rng: Rng): Nodding {
  const n = Math.max(1, Math.round(dips)), head: Keys = [[0, 0]], lids: Keys = [[0, 0]];
  const raw: { droop: number; hold: number; up: number; rest: number }[] = [];
  for (let i = 0; i < n; i++) raw.push({ droop: 1.5 + 0.9 * rng(), hold: 0.25 + 0.45 * rng(), up: 0.75 + 0.2 * rng(), rest: 0.35 + 0.9 * rng() });
  const total = raw.reduce((s, d, i) => s + d.droop + (i === n - 1 && over ? 0 : d.hold + d.up + d.rest), 0);
  // Stretched to the time there is, never squeezed under its own pace (too quick a droop is a drop).
  const pace = seconds && seconds > total ? Math.min(1.5, seconds / total) : 1;
  let t = 0;
  for (let i = 0; i < n; i++) {
    const d = raw[i], last = i === n - 1, low = n === 1 ? 1 : 0.55 + 0.45 * i / (n - 1), back = last ? 0 : 0.10 + 0.22 * (i + 1) / n;
    head.push([t + d.droop * pace * 0.55, head[head.length - 1][1] + (low - head[head.length - 1][1]) * 0.4]);
    lids.push([t + d.droop * pace * 0.6, 0.55 + 0.25 * i / n]);
    t += d.droop * pace;
    head.push([t, low]); lids.push([t, 0.92]);
    if (last && over) break;
    t += d.hold; head.push([t, low]); lids.push([t, 0.92]);
    const from = t; t += d.up;
    head.push([t, last ? -0.07 : back]); lids.push([from + d.up * 0.7, last ? -0.85 : -0.55]);
    lids.push([t + 0.15, last ? -0.7 : -0.3]);
    const pause = d.rest * pace;
    if (last) { // up again, blinking it away
      head.push([t + 0.9, 0]); lids.push([t + 0.5, 0.9]); lids.push([t + 0.75, -0.3]); lids.push([t + 1.1, 0.75]); lids.push([t + 1.7, 0]);
      t += 1.9; head.push([t, 0]); lids.push([t, 0]);
    } else { t += pause; head.push([t, back + 0.03]); lids.push([t + 0.0, 0.25]); }
  }
  return { duration: t, head, lids, side: rng() < 0.5 ? 1 : -1 };
}

/** One shift while she gets comfortable: where her hips, chest, knees, head and hands end up (shares of a full shift, signed). */
export interface Shift { readonly at: number; readonly seconds: number; readonly hips: number; readonly chest: number; readonly knees: number; readonly headYaw: number; readonly headRoll: number; readonly shoulders: number; readonly hand: number }
/** Finding a comfortable way to lie: a few shifts, each smaller than the one before, the first a big one, the last a small nestle of the head. */
export function gettingComfortable(count: number, size: number, rng: Rng): { shifts: Shift[]; seconds: number } {
  const n = Math.max(1, Math.round(count)), shifts: Shift[] = [];
  let t = 0.35 + 0.4 * rng(), sign = rng() < 0.5 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const big = size * 0.72 ** i, last = i === n - 1, seconds = 1.5 + 0.7 * rng(), v = () => 0.75 + 0.5 * rng();
    shifts.push({ at: t, seconds, hips: last ? 0.25 * size * sign : sign * big * v(), chest: last ? 0.2 * size * sign : -sign * big * 0.7 * v(), knees: (last ? 0.55 : 0.6 + 0.5 * rng()) * Math.min(size, 1.3),
      headYaw: (last ? 0.45 : 1) * -sign * big * v(), headRoll: (last ? 0.5 : 0.8) * sign * big * v(), shoulders: last ? 0.8 : -0.5 * big * v(), hand: last ? 0.7 * size : big * v() });
    t += seconds + 0.5 + 1.1 * rng(); sign = -sign;
  }
  return { shifts, seconds: t };
}

/**
 * Her breath, -1 out .. 1 in, along one breath (`phase` 0..1). `deep` 0: the plain sine the sleep body always had, 1: a sleeper's: in for
 * about 38 % of it, out slower for 45 %, then a little rest. Every turn is at zero speed.
 */
export function breathShape(phase: number, deep: number): number {
  const p = ((phase % 1) + 1) % 1, plain = Math.sin(p * Math.PI * 2);
  if (!(deep > 0)) return plain;
  const x = (p + 0.25) % 1; // both start their in-breath at the sine's low point
  const long = x < 0.38 ? -Math.cos(Math.PI * x / 0.38) : x < 0.83 ? Math.cos(Math.PI * (x - 0.38) / 0.45) : -1;
  return plain + (long - plain) * Math.min(1, deep);
}

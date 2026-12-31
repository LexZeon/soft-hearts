/**
 * 2026-12-22: the few things her players use of an AudioContext, done by the page itself, so that a line can be played where no AudioContext can be made
 * (./stand-in.ts says why): buffers, sources with a start, a stop and an offset, gains with straight ramps, a clock. `render()` gives the next samples.
 *
 * Its clock (`currentTime`) is the place being written, a little ahead of what is heard; `outputLatency` and `getOutputTimestamp()` say by how much, which
 * is how the players know a real output's delay too. Sources go through one gain to the destination (the players' own shape; nothing deeper is needed).
 */
interface Point { at: number; value: number; ramp: boolean }

class SmallParam {
  private points: Point[] = [];
  private base = 1;
  constructor(private readonly clock: () => number) {}
  get value(): number { return this.valueAt(this.clock()); }
  set value(value: number) { this.points = []; this.base = value; }
  setValueAtTime(value: number, at: number) { this.add({ at, value, ramp: false }); return this; }
  linearRampToValueAtTime(value: number, at: number) { this.add({ at, value, ramp: true }); return this; }
  cancelScheduledValues(from: number) { this.points = this.points.filter(point => point.at < from); return this; }
  valueAt(time: number): number {
    let last: Point = { at: -Infinity, value: this.base, ramp: false };
    for (const point of this.points) {
      if (point.at > time) return point.ramp && last.at > -Infinity ? last.value + (point.value - last.value) * (time - last.at) / (point.at - last.at) : last.value;
      last = point;
    }
    return last.value;
  }
  private add(point: Point): void { const after = this.points.findIndex(other => other.at > point.at); if (after < 0) this.points.push(point); else this.points.splice(after, 0, point); }
}

interface SmallBuffer { readonly duration: number; readonly length: number; readonly sampleRate: number; getChannelData(channel: number): Float32Array }
class SmallGain {
  readonly gain: SmallParam;
  constructor(clock: () => number) { this.gain = new SmallParam(clock); }
  connect(): void {} disconnect(): void {}
}
class SmallSource {
  buffer: SmallBuffer | null = null;
  onended: (() => void) | null = null;
  through: SmallGain | null = null;
  from = Infinity; until = Infinity; offset = 0; over = false;
  constructor(private readonly playing: Set<SmallSource>, private readonly clock: () => number) {}
  connect(to: unknown): void { if (to instanceof SmallGain) this.through = to; }
  disconnect(): void {}
  start(at = 0, offset = 0): void { this.from = Math.max(at, this.clock()); this.offset = offset; this.until = Math.min(this.until, this.from + Math.max(0, (this.buffer?.duration ?? 0) - offset)); this.playing.add(this); }
  stop(at = 0): void { this.until = Math.min(this.until, Math.max(at, this.clock())); }
}

export class SmallContext {
  readonly state = 'running';
  readonly baseLatency = 0;
  readonly destination = {};
  private readonly playing = new Set<SmallSource>();
  private written = 0;
  /** `heard`: seconds of this sound that have come out; `now`: the page's clock (ms). */
  constructor(readonly sampleRate: number, private readonly heard: () => number, private readonly now: () => number) {}

  get currentTime(): number { return this.written / this.sampleRate; }
  get outputLatency(): number { return Math.max(0, this.currentTime - this.heard()); }
  getOutputTimestamp(): { contextTime: number; performanceTime: number } { return { contextTime: Math.min(this.currentTime, this.heard()), performanceTime: this.now() }; }
  createGain(): SmallGain { return new SmallGain(() => this.currentTime); }
  createBufferSource(): SmallSource { return new SmallSource(this.playing, () => this.currentTime); }
  createBuffer(_channels: number, length: number, sampleRate: number): SmallBuffer { const data = new Float32Array(length); return { duration: length / sampleRate, length, sampleRate, getChannelData: () => data }; }

  /** The next `count` samples of everything that plays (silence when nothing does). */
  render(count: number): Float32Array {
    const out = new Float32Array(count), begin = this.currentTime, end = begin + count / this.sampleRate;
    for (const source of this.playing) {
      const data = source.buffer?.getChannelData(0);
      if (!data || source.from >= end || source.until <= begin) continue;
      const rate = source.buffer!.sampleRate, gain = source.through?.gain;
      const first = Math.max(0, Math.ceil((source.from - begin) * this.sampleRate)), last = Math.min(count, Math.ceil((source.until - begin) * this.sampleRate));
      for (let i = first; i < last; i++) {
        const time = begin + i / this.sampleRate, place = (time - source.from + source.offset) * rate, k = Math.floor(place), x = place - k;
        // A curve through four neighbours (Catmull-Rom): the cloud voices bring 24 kHz, and a straight line between samples would sound dull and grainy.
        const b = data[k] ?? 0, a = data[k - 1] ?? b, c = data[k + 1] ?? 0, d = data[k + 2] ?? c;
        out[i] += (b + 0.5 * x * (c - a + x * (2 * a - 5 * b + 4 * c - d + x * (3 * (b - c) + d - a)))) * (gain ? gain.valueAt(time) : 1);
      }
    }
    this.written += count;
    return out;
  }

  /** Tells the sources whose last sample has been heard that they ended. */
  settle(): void {
    const heard = this.heard();
    for (const source of [...this.playing]) if (source.until <= heard && !source.over) { source.over = true; this.playing.delete(source); source.onended?.(); }
  }
  /** Nothing of what was started goes on. */
  clear(): void { this.playing.clear(); }
  /** Where the last sound that was started ends (this clock). */
  get until(): number { let last = 0; for (const source of this.playing) if (source.until > last) last = source.until; return last; }
  /** Something of it is still to be heard. */
  get busy(): boolean { return this.playing.size > 0; }
}

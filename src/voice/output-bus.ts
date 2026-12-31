/**
 * I-177 batch 2 (plan item 4 "先侧耳听，再判断"): one gain stage in front of the window's output, so her voice can be made quieter and
 * louder again without touching any player. Her cloud reading (./EmotionalVoice.ts) connects to `input(context)` instead of the
 * destination; the I-150 wake tone does not (it must keep the output awake whatever the volume).
 *
 * `set(level, ms)` moves the level along a smoothstep curve (an eased start and an eased end, like a key-framed transition: the speed is
 * continuous, never a jump; user's motion rule, R29). A new target taken mid-way starts from where the curve is at that moment. The level
 * only ever scales the sound; nothing here stops, cuts or mutes a player (the duck alone never stops her: src/voice/voice-call/call-duck.ts).
 * Pure scheduling over an AudioParam; tests use a fake one.
 *
 * 2026-12-14: two things were added here. (1) The level is CHECKED against the real AudioParam
 * after every move (settle): the bookkeeping here says 1, the node must say 1 too; if the browser refused an automation or the node
 * kept another value, the level is put back hard (and counted in `healed`). In Electron's Chromium a clash did not happen in 40 random
 * offline sequences or 25 realtime ones (docs/claude/2026-12-14-call-volume.md), so this is the net under the net; the first release of a
 * duck is CallDuck's (src/voice/voice-call/call-duck.ts). (2) After the duck stage comes a soft limiter (./loudness/limiter.ts) so her
 * voice, leveled up to a full-scale target (./loudness/follower.ts), never clips at 100%.
 */
import { createLimiter, type Limiter } from './loudness/limiter';

export interface BusClock { currentTime: number }
interface Ramp { from: number; to: number; at: number; seconds: number }

/** The eased curve's value at progress x in [0, 1]. */
export const smoothstep = (x: number): number => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

export interface BusTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
const SETTLE_TRIES = 20;

export class OutputBus {
  private context: AudioContext | null = null;
  private node: GainNode | null = null;
  private limiter: Limiter | null = null;
  private ramp: Ramp = { from: 1, to: 1, at: 0, seconds: 0 };
  private settleTimer: unknown = null;
  /** Times the node was found away from the level this bus meant and was put back (should stay 0). */
  healed = 0;
  constructor(private readonly timers: BusTimers = { set: (callback, ms) => { const handle = setTimeout(callback, ms); (handle as { unref?: () => void }).unref?.(); return handle; }, clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }) {}

  /** The level at context time `t` (seconds) on the curve set last. */
  levelAt(t: number): number {
    const r = this.ramp;
    if (!(r.seconds > 0) || t >= r.at + r.seconds) return r.to;
    if (t <= r.at) return r.from;
    return r.from + (r.to - r.from) * smoothstep((t - r.at) / r.seconds);
  }
  /** Her voice goes through the soft limiter on this context. */
  get limited(): boolean { return this.limiter !== null && this.node !== null; }
  /** Where the level is going (1 = her normal volume). */
  get target(): number { return this.ramp.to; }

  /** The node her voice connects to on `context` (made once per context, at the current level). Falls back to the destination. */
  input(context: AudioContext): AudioNode {
    if (this.context === context && this.node) return this.node;
    this.detach();
    try {
      const node = context.createGain();
      const level = this.ramp.to; // a new context starts where the level was going
      node.gain.value = level;
      const limiter = createLimiter(context);
      if (limiter) { node.connect(limiter.input); limiter.output.connect(context.destination); } else node.connect(context.destination);
      this.context = context; this.node = node; this.limiter = limiter;
      this.ramp = { from: level, to: level, at: context.currentTime, seconds: 0 };
      return node;
    } catch { return context.destination; }
  }

  /** Move to `level` (0..1) over `ms`, eased. Without a context yet, only the level is remembered. */
  set(level: number, ms: number): void {
    const to = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 1));
    const context = this.context, node = this.node;
    const now = context ? context.currentTime : 0;
    const from = context ? this.levelAt(now) : this.ramp.to;
    const seconds = Math.max(0, ms) / 1000;
    this.ramp = { from, to, at: now, seconds: context ? seconds : 0 };
    if (!context || !node) return;
    const param = node.gain as Partial<AudioParam> & { value: number };
    this.watch(seconds);
    try {
      param.cancelScheduledValues?.(now);
      if (seconds > 0 && from !== to && typeof param.setValueCurveAtTime === 'function') {
        const steps = Math.max(8, Math.min(256, Math.ceil(seconds * 240)));
        const curve = new Float32Array(steps);
        for (let i = 0; i < steps; i++) curve[i] = from + (to - from) * smoothstep(i / (steps - 1));
        param.setValueCurveAtTime(curve, now, seconds);
        return;
      }
      if (typeof param.setValueAtTime === 'function') { param.setValueAtTime(to, now); return; }
    } catch { /* an automation clash: take the value now */ }
    this.force(param, to, now);
  }

  /** Puts the node at `to` whatever the automation list holds: clear it, set the value at once, and set the plain value as the last resort. */
  private force(param: Partial<AudioParam> & { value: number }, to: number, now: number): void {
    try { param.cancelScheduledValues?.(0); } catch { /* nothing scheduled */ }
    try { param.setValueAtTime?.(to, now); } catch { /* a clash again: the plain value below */ }
    try { param.value = to; } catch { /* the node is gone */ }
  }

  /** A move of `seconds` was just scheduled: check on the node when it should have arrived (and again, a few times, while the clock has not got there). */
  private watch(seconds: number, tries = 0): void {
    if (this.settleTimer !== null) { this.timers.clear(this.settleTimer); this.settleTimer = null; }
    this.settleTimer = this.timers.set(() => { this.settleTimer = null; this.settle(tries); }, Math.round(seconds * 1000) + 80);
  }

  /** The level on the node, when the ramp is over, against the level this bus meant; away by more than 0.02: put back. */
  settle(tries = 0): void {
    const context = this.context, node = this.node;
    if (!context || !node) return;
    const r = this.ramp, end = r.at + r.seconds;
    if (context.state !== 'running' || context.currentTime < end + 0.02) { if (tries < SETTLE_TRIES) this.watch(0.2, tries + 1); return; } // a suspended clock has not got there
    const param = node.gain as Partial<AudioParam> & { value: number };
    let real = NaN;
    try { real = param.value; } catch { /* unreadable */ }
    if (Number.isFinite(real) && Math.abs(real - r.to) <= 0.02) return;
    this.healed++;
    this.force(param, r.to, context.currentTime);
  }

  /** The context went away (replaced or closed): the next input() makes a new node at the remembered level. */
  detach(): void {
    const node = this.node, limiter = this.limiter;
    this.node = null; this.context = null; this.limiter = null;
    if (this.settleTimer !== null) { this.timers.clear(this.settleTimer); this.settleTimer = null; }
    this.ramp = { from: this.ramp.to, to: this.ramp.to, at: 0, seconds: 0 };
    try { node?.disconnect(); } catch { /* gone */ }
    try { limiter?.output.disconnect(); } catch { /* gone */ }
  }
}

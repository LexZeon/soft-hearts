/**
 * 2026-12-01: is the audio device running when her voice should sound?
 *
 * On the user's machine the sound device sometimes needs 10 to 28 seconds to open after it slept (the system log shows the device
 * entering D0 and the stream starting late), while the AudioContext reads "running" with its clock standing still. Her words used to wait
 * for her voice (I-165) and, after the bubble's 10 s limit, all appeared at once. This watches the one thing that tells the two cases
 * apart: does the context clock move?
 *
 * One watch per reply that is read aloud with a cloud voice: `begin(replyId)` when the reading is asked for, `end(replyId)` when her first
 * sound is heard (or the reading is over). It samples the clock every POLL_MS (a context time that goes up, state "running"):
 *  - the first moment the clock is seen going is the device wait (`deviceMs`, a lower bound with POLL_MS resolution; 0 when it was going
 *    already: the hot case, where this does nothing else);
 *  - DEVICE_STUCK_MS after `begin` with the clock still standing, `onStuck(replyId)` fires once: her bubble stops waiting for the voice
 *    (shared/voice/bubble-follow/follow.ts `slow`). The voice itself is untouched and sounds when the device is ready.
 *  - LATE_VOICE_LIMIT_MS after `begin` with the clock still standing, `onAsleep(id)` fires once and the watch is over (2026-12-22,
 *    docs/claude/2026-12-22-sound-device-wait.md): the line is not read any more. One rule for all she says: the newest line is read from its
 *    beginning as soon as the device wakes, unless its words have been on the screen for that long; then only the words stay, with that reason.
 * Numbers only; never audio, never text.
 * Pure: the clock, the timers and the probe are injected (tests drive it with a fake clock and a fake context).
 */
import { DEVICE_STUCK_MS, LATE_VOICE_LIMIT_MS } from './output-wake/knobs';

/** What the watch reads of the window's audio context. */
export interface ClockProbe { readonly running: boolean; readonly time: number }
/** What the record of the reply's first sentence says about the device and the words (closed words and a number). */
export interface DeviceNote {
  /** Milliseconds from the reading being asked to the context clock being seen going (a lower bound, POLL_MS resolution); null when never seen. */
  readonly deviceMs: number | null;
  /** Did her words go first? 'device': the device did not run in time; 'synth': the voice was overdue though the device ran; 'none': her words followed her voice. */
  readonly textFirst: 'none' | 'device' | 'synth';
}
export interface DeviceWatchPorts {
  now(): number;
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** The window's context clock; null when there is no context. */
  probe(): ClockProbe | null;
  /** The device did not run for `replyId` in DEVICE_STUCK_MS. */
  onStuck(replyId: string): void;
  /** The device did not run for `replyId` in LATE_VOICE_LIMIT_MS: too late to read it. */
  onAsleep?(replyId: string): void;
  stuckMs?: number;
  asleepMs?: number;
  /** After this long without a first sound the voice counts as overdue ('synth' when the device ran): the bubble's first-sentence limit. */
  overdueMs?: number;
}

export const DEVICE_WATCH_POLL_MS = 100;
/** The clock must have gone up by this many seconds between two samples to count as running (a healthy clock goes up by about POLL_MS). */
const MOVED_S = 0.02;

interface Watching { id: string; began: number; prev: number | null; prevAt: number; stuck: boolean; deviceMs: number | null; timer: unknown }

export class DeviceClockWatch {
  private watching: Watching | null = null;
  private last: { id: string; note: DeviceNote } | null = null;
  constructor(private readonly ports: DeviceWatchPorts) {}

  /** The reading of reply `id` was asked for: watch the device until its first sound. Asking again for the same reply changes nothing. */
  begin(id: string): void {
    if (typeof id !== 'string' || !id || this.watching?.id === id || this.last?.id === id) return;
    this.cancel();
    const now = this.ports.now(), probe = this.sample();
    this.last = null;
    this.watching = { id, began: now, prev: probe?.time ?? null, prevAt: now, stuck: false, deviceMs: null, timer: null };
    // Already running? The first poll decides; nothing is assumed here.
    this.schedule(this.watching);
  }

  /** Her first sound was heard, or the reading is over: the note of this reply is final. */
  end(id?: string): void {
    const w = this.watching;
    if (!w || (id !== undefined && w.id !== id)) return;
    this.finish(w);
  }

  /** The note of reply `id` (final once `end` ran): for the record of its first sentence; null for a reply that was not watched. */
  note(id: string | undefined): DeviceNote | null {
    const w = this.watching;
    if (!id) return null;
    if (w?.id === id) return this.noteOf(w);
    return this.last?.id === id ? this.last.note : null;
  }

  private noteOf(w: Watching): DeviceNote {
    const overdue = this.ports.now() - w.began >= (this.ports.overdueMs ?? 5_000);
    return { deviceMs: w.deviceMs, textFirst: w.stuck ? 'device' : overdue ? 'synth' : 'none' };
  }

  private finish(w: Watching): void {
    this.last = { id: w.id, note: this.noteOf(w) };
    this.cancel();
  }

  private cancel(): void {
    const w = this.watching;
    this.watching = null;
    if (w?.timer !== null && w?.timer !== undefined) this.ports.timers.clear(w.timer);
  }

  private sample(): ClockProbe | null {
    try { const probe = this.ports.probe(); return probe && Number.isFinite(probe.time) ? probe : null; } catch { return null; }
  }

  private schedule(w: Watching): void {
    w.timer = this.ports.timers.set(() => { w.timer = null; if (this.watching === w) this.poll(w); }, DEVICE_WATCH_POLL_MS);
  }

  private poll(w: Watching): void {
    const now = this.ports.now(), probe = this.sample();
    if (probe && probe.running && w.prev !== null && probe.time > w.prev + MOVED_S) {
      // The clock goes: the device is open. The wait ended somewhere since the last sample that saw it standing.
      w.deviceMs = Math.max(0, Math.round(w.prevAt - w.began));
      return; // sampling stops here; the first sound (or the end of the reply) finishes the watch
    }
    w.prev = probe?.time ?? w.prev; w.prevAt = now;
    const stuckMs = this.ports.stuckMs ?? DEVICE_STUCK_MS;
    if (!w.stuck && now - w.began >= stuckMs) {
      w.stuck = true;
      try { this.ports.onStuck(w.id); } catch { /* presentation only */ }
    }
    this.keep(w, now);
  }

  /** Keep sampling until the clock is seen going, or it is too late for this line. */
  private keep(w: Watching, now: number): void {
    if (now - w.began < (this.ports.asleepMs ?? LATE_VOICE_LIMIT_MS)) { this.schedule(w); return; }
    this.finish(w); // before the word goes out: the record of the reading that ends now asks for its note
    try { this.ports.onAsleep?.(w.id); } catch { /* the words stand either way */ }
  }
}

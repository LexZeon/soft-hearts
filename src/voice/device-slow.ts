/**
 * 2026-12-01: the window's side of "the sound device may be slow to open", one object for
 * src/wiring/voice-wiring.ts: the device watch of each cloud-read reply (./device-watch.ts), the typing wake (./typing-wake.ts) and the
 * numbers the first sentence's record carries. The wiring only connects ports; nothing here touches the DOM, audio or the host.
 */
import { DeviceClockWatch, type ClockProbe } from './device-watch';
import { TypingWake } from './typing-wake';
import type { SpeechDiagnosticRecord } from '../../shared/voice/speech-diagnostics';

export interface DeviceSlowPorts {
  now(): number;
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  probe(): ClockProbe | null;
  /** This window reads aloud with a cloud voice now (the free system voice does not use the window's audio device). */
  cloud(): boolean;
  /** The device did not run for `replyId`: tell her bubbles (this window, the other one, full-screen Unbound). */
  slow(replyId: string): void;
  /** Wake the window's audio output (read-aloud on and volume above 0 are checked by the wake itself). */
  wake(): void;
  /** The bubble's first-sentence limit: a voice later than this with a device that ran counts as 'synth'. */
  overdueMs?: number;
}

export class DeviceSlow {
  readonly watch: DeviceClockWatch;
  readonly typing: TypingWake;
  constructor(private readonly ports: DeviceSlowPorts) {
    this.watch = new DeviceClockWatch({ now: () => ports.now(), timers: ports.timers, probe: () => ports.probe(), onStuck: id => ports.slow(id), overdueMs: ports.overdueMs });
    this.typing = new TypingWake({ now: () => ports.now(), wake: () => ports.wake() });
  }

  /** The reading of reply `id` was asked for (a cloud playback opened for it). */
  asked(replyId: string): void { let cloud = false; try { cloud = this.ports.cloud(); } catch { cloud = false; } if (cloud) this.watch.begin(replyId); }

  /** A sentence of reply `id` became audible: the device is open, the watch is over. */
  heard(fact: { replyId: string; phase: string }): void { if (fact.phase === 'start') this.watch.end(fact.replyId); }

  /** The reading of `id` ended or was cancelled before any sound. */
  over(replyId: string): void { this.watch.end(replyId); }

  /** A key was pressed (or a composition began) in this window's chat box. */
  typed(): void { this.typing.noticed(); }

  /** The first sentence of a reply carries the device watch's numbers (closed words and a number); anything else is returned as it is. */
  annotate(record: SpeechDiagnosticRecord, replyId?: string): SpeechDiagnosticRecord {
    if (record.kind !== 'reply' || (record.segmentIndex !== null && record.segmentIndex !== 0)) return record;
    try {
      const note = this.watch.note(replyId);
      return note ? { ...record, ...(note.deviceMs === null ? {} : { deviceMs: note.deviceMs }), textFirst: note.textFirst } : record;
    } catch { return record; }
  }
}

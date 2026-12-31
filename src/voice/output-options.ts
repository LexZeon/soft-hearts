/** What ./audio-output.ts is given, and one start of its device as its waiters see it (moved out 2026-12-24, unchanged). Types only. */
import type { MediaWake } from './media-wake';
import type { AudioOutputTimers, AudioOutputVisibility } from './output-parts';
import type { OutputSinkOptions } from './output-sink';
import type { WakeSignal, WakeTiming } from './output-wake/wake';
import type { StandIn } from './stand-in/stand-in';

export interface SharedAudioOutputOptions {
  /** `sinkId`: the output it opens on ('' = the system default). */
  createContext?(sinkId: string): AudioContext;
  now?(): number;
  /** Idle time before a warm context is suspended. 0 closes it as soon as it is idle (private per-player contexts only). */
  idleMs?: number;
  timers?: AudioOutputTimers;
  /** Longest wait for the device to run, from the first attempt, before this start is given up (retries included). */
  startTimeoutMs?: number;
  /** Omitted: `document` when there is one. null: no visibility handling. */
  visibility?: AudioOutputVisibility | null;
  /**
   * I-150 wake before speech (./output-wake/wake.ts). Omitted: on for a shared output (idleMs above 0), off for a private one.
   * false: off. An object: on, with its own tone starter or timing (tests).
   */
  wake?: false | (Partial<WakeTiming> & { start?(context: AudioContext): WakeSignal | null });
  /** I-177 batch 2: which output device the context plays on (./output-sink.ts). Omitted: the system default, never switched. */
  sink?: OutputSinkOptions;
  /** 2026-12-01: the inaudible media element (./media-wake.ts). Omitted: on for a shared output where the shell can play one; null: off (tests). */
  media?: MediaWake | null;
  /** 2026-12-22: her voice, a cue or a wake used the output (./output-hold/hold.ts looks again). */
  used?(): void;
  /** 2026-12-22: plays her lines while the first output is still opening (./stand-in/stand-in.ts). Omitted: she waits. */
  standIn?: StandIn;
  /** The output ('' = the system default) is known to be slow to open: after a silence its stream is closed although the context says 'running'. */
  slow?(id: string): boolean;
  /** 2026-12-22: how long an output ('' = the system default) took to open (./output-hold/output-pace.ts). */
  opened?(id: string, ms: number): void;
}
/** One device start as its waiters see it; it may take several attempts on the same context (window shown, refused resume). */
export interface PendingStart {
  readonly promise: Promise<AudioContext>;
  resolve(context: AudioContext): void;
  reject(error: Error): void;
  readonly began: number;
  /** When this start is given up: the first attempt plus the budget, plus any time spent building a context. */
  deadline: number;
  context: AudioContext | null;
  attempt: number;
  timer: unknown;
  /** This start built a context already: it never builds a second one (a browser closing every new context cannot loop). */
  built: boolean;
  /** Waiting for a device to wake before a build (./media-wake.ts), or for a recovery (./output-recovery.ts); attempts do nothing meanwhile, and the budget does not run. */
  gated?: boolean;
  /** The devices were woken (or could not be) for this start's build, and the output it opens on. */
  woken?: boolean;
  at?: string;
  /** The context whose own resting device this start asked for (once). Not `woken`: if that context goes, the next one's build is still woken for. */
  resting?: AudioContext;
  /** The window was hidden at some point while the current attempt waited. */
  hidden: boolean;
}

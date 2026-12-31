/**
 * Parts of ./audio-output.ts: what a holder gets (the lease), its time limits, timers, the page's visibility, a quiet close (moved out 2026-12-22, unchanged).
 *
 * Codex T-207 round 6 (2026-11-04): the bound is one budget for the whole wait, counted from its first attempt; showing
 * the window retries inside it and never extends it (hidden, shown at 9 s, toggled again at 18 s used to wait 28 s). And
 * an idle suspend still in flight is never handed out as "running": a request that arrives meanwhile waits for it and
 * resumes the device (inside the same budget), so a late suspend cannot leave a reading silent and pending forever.
 *
 * 2026-11-05: on the user's machine `new AudioContext()` blocks the
 * window's main thread for a random 0.1–15 s (she stops moving), while `resume()` of an existing context is asynchronous
 * and does not stall frames even after minutes suspended. So the context is built at most once per window: early, at a
 * moment the window chooses (`warm()`), and kept for the window's life. Idle suspends it; every later start resumes the
 * same context. A start that is slow, fails, or is overtaken by the window being shown again asks the same context again
 * (within the same budget); it never closes it to build another. Building is not waiting for the device, so a build that
 * happens inside a start does not use up that start's budget (a 12 s build used to fail the start, close the context and
 * rebuild it on the next reading: a freeze every time). Only a context the browser closed or broke is replaced: a
 * `closed` state this owner did not cause, an `error` event, or AUDIO_OUTPUT_BROKEN_AFTER_FAILURES starts in a row that
 * used their whole budget with the window visible (resume measured ~0.1 s; a context that cannot start in 10 s twice is
 * wedged, and keeping it would leave her mute for the rest of the run). The replacement is built while nothing plays or
 * waits (the stall lands off the speaking moment), or by the next start when that start finds no usable context.
 */
export interface AudioOutputTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
/** Page visibility as this output needs it (the default reads `document`). */
export interface AudioOutputVisibility {
  hidden(): boolean;
  /** `listener` runs on every visibility change; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}
/** Housekeeping timers never keep a process alive on their own (browser timers are plain numbers). */
export const defaultAudioTimers: AudioOutputTimers = {
  set: (callback, ms) => { const handle = setTimeout(callback, ms); (handle as { unref?: () => void }).unref?.(); return handle; },
  clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function documentVisibility(): AudioOutputVisibility | null {
  const doc = (globalThis as { document?: Partial<Document> }).document;
  if (!doc || typeof doc.addEventListener !== 'function' || typeof doc.removeEventListener !== 'function') return null;
  return {
    hidden: () => doc.visibilityState === 'hidden' || doc.hidden === true,
    subscribe: listener => {
      doc.addEventListener!('visibilitychange', listener);
      return () => doc.removeEventListener!('visibilitychange', listener);
    },
  };
}

export function quietClose(context: AudioContext): void {
  try { if (context.state !== 'closed') void Promise.resolve(context.close()).catch(() => {}); } catch { /* Already gone. */ }
}
export interface AudioOutputLease {
  readonly context: AudioContext;
  /** Milliseconds this acquisition waited for the device (0 when already running). */
  readonly startMs: number;
  /** I-177 batch 2: where her voice connects (the duck stage, ./output-bus.ts); the destination itself when there is none. */
  readonly destination?: AudioNode;
  /** 2026-12-14: that destination ends in the soft limiter (src/voice/loudness/limiter.ts), so a leveled voice may go past full scale before it. */
  readonly limited?: boolean;
  /**
   * 2026-12-21, set by the holder: the device under it failed. 'held': the clock stands, nothing sounds. Then either 'back' (the same context goes on)
   * or 'lost' (it never will: release this lease, take a new one and go on there).
   */
  interrupted?: (how: OutputInterruption) => void;
  release(): void;
}
export type OutputInterruption = 'held' | 'back' | 'lost';

/**
 * 2026-11-06: on the user's machine a resume after the idle suspend took 4.3 s and 7.0 s in the
 * middle of a conversation (dev/speech-events: device start between replies 3–4 minutes apart), on top of synthesis. So a
 * conversation's ordinary pauses keep the device running; it is suspended only after 10 quiet minutes.
 */
export const AUDIO_OUTPUT_IDLE_MS = 600_000;
/**
 * Above the slowest device start this player is built to wait for (R02 measures and shows
 * starts of up to ~8 s), far below the 84 s a stuck start kept a reply silent (2026-11-04).
 * Building the context is not part of it (2026-11-05).
 */
export const AUDIO_OUTPUT_START_TIMEOUT_MS = 10_000;
/** Starts in a row that used their whole budget with the window visible before the context counts as broken. */
export const AUDIO_OUTPUT_BROKEN_AFTER_FAILURES = 2;
/** A resume() that was refused (not merely slow) is asked again after this long, within the same budget. */
export const AUDIO_OUTPUT_RETRY_MS = 500;
/**
 * 2026-12-01: a context that took this long to build (Chromium's output device authorization times out at 10 s) is suspected to be silent;
 * it is rebuilt once per window, only when nothing plays or waits.
 */
export const AUDIO_CONTEXT_MUTE_BUILD_MS = 9_500;
/** At most this many replacements per window (a rebuild can itself take 13 s); after that the current context stays and one console line says so. */
export const AUDIO_CONTEXT_MUTE_MAX_REBUILDS = 2;
/** A replacement waits at least this long after the build it replaces (measured 2026-12-01: a rebuild 8 s after stalled the window 13 s again). */
export const AUDIO_CONTEXT_MUTE_GAP_MS = 30_000;
/**
 * 2026-12-21: how long a reading waits for her voice to move to another device (awake: about 0.1–0.5 s). A sleeping device takes 13 s and more: she speaks
 * where she can be heard now and moves when it is up (in the middle of a sentence if need be, 10–30 ms). Only when the device she is on is gone is the longer wait used.
 */
export const SINK_GRACE_MS = 700;
export const SINK_STRANDED_MS = 20_000;
/** The User Timing measure each real context build leaves (name only, no content), for probes and the performance panel. */
export const AUDIO_CONTEXT_BUILD_MEASURE = 'soft-hearts:audio-context-build';

/** The clock of what is leaving the sound device. Moved out of EmotionalVoice.ts unchanged (2026-12-21) to keep that file from growing. */

/**
 * Reported output latency is trusted up to this much (Bluetooth is ~0.2–0.3 s).
 * A bogus multi-second report must not hold the mouth closed while sound plays;
 * the raw values are recorded in the R02 diagnostics instead.
 */
export const MAX_OUTPUT_LAG_S = 0.5;

/**
 * Output clock: the context time currently leaving the device and its performance time (`now`: this moment on that clock).
 * `estimated` when it is not the device's own output timestamp (missing, or its lag capped).
 */
export function outputClock(context: AudioContext, now: number): { contextTime: number; performanceTime: number; estimated: boolean } {
  const render = context.currentTime, stamp = outputStamp(context);
  // A stalled device stops `currentTime` too, so the cap below never opens the mouth for silence.
  if (stamp && render - stamp.contextTime <= MAX_OUTPUT_LAG_S) return { ...stamp, estimated: false };
  if (stamp) return { contextTime: render - MAX_OUTPUT_LAG_S, performanceTime: now, estimated: true };
  const reported = (context.outputLatency || 0) + (context.baseLatency || 0);
  return { contextTime: render - Math.min(MAX_OUTPUT_LAG_S, Math.max(0, reported)), performanceTime: now, estimated: true };
}

/** How much later than written her sound leaves the device, as it reports it (ms; 0: it does not say), trusted as far as above. */
export function outputDelayMs(context: Pick<AudioContext, 'baseLatency' | 'outputLatency'>): number {
  const reported = (context.outputLatency || 0) + (context.baseLatency || 0);
  return Number.isFinite(reported) ? Math.min(MAX_OUTPUT_LAG_S, Math.max(0, reported)) * 1000 : 0;
}

export function outputStamp(context: AudioContext): { contextTime: number; performanceTime: number } | null {
  const stamp = typeof context.getOutputTimestamp === "function" ? context.getOutputTimestamp() : undefined;
  return stamp && Number.isFinite(stamp.contextTime) && Number.isFinite(stamp.performanceTime) && stamp.contextTime! > 0 && stamp.performanceTime! > 0
    ? { contextTime: stamp.contextTime!, performanceTime: stamp.performanceTime! } : null;
}

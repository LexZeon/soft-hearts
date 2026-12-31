/**
 * The microphone's sound, read so that a busy window loses none of it (I-298: her new model being built holds the window for a second or
 * more; a ScriptProcessor's blocks from that time are gone, and with them what the user said). The browser keeps the track's frames
 * (`BUFFER_FRAMES`, at most about fifteen seconds) until the window reads them; they come in order, in the blocks MediaInput has always had.
 * Same track, same consent: stopping drops everything not read yet. Null when the browser has no such reader (then the ScriptProcessor).
 */
interface Frame { numberOfFrames: number; sampleRate: number; timestamp: number; duration?: number | null; copyTo(to: Float32Array, options: { planeIndex: number; format: string }): void; close(): void }
interface Reader { read(): Promise<{ done: boolean; value?: Frame }>; cancel(): Promise<void> }
type Processor = new (options: { track: MediaStreamTrack; maxBufferSize: number }) => { readable: { getReader(): Reader } };

export const MIC_BLOCK = 4096;
const BUFFER_FRAMES = 1500;
/** Caught up: for this long no frame came sooner after it was made than the ones before it. */
const CLOCK_KNOWN_MS = 50;

/**
 * What of one block of sound (it ended at `endedAt`) was made from `since` on; null when nothing was. Sound can reach the window long
 * after it was made, so what it counts for is asked of its own time, not of the moment it arrives.
 */
export function soundSince(samples: Float32Array, rate: number, endedAt: number, since: number): Float32Array | null {
  const early = Math.ceil((since - endedAt) / 1000 * rate) + samples.length;
  return !(early > 0) ? samples : samples.length - early < rate / 100 ? null : samples.subarray(early);
}

/** `deliver`: one block, its rate and when its sound ended (performance.now() time). `failed`: the reader gave up; nothing more comes. */
export function readMicrophone(track: MediaStreamTrack | undefined, deliver: (samples: Float32Array, rate: number, endedAt: number) => void, failed: () => void): (() => void) | null {
  const Processor = (globalThis as { MediaStreamTrackProcessor?: Processor }).MediaStreamTrackProcessor;
  if (!Processor || !track) return null;
  let reader: Reader;
  try { reader = new Processor({ track, maxBufferSize: BUFFER_FRAMES }).readable.getReader(); } catch { return null; }
  // Until the window has caught up once it cannot tell when anything was made (its very first frames may already come late): held so long.
  let early: { samples: Float32Array; rate: number; end: number }[] | null = [], timer: ReturnType<typeof setTimeout> | undefined;
  const known = () => { const held = early ?? []; early = null; for (const one of held) if (live) deliver(one.samples, one.rate, behind + one.end); };
  let live = true, block = new Float32Array(MIC_BLOCK), filled = 0, rate = 0, behind = Infinity;
  const take = (frame: Frame) => {
    const samples = new Float32Array(frame.numberOfFrames);
    frame.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
    if (frame.sampleRate !== rate) { rate = frame.sampleRate; filled = 0; }
    const from = frame.timestamp / 1000; // ms on the track's clock; the smallest delay seen places it on the window's
    const delay = performance.now() - (from + samples.length / rate * 1000);
    if (early && delay < behind - 5) { clearTimeout(timer); timer = setTimeout(known, CLOCK_KNOWN_MS); }
    behind = Math.min(behind, delay);
    for (let at = 0; at < samples.length && live;) {
      const count = Math.min(samples.length - at, MIC_BLOCK - filled);
      block.set(samples.subarray(at, at + count), filled); filled += count; at += count;
      if (filled === MIC_BLOCK) { const full = block; block = new Float32Array(MIC_BLOCK); filled = 0; const end = from + at / rate * 1000; if (early) early.push({ samples: full, rate, end }); else deliver(full, rate, behind + end); }
    }
  };
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (!value) { if (done) return; continue; }
        try { if (!live) return; take(value); } finally { value.close(); }
      }
    } catch { if (live) { live = false; failed(); } }
  })();
  return () => { live = false; clearTimeout(timer); void reader.cancel().catch(() => {}); };
}

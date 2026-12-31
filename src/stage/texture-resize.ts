/**
 * Shrinking a model's large pictures off the page's own thread (docs/claude/2026-12-29-model-switch.md). Ten 4096 pictures take about a
 * second to shrink on the page's thread; a few workers side by side take about a quarter of that and give the same bytes. Only the kinds
 * of PNG measured to give the same bytes go there; anything else, and any failure, is shrunk on the page as before.
 */
export interface ResizeSize { width: number; height: number }

/** The chunks that leave a picture's colours as they are when a worker decodes it. An unknown one sends the picture the old way. */
const PLAIN_CHUNKS = new Set(['IHDR', 'PLTE', 'sRGB', 'gAMA', 'pHYs', 'tRNS', 'tIME', 'tEXt', 'zTXt', 'iTXt', 'bKGD', 'sBIT']);
const SRGB_GAMMA = 45455;

/** An 8-bit grey, colour or colour-with-alpha PNG with no colour profile, chromaticities or odd gamma. */
export function resizesSameOffThread(bytes: Uint8Array): boolean {
  if (bytes.length < 33 || [137, 80, 78, 71, 13, 10, 26, 10].some((value, at) => bytes[at] !== value)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[24] !== 8 || ![0, 2, 6].includes(bytes[25])) return false;
  for (let at = 8; at + 8 <= bytes.length;) {
    const length = view.getUint32(at), name = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    if (name === 'IDAT') return true;
    if (!PLAIN_CHUNKS.has(name) || (name === 'gAMA' && (at + 12 > bytes.length || view.getUint32(at + 8) !== SRGB_GAMMA))) return false;
    at += 12 + length;
  }
  return false;
}

/** How many at once: each holds one full-size picture while it works. */
const WORKERS = 4;
/** Only a fallback for a worker that neither answers nor fails: then the picture is shrunk on the page. */
export const ANSWER_WITHIN_MS = 5_000;
interface Job { bytes: ArrayBuffer; size: ResizeSize; done(pixels: ImageData | null): void }
export type ResizeWorker = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

/** Workers live only while there are pictures to shrink; nothing of them stays afterwards. */
export class ResizePool {
  private readonly waiting: Job[] = [];
  private readonly busy = new Map<ResizeWorker, Job>();
  private readonly idle: ResizeWorker[] = [];
  constructor(private readonly make: () => ResizeWorker, private readonly limit = WORKERS, private readonly withinMs = ANSWER_WITHIN_MS) {}

  run(bytes: ArrayBuffer, size: ResizeSize): Promise<ImageData | null> {
    return new Promise(done => { this.waiting.push({ bytes, size, done }); this.next(); });
  }

  private next(): void {
    while (this.waiting.length && (this.idle.length || this.busy.size < this.limit)) {
      let worker: ResizeWorker;
      try { worker = this.idle.pop() ?? this.make(); } catch { this.waiting.shift()!.done(null); continue; }
      const job = this.waiting.shift()!;
      this.busy.set(worker, job);
      const end = (pixels: ImageData | null, sound: boolean) => {
        clearTimeout(timer);
        worker.onmessage = worker.onerror = null; // nothing it says later is anybody's answer
        this.busy.delete(worker);
        if (sound) this.idle.push(worker); else worker.terminate();
        job.done(pixels);
        this.next();
      };
      const timer = setTimeout(() => end(null, false), this.withinMs);
      worker.onmessage = (event: MessageEvent) => end(event.data as ImageData | null, true);
      worker.onerror = () => end(null, false);
      try { worker.postMessage({ bytes: job.bytes, width: job.size.width, height: job.size.height }, [job.bytes]); }
      catch { end(null, false); }
    }
    if (!this.waiting.length && !this.busy.size) for (const worker of this.idle.splice(0)) worker.terminate();
  }
}

let pool: ResizePool | null = null;

/**
 * The model's own picture at `url`, shrunk by a worker into a canvas like resizedTextureCanvas's. Null at once: not one for a worker,
 * shrink it now. A promise of null: it could not be done there, shrink it on the page.
 */
export function resizedOffThread(url: string, size: ResizeSize): Promise<HTMLCanvasElement | null> | null {
  return typeof Worker !== 'undefined' && url.startsWith('mmd-asset:') && /\.png$/iu.test(url) ? inWorker(url, size) : null;
}

async function inWorker(url: string, size: ResizeSize): Promise<HTMLCanvasElement | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
    if (!response.ok) return null;
    const bytes = await response.arrayBuffer();
    if (!resizesSameOffThread(new Uint8Array(bytes))) return null;
    pool ??= new ResizePool(() => new Worker(new URL('./texture-resize-worker.ts', import.meta.url), { type: 'module' }));
    const pixels = await pool.run(bytes, size);
    if (!pixels) return null;
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    // In ordinary memory, as resizedTextureCanvas says why (textures.ts).
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.putImageData(pixels, 0, 0);
    return canvas;
  } catch { return null; }
}

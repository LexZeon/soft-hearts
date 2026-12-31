/**
 * The alpha of a hair texture, read once into plain memory ahead of any press (Codex C-520 T-770/T-763; round 5).
 *
 * Why: the press check used to draw the hair's picture into a canvas to look at four pixels. Reading a whole 2048-pixel texture
 * the first time costs 130-190 ms on a bundled model (the picture is decoded and copied), which is what made the first press slow.
 * Now `warmHairAlpha` reads the textures of the hair materials in the background once the model has loaded (decoded off the main
 * thread by createImageBitmap, copied a slice at a time between frames), and a press only looks four texels up in memory.
 * A press that comes before that is done does not read anything: hair that is not known to be opaque lets the press through, as
 * before the check existed. The press never decodes, reads or allocates a picture.
 */
import type { Material, Mesh, Texture, Vector2 } from 'three';
import { ROLE_HAIR, roleOfName } from './deform/parts/roles';

/** One channel of a picture, row 0 at the top (the way the picture is stored). */
export interface AlphaPlane { readonly width: number; readonly height: number; readonly alpha: Uint8Array }
/** The picture's alpha at width x height (row 0 first), or null when it cannot be read. */
export type AlphaReader = (image: unknown, width: number, height: number) => Uint8Array | null | Promise<Uint8Array | null>;

/** A bigger texture is read at this size: its edge texels then count as less opaque, never more (a blur only makes a press pass). */
export const ALPHA_MAX_SIDE = 2048;
/** Rows copied out of the canvas at a time (one slice is a few ms), then the page gets its frames. */
const SLICE_ROWS = 256;
/** What was read, for the guards that check a press does no reading; the longest single slice of main-thread work, for the measurements. */
export const alphaStats = { reads: 0, longestSliceMs: 0 };

const planes = new WeakMap<object, AlphaPlane | null>();
/** How many times a picture's read came back empty: a failure is kept as an answer only after FAILS_KEPT of them (a slow decode is not the end). */
const failures = new WeakMap<object, number>();
const FAILS_KEPT = 3;
/** A picture that is not decoded yet is waited for, a look every LATE_EVERY_MS, this many times, then given up (the press then lets hair through, as before the check). */
const LATE_EVERY_MS = 250, LATE_LOOKS = 120;
const reading = new WeakMap<object, Promise<AlphaPlane | null>>();
let reader: AlphaReader = canvasReader;
/** Tests: another way to read a picture (null: the canvas one). */
export function setAlphaReader(next: AlphaReader | null): void { reader = next ?? canvasReader; }

// A covered window may throttle timers for minutes. Yield a task per slice even then.
// Waiting for an image to decode (readLate) still uses its real delay.
const nextSlice = (): Promise<void> => new Promise(resolve => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); port2.close(); resolve(); };
  port2.postMessage(null);
});
const sliceDone = (since: number): void => { alphaStats.longestSliceMs = Math.max(alphaStats.longestSliceMs, performance.now() - since); };

async function canvasReader(image: unknown, width: number, height: number): Promise<Uint8Array | null> {
  try {
    // Decoded and scaled off the main thread where the browser can; the canvas copy below is then plain pixels.
    const source = typeof createImageBitmap === 'function' ? await createImageBitmap(image as ImageBitmapSource, { resizeWidth: width, resizeHeight: height }) : image;
    let started = performance.now();
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
    if (!context) return null;
    context.drawImage(source as CanvasImageSource, 0, 0, width, height);
    (source as { close?: () => void }).close?.();
    sliceDone(started);
    const alpha = new Uint8Array(width * height);
    for (let y = 0; y < height; y += SLICE_ROWS) {
      await nextSlice();
      started = performance.now();
      const rows = Math.min(SLICE_ROWS, height - y), rgba = context.getImageData(0, y, width, rows).data, base = y * width;
      for (let i = 0; i < rows * width; i++) alpha[base + i] = rgba[i * 4 + 3];
      sliceDone(started);
    }
    return alpha;
  } catch { return null; }
}

/** The picture's alpha if it has been read: nothing is read here. null: not read yet, not loaded, or a source the canvas refuses. */
export function alphaPlane(image: unknown): AlphaPlane | null {
  return image && typeof image === 'object' ? planes.get(image) ?? null : null;
}

/** Reads one picture into memory (once, however many ask); resolves with its plane, or null. */
export function readAlphaPlane(image: unknown): Promise<AlphaPlane | null> {
  if (!image || typeof image !== 'object') return Promise.resolve(null);
  if (planes.has(image)) return Promise.resolve(planes.get(image) ?? null);
  const { width, height } = image as { width?: number; height?: number };
  if (!(typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0)) return Promise.resolve(null); // not loaded yet: ask again later
  let flight = reading.get(image);
  if (!flight) {
    const scale = Math.min(1, ALPHA_MAX_SIDE / Math.max(width, height)), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    alphaStats.reads++;
    flight = Promise.resolve(reader(image, w, h)).catch(() => null).then(alpha => {
      const plane = alpha && alpha.length === w * h ? { width: w, height: h, alpha } : null;
      reading.delete(image);
      if (plane) planes.set(image, plane);
      else { const n = (failures.get(image) ?? 0) + 1; failures.set(image, n); if (n >= FAILS_KEPT) planes.set(image, null); } // a transient failure is not remembered as "cannot be read"
      return plane;
    });
    reading.set(image, flight);
  }
  return flight;
}

const settled = (image: unknown): boolean => !!image && typeof image === 'object' && planes.has(image);

/** A hair texture that was not ready when the warm-up passed (no picture yet, not decoded, a read that failed): looked at again now and then, and read once it is. */
function readLate(map: { image?: unknown }): void {
  let looks = 0;
  const look = (): void => {
    const image = map.image;
    if (settled(image)) return;
    const { width, height } = (image ?? {}) as { width?: number; height?: number };
    if (image && typeof image === 'object' && typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0) {
      void readAlphaPlane(image).then(plane => { if (!plane && !settled(image) && ++looks < LATE_LOOKS) wait(); });
    } else if (++looks < LATE_LOOKS) wait();
  };
  const wait = (): void => { const timer = setTimeout(look, LATE_EVERY_MS) as { unref?: () => void }; timer.unref?.(); };
  wait();
}

/** The hair materials' textures of these meshes, read into memory (in turn, never two at once); how many were read. A texture that is not ready is read later, when it is. */
export async function warmHairAlpha(meshes: readonly Mesh[], extra?: ReadonlySet<Material>): Promise<number> {
  const before = alphaStats.reads;
  for (const mesh of meshes) for (const material of ([] as Material[]).concat(mesh.material)) {
    const map = (material as { map?: Texture | null }).map;
    if (!map || (!(roleOfName(material.name) & ROLE_HAIR) && !extra?.has(material))) continue;
    const plane = map.image ? await readAlphaPlane(map.image) : null;
    if (!plane && !settled(map.image)) readLate(map);
  }
  return alphaStats.reads - before;
}

/** Whether the four texels around this point are all at least `sure` (95%; or the material's alphaTest) opaque once the material's own opacity is counted. */
export function texelsOpaque(plane: AlphaPlane, atX: number, atY: number, opacity: number, alphaTest: number, sure = .95): boolean {
  const x = Math.floor(atX * plane.width - .5), y = Math.floor(atY * plane.height - .5);
  if (!(x >= 0 && x + 2 <= plane.width && y >= 0 && y + 2 <= plane.height)) return false;
  const need = 255 * Math.max(sure, alphaTest), at = y * plane.width + x;
  for (const i of [at, at + 1, at + plane.width, at + plane.width + 1]) if (plane.alpha[i] * opacity < need) return false;
  return true;
}

export function texelsOpaqueAtUv(map: Texture, uv: Vector2, opacity: number, alphaTest: number, sure?: number): boolean {
  if (map.channel !== 0) return false;
  const plane = alphaPlane(map.image);
  if (!plane) return false;
  const at = map.transformUv(uv.clone());
  return texelsOpaque(plane, at.x, at.y, opacity, alphaTest, sure);
}

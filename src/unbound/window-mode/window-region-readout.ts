/**
 * The head-region readout on the canvas (`dataset.interactionRegion`, plus `dataset.interactionRegionStamp`), docs/claude/2026-12-08-vrm-real-shots.md.
 * The region used to be written only when the touch input asked for it, so a reader (the real-shots tool, the pretrial) could get one computed for
 * a camera that was gone. Now:
 *  - every write carries a stamp: `n` (how many drawn frames the readouts have seen) and `cam` (the camera pose, fov and window size the region was
 *    computed with, `cameraKey`); a reader that knows the camera it set waits for a stamp whose `cam` equals it;
 *  - with the readouts on (developer mode, the diagnostics flag), the drawn-frame path keeps it fresh: at once when the camera key changes, and
 *    otherwise at most every REGION_REFRESH_MS. With the readouts off nothing is computed here (the touch input writes it as before).
 * Numbers only; nothing here reads or writes anything but the canvas.
 */

/** The longest a developer-mode readout may lag the drawn frames when the camera does not change (ms). */
export const REGION_REFRESH_MS = 100;

interface CameraLike { position: { x: number; y: number; z: number }; quaternion: { x: number; y: number; z: number; w: number }; fov: number; aspect?: number }

/** The camera as the region sees it: the same text on the stage side and in a page that reads the renderer's own camera. */
export function cameraKey(camera: CameraLike, width: number, height: number): string {
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  const { position: p, quaternion: q } = camera;
  // The projection matrix also depends on the aspect: the window size alone can lag it by one frame (a resize's
  // camera.aspect is updated in the ResizeObserver, after the animation frame that already saw the new size).
  const aspect = typeof camera.aspect === 'number' && Number.isFinite(camera.aspect) ? camera.aspect : width / height;
  return [p.x, p.y, p.z, q.x, q.y, q.z, q.w, camera.fov, aspect, width, height].map(r).join(',');
}

export class RegionReadout {
  private frames = 0;
  private lastKey = '';
  private lastAt = -Infinity;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly clock: () => number = () => performance.now()) {}

  /** Writes a region (from any caller) with the stamp of the camera it was computed with. */
  write(region: unknown, key: string): void {
    this.canvas.dataset.interactionRegion = JSON.stringify(region);
    this.canvas.dataset.interactionRegionStamp = JSON.stringify({ n: this.frames, cam: key });
    this.lastKey = key; this.lastAt = this.clock();
  }

  /** After every drawn frame; `compute` is only called when the readouts are on and a refresh is due. */
  drawn(on: boolean, key: () => string, compute: () => unknown | null): void {
    if (!on) return;
    this.frames++;
    const k = key(), now = this.clock();
    if (k === this.lastKey && now - this.lastAt < REGION_REFRESH_MS) return;
    const region = compute();
    if (region) { this.write(region, k); return; }
    // Nothing was measured for this camera (no head, a model is loading, a degenerate projection): whatever region is on the canvas is no longer
    // known to be current, so its stamp names no camera (a reader's `fresh` stays false until a real measurement). Always, not only when the
    // camera is the last written one: a camera that moved away and came back would otherwise match the old stamp again (C-485).
    if (this.canvas.dataset.interactionRegionStamp !== undefined) this.canvas.dataset.interactionRegionStamp = JSON.stringify({ n: this.frames, cam: '' });
    this.lastKey = k; this.lastAt = now;
  }
}

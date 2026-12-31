/**
 * The user moves the camera while she is close for a moment (a peek, a kiss, on her way): what is set then is for where she is then, and she will
 * walk back. So two are held (I-271): `set`, the picture now, which always obeys the hand, and what it is worth where she stands (`settledSetup`),
 * which is the one that is kept. On her way back the one becomes the other by how far she is (`wayHome`), so a full-length picture asked for at
 * her nose is the full-length picture when she stands again, not a tiny her. All sizes are her own (screen-terms).
 */
import { CAMERA_LIMITS, turnOf, zoomFor, type CameraSetup } from './setup';

/** She is away from where she stands when she looks this much bigger than there. */
export const VISIT = 1.12;
export const visiting = (size: number, homeSize: number): boolean => homeSize > 0 && size > homeSize * VISIT;

const add = (a: number, b: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, a + b));
/**
 * The camera was at `seen` with her at `size`, the hand brought it to `set`; it had been `kept` for where she stands (`homeSize`). Turning and moving
 * count the same there. Drawing back to see more of her never makes her smaller there than she looks now.
 */
export function settledSetup(kept: Readonly<CameraSetup>, seen: Readonly<CameraSetup>, set: Readonly<CameraSetup>, size: number, homeSize: number): CameraSetup {
  const change = set.zoom / seen.zoom;
  const zoom = change < 1 ? Math.min(kept.zoom, Math.max(kept.zoom * change, set.zoom * size / homeSize)) : change > 1 ? zoomFor(kept.zoom * change, homeSize) : kept.zoom;
  return { zoom, yaw: turnOf(kept.yaw + turnOf(set.yaw - seen.yaw)), pitch: add(kept.pitch, set.pitch - seen.pitch, CAMERA_LIMITS.pitch),
    panX: add(kept.panX, set.panX - seen.panX, CAMERA_LIMITS.pan), panY: add(kept.panY, set.panY - seen.panY, CAMERA_LIMITS.pan), own: kept.own, refSize: homeSize };
}
/** 0 where it was set, 1 where she stands: even in how big she is, so a picture that is the same at both ends is the same all the way. */
export function wayHome(size: number, setSize: number, homeSize: number): number {
  return setSize > homeSize && size > 0 ? Math.min(1, Math.max(0, Math.log(setSize / size) / Math.log(setSize / homeSize))) : 1;
}

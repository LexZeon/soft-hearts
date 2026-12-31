/**
 * What the user set the full-screen camera to (I-271): plain numbers, one for everyone on stage. The camera is always the user's: nothing of
 * hers writes it. `zoom` multiplies how big she looks where she stands, `yaw` and `pitch` (degrees) go round her (the small window's signs: yaw + =
 * the camera to her left, pitch + = from above), `panX` and `panY` are shares of the screen's height (+ = right, down). `refSize` is how big she was by herself when it was set (screen-terms size): coming nearer than that is
 * hers (fade.ts). `own` is how much of the place her own framing gives her face is kept (1: a hand zooms round where she is; 0: a preset is its
 * own picture, place.ts).
 */
import { CAMERA_VIEW_KNOBS, type CameraViewKnobs } from './knobs';

export interface CameraSetup { zoom: number; yaw: number; pitch: number; panX: number; panY: number; own: number; refSize: number | null }
export const NEUTRAL_SETUP: Readonly<CameraSetup> = Object.freeze({ zoom: 1, yaw: 0, pitch: 0, panX: 0, panY: 0, own: 1, refSize: null });

export const CAMERA_LIMITS = Object.freeze({
  /** Down to a whole her at her closest. */
  zoom: Object.freeze([0.04, 12] as const),
  /** How big she may look (her height in usable screen heights) after the zoom. */
  shownSize: Object.freeze([0.2, 5] as const),
  pitch: Object.freeze([-25, 45] as const),
  pan: Object.freeze([-1.6, 1.6] as const),
  refSize: Object.freeze([0.05, 20] as const),
});
export const CAMERA_PRESETS = ['full', 'half', 'low'] as const;
export type CameraPreset = (typeof CAMERA_PRESETS)[number];
export const isCameraPreset = (value: unknown): value is CameraPreset => CAMERA_PRESETS.includes(value as CameraPreset);

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));
/** Into −180..180. */
export const turnOf = (degrees: number) => ((degrees + 180) % 360 + 360) % 360 - 180;

export function isNeutral(s: Readonly<CameraSetup>): boolean { return s.zoom === 1 && s.yaw === 0 && s.pitch === 0 && s.panX === 0 && s.panY === 0 && s.own === 1; }

/** A record from the page or the file: every number there and finite, brought inside the limits; anything else is null. Only these seven fields come out. */
export function parseCameraSetup(value: unknown): CameraSetup | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>, { zoom, yaw, pitch, panX, panY, own = 1, refSize } = v;
  if (!finite(zoom) || zoom <= 0 || !finite(yaw) || !finite(pitch) || !finite(panX) || !finite(panY) || !finite(own)) return null;
  if (refSize !== null && refSize !== undefined && (!finite(refSize) || refSize <= 0)) return null;
  return { zoom: clamp(zoom, CAMERA_LIMITS.zoom), yaw: turnOf(yaw), pitch: clamp(pitch, CAMERA_LIMITS.pitch), panX: clamp(panX, CAMERA_LIMITS.pan), panY: clamp(panY, CAMERA_LIMITS.pan), own: clamp(own, [0, 1]),
    refSize: finite(refSize) ? clamp(refSize, CAMERA_LIMITS.refSize) : null };
}

/** The zoom kept so she stays a size one can look at where she stands now (`size`: hers by herself). */
export function zoomFor(zoom: number, size: number): number {
  const [lo, hi] = CAMERA_LIMITS.shownSize;
  return clamp(size > 0 ? Math.min(Math.max(1, hi / size), Math.max(Math.min(1, lo / size), zoom)) : zoom, CAMERA_LIMITS.zoom);
}

/** A preset for how big she is by herself now: the same picture wherever she stands and however tall she is. */
export function presetSetup(preset: CameraPreset, size: number, knobs: CameraViewKnobs = CAMERA_VIEW_KNOBS): CameraSetup {
  const shown = preset === 'half' ? knobs.halfSize : preset === 'low' ? knobs.lowSize : knobs.fullSize, now = size > 0 ? size : 0.5;
  return { zoom: zoomFor(shown / now, now), yaw: 0, pitch: preset === 'low' ? knobs.lowPitchDeg : 0, panX: 0, panY: 0, own: 0, refSize: now };
}

/** One movement of the hand (pixels; `height`: the screen's): the small window's three controls. */
export function dragTurn(s: CameraSetup, dx: number, dy: number): CameraSetup { return finite(dx) && finite(dy) ? { ...s, yaw: turnOf(s.yaw - dx * 0.25), pitch: clamp(s.pitch + dy * 0.25, CAMERA_LIMITS.pitch) } : s; }
export function dragPan(s: CameraSetup, dx: number, dy: number, height: number): CameraSetup {
  return finite(dx) && finite(dy) && height > 0 ? { ...s, panX: clamp(s.panX + dx / height, CAMERA_LIMITS.pan), panY: clamp(s.panY + dy / height, CAMERA_LIMITS.pan) } : s;
}
export function wheelZoom(s: CameraSetup, deltaY: number, size: number): CameraSetup { return finite(deltaY) ? { ...s, zoom: zoomFor(s.zoom * Math.exp(-Math.min(500, Math.max(-500, deltaY)) * 0.0015), size) } : s; }

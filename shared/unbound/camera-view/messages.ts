/** I-271: what the page and the host say to each other about the camera. Numbers and closed words only. */
import { CAMERA_PRESETS, parseCameraSetup, type CameraPreset, type CameraSetup } from './setup';

export const CAMERA_VIEW_REQUEST = 'unbound:camera-view', CAMERA_VIEW_EVENT = 'unbound:camera-view-changed';
/** Page → host. `get`: what is kept (the page starts). `set`: the user let go (`nearer`: the picture came clearly nearer to her). */
export type CameraAsk = { type: 'get' } | { type: 'set'; setup: CameraSetup; nearer: boolean };
/** What `get` answers. `fit`: the first one out: the zoom is made to give the kept picture where she comes out (rig.ts). */
export type CameraKept = CameraSetup & { fit?: true };
/** Host → page. `setup`: what is kept now. `do`: a click in the small panel. */
export type CameraTell = { type: 'setup'; setup: CameraSetup } | { type: 'do'; what: CameraPreset | 'reset' | 'edit' };
export const CAMERA_CLICKS = [...CAMERA_PRESETS, 'reset', 'edit'] as const;

export function parseCameraAsk(value: unknown): CameraAsk | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as { type?: unknown; setup?: unknown; nearer?: unknown };
  if (v.type === 'get') return { type: 'get' };
  const setup = v.type === 'set' ? parseCameraSetup(v.setup) : null;
  return setup ? { type: 'set', setup, nearer: v.nearer === true } : null;
}

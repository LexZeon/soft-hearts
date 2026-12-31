/** I-271: the page's part of the user's full-screen camera: one request (what is kept / what was set) and one event. Numbers and closed words only. */
import { CAMERA_VIEW_EVENT, CAMERA_VIEW_REQUEST, type CameraAsk, type CameraKept, type CameraTell } from '../../../shared/unbound/camera-view/messages';

export interface UnboundCameraApi {
  cameraView(ask: CameraAsk): Promise<CameraKept | null>;
  onCameraView(callback: (tell: CameraTell) => void): () => void;
}
export const UNBOUND_CAMERA_API_KEYS = Object.freeze(['cameraView', 'onCameraView'] as const);
type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;
type Subscribe = <T>(channel: string, callback: (value: T) => void) => () => void;

export function createUnboundCameraApi(invoke: Invoke, subscribe: Subscribe): UnboundCameraApi {
  return { cameraView: ask => invoke(CAMERA_VIEW_REQUEST, ask) as Promise<CameraKept | null>, onCameraView: callback => subscribe(CAMERA_VIEW_EVENT, callback) };
}

// Which pictures her proactive "look and speak" topic (R10, electron/senses/proactive-vision.ts) may take, as a module of its own so it can be
// tested against the real media switches (I-036 follow-up, docs/claude/2026-11-06-small-gaps.md). No Electron import.
// She starts this look herself, so it is only ever the small picture (R10, 2026-12-22; electron/senses/own-accord-frames.ts).
import type { Attachment } from '../../shared/foundation/chat';
import { smallPictureOnly } from './own-accord-frames';

export interface CameraSwitches { sharesCameraFrames(): boolean; state: { cameraHeld?: boolean; cameraOwner?: string | null } }

/** May a camera frame be taken at all: 「发图片」 on, and not held by a "别看" (then her proactive topics take nothing either). */
export function cameraFrameAllowed(media: CameraSwitches): boolean {
  return media.sharesCameraFrames() && media.state.cameraHeld !== true;
}

export interface ProactiveCaptureDeps {
  screenOn: () => boolean;
  /** The shared screen's 320×200 thumbnail as a data URL (electron/senses/screen-capture.ts glance), never the full-size frame. */
  smallScreen: (signal: AbortSignal) => Promise<string | null>;
  media: CameraSwitches;
  /** A camera sample already shrunk to the small frame (electron/senses/small-frames.ts freshSmallCamera). */
  smallCamera: (signal: AbortSignal) => Promise<Attachment | null>;
}

export async function captureProactiveFrames(deps: ProactiveCaptureDeps, signal: AbortSignal): Promise<Attachment[]> {
  const frames: Attachment[] = [];
  const keep = (source: Attachment['source'], picture: string | null | undefined) => {
    const dataUrl = smallPictureOnly(picture);
    if (dataUrl) frames.push({ source, dataUrl });
  };
  if (deps.screenOn()) keep('screen', await deps.smallScreen(signal));
  signal.throwIfAborted();
  const cameraOpen = () => cameraFrameAllowed(deps.media) && !!deps.media.state.cameraOwner;
  if (cameraOpen()) keep('camera', (await deps.smallCamera(signal))?.dataUrl);
  signal.throwIfAborted();
  // A switch may have gone off, or 「别看」 been said, while a frame was still opening: that frame is not used.
  return frames.filter(frame => frame.source === 'screen' ? deps.screenOn() : cameraOpen());
}

// R10 (2026-12-22): a topic she starts from what she sees only ever hands her the small picture. The gate stands at the end of that path
// (electron/senses/proactive-capture.ts): whatever the wiring passes in, a picture larger than the small frame, or one whose size
// cannot be read, goes no further. No Electron import.
// Looks inside your own turn (you ask, or she leans in while answering you, I-166) do not come through here,
// nor does her own look at you (I-085: the user confirmed it with a clear picture, and how well a small one is read was never measured).
import { GLANCE_HEIGHT, GLANCE_MAX_CHARS, GLANCE_WIDTH } from '../../shared/senses/camera-glance';
import { selectedImageHeader } from './selected-visual-image';

const JPEG = 'data:image/jpeg;base64,';

/** The picture itself when it is a JPEG no larger than the small frame (320×240: the screen's 320×200 thumbnail fits too) nor than a small frame can weigh; null otherwise. */
export function smallPictureOnly(dataUrl: string | null | undefined): string | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(JPEG) || dataUrl.length > GLANCE_MAX_CHARS) return null;
  try {
    const { width, height } = selectedImageHeader(Buffer.from(dataUrl.slice(JPEG.length), 'base64'));
    return width <= GLANCE_WIDTH && height <= GLANCE_HEIGHT ? dataUrl : null;
  } catch { return null; }
}

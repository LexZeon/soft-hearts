/**
 * 「姿势识别」 going off without the user (I-036): only its own switch, never 「发图片」. When the sensing gave up by itself (the camera could not be
 * used, or it kept failing) the full-screen panel's row is told why (docs/claude/2026-12-21-panel-switches.md); nobody's hand, so she may
 * turn it on again.
 */
import type { MediaRuntime } from '../media-runtime';
import { noteSenseLost, type SenseLost } from '../switch-hand';

export function turnPoseOff(media: MediaRuntime, changed: (previous: MediaRuntime['state']) => void, gaveUp?: SenseLost): void {
  if (!media.state.cameraLocal) return;
  const previous = { ...media.state };
  media.update({ cameraLocal: false }, media.state.cameraOwner ?? 'controls');
  changed(previous);
  if (gaveUp) noteSenseLost('camera', gaveUp);
}

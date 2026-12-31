import { uiText } from '../foundation/ui-language';

/** One frame of the shared camera as a JPEG (at most 1280 x 720), drawn on `canvas`, which keeps nothing of it afterwards. */
export function cameraJpeg(video: HTMLVideoElement, canvas: HTMLCanvasElement): string {
  const scale = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
  const width = Math.max(1, Math.round(video.videoWidth * scale)), height = Math.max(1, Math.round(video.videoHeight * scale));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const context = canvas.getContext('2d');
  if (!context) throw new Error(uiText('无法创建摄像头共享画面'));
  context.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  // Do not retain the sampled picture as an idle camera cache.
  canvas.width = canvas.height = 1;
  return dataUrl;
}

/** The host asks for one frame by an id: true (and remembered) only for a well-formed id not asked before; the last 128 are kept. */
export function newSample(seen: Set<string>, id: unknown): boolean {
  if (typeof id !== 'string' || !/^camera-[a-zA-Z0-9_-]{1,100}$/.test(id) || seen.has(id)) return false;
  seen.add(id);
  if (seen.size > 128) seen.delete(seen.values().next().value!);
  return true;
}

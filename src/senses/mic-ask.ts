/**
 * The one place that asks the browser for a microphone (docs/claude/2026-12-24-review-c632-mic.md). Opening one takes several answers (the list of
 * devices, a stand-in, a chosen one that is gone and then the default, one more try), and it can be turned off between any two of them. So whether it
 * is still wanted is looked at here, before every single request, and again when the stream comes: a request that is already out cannot be taken back,
 * its stream is closed as it arrives.
 *
 * A request may also never be answered (once, by the whole browser: docs/claude/2026-12-27-voice-walk.md, 4). Whoever waits for one stops waiting the
 * moment it is not wanted any more (`off`): nothing is open by then, so off is off, and the next opening does not queue behind it. The one still out
 * is closed as it arrives, by nobody but this file.
 */

/** It was turned off meanwhile (or its window went, or something newer was asked for): nothing was opened, and there is nothing to tell the user. */
export class NotWanted extends Error {}

/** The answer, or NotWanted as soon as `off` says so, however long the answer takes. What comes after that goes to `late`. */
export function untilOff<T>(off: AbortSignal | undefined, answer: Promise<T>, late?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let left = !!off?.aborted;
    const leave = () => { left = true; reject(new NotWanted()); };
    if (left) leave(); else off?.addEventListener('abort', leave, { once: true });
    answer.then(value => { off?.removeEventListener('abort', leave); if (left) late?.(value); else resolve(value); }, error => { off?.removeEventListener('abort', leave); reject(error); });
  });
}
const close = (stream: MediaStream): void => { stream.getTracks().forEach(track => track.stop()); };

/** `wanted`: still, at this moment; `off`: tells when that ends. `deviceId` null: the system default. Noise suppression and gain are always asked for; only the stand-in (./mic-cover.ts) is without echo cancellation. */
export async function askMicrophone(wanted: () => boolean, deviceId: string | null, echoCancellation = true, off?: AbortSignal): Promise<MediaStream> {
  if (!wanted()) throw new NotWanted();
  const stream = await untilOff(off, navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation, noiseSuppression: true, autoGainControl: true, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) }, video: false }), close);
  if (!wanted()) { close(stream); throw new NotWanted(); }
  return stream;
}

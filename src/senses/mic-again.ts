/**
 * A microphone the browser itself ended is asked for again; one that was unplugged is not. Measured (docs/claude/2026-12-24-slow-speaker-mic.md):
 * the browser ends a microphone that brought no sound at all in the 15 s after it was opened. The echo-cancelling one brings none until
 * the speaker is open, so a speaker that takes longer costs it, with nothing wrong with the microphone. Asked for again it waits in the browser's one
 * queue behind the speaker, and then has sound at once.
 * These are the rules only: MicrophoneInput does the asking, and never for a microphone that was turned off.
 */
/** Before each time it is asked for again. No more times than there are waits: each can take the browser's 15 s, so this covers more than a minute (the slowest speaker seen: 58 s). */
export const MIC_AGAIN_WAITS_MS: readonly number[] = [0, 1_000, 2_000, 4_000, 8_000];
/** Heard for this long, it is a working microphone: its next end has all the tries again. */
export const MIC_STEADY_MS = 60_000;

/** A stream that stood open this long without a sound was taken back for its silence, not for a fault: while nothing was heard at all yet it costs no try (the host ends that wait, 2026-12-30). */
export const MIC_SILENT_MS = 10_000;

/** Which device a stream was opened on. */
export interface MicDevice { deviceId: string; groupId: string }

export function micDevice(stream: MediaStream): MicDevice | null {
  const { deviceId, groupId } = stream.getAudioTracks?.()[0]?.getSettings?.() ?? {};
  return deviceId && groupId ? { deviceId, groupId } : null;
}
/** Only a known change of group under the default alias identifies a change of the system microphone. */
export function changedDefault(prior: MicDevice, next: MicDevice | null): boolean {
  return prior.deviceId === 'default' && next?.deviceId === 'default' && !!next.groupId && next.groupId !== prior.groupId;
}
/** Always stop on an unknown identity. Do not give a more specific reason than the list warrants. */
export async function presenceOfMic(device: MicDevice): Promise<'same' | 'changed' | 'unknown'> {
  try {
    const group = (await navigator.mediaDevices.enumerateDevices()).filter(one => one.kind === 'audioinput' && one.deviceId === device.deviceId);
    if (group.some(one => one.groupId === device.groupId)) return 'same';
    if (group.length === 1 && changedDefault(device, group[0])) return 'changed';
  } catch { /* no list */ }
  return 'unknown';
}

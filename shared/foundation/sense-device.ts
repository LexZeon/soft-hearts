/**
 * What the device behind a sense really did (docs/claude/2026-12-26-read2-models.md). A sense's switch is only the user's choice: it reads "on"
 * the moment it is set, and the window or process that holds the device opens it afterwards. So "on" alone never means "open". This reads the
 * device's own reports: a first small picture, a first pose reading, a capture its window said is ready.
 * The screen is not here: nothing is opened when sharing starts (each look reads the screen then), and the face check has no device of its own.
 */
export type SenseDeviceState = 'open' | 'opening' | 'failed' | /** Closed until the screen is unlocked. */ 'locked';
export interface SenseDevicePorts {
  /** 「发图片」 is on and its window has not sent a picture yet (electron/senses/media-runtime.ts cameraOpening). */
  picturesOpening(): boolean;
  /** 「姿势识别」 has not given a reading yet (electron/senses/pose/host.ts opening). */
  poseOpening(): boolean;
  switches(): { images: boolean; pose: boolean };
  /** The capture of this sound: none yet, asked for, or ready (electron/senses/audio-capture-host.ts). */
  sound(source: 'microphone' | 'system-audio'): 'none' | 'opening' | 'ready';
  /** The computer's sound is switched on but its capture broke. */
  soundLost(): boolean;
  /** The microphone and the camera rest behind a locked screen (electron/senses/locked-screen.ts). */
  locked?(): boolean;
}
export type SenseDeviceKind = 'camera' | 'camera_images' | 'camera_pose' | 'microphone' | 'system_audio';

/** Asked only while the switch is on; a switch that went back off says itself that the device could not be used. */
export function senseDevice(kind: SenseDeviceKind, ports: SenseDevicePorts): SenseDeviceState {
  if (kind !== 'system_audio' && ports.locked?.()) return 'locked';
  if (kind === 'microphone' || kind === 'system_audio') {
    if (kind === 'system_audio' && ports.soundLost()) return 'failed';
    return ports.sound(kind === 'microphone' ? 'microphone' : 'system-audio') === 'ready' ? 'open' : 'opening';
  }
  const { images, pose } = ports.switches();
  const waiting = (kind !== 'camera_pose' && images && ports.picturesOpening()) || (kind !== 'camera_images' && pose && ports.poseOpening());
  return waiting ? 'opening' : 'open';
}

/** How long 「打开…」 waits for the device before it says "not confirmed yet" (the pose process loads its models first). */
export const SENSE_OPEN_WAIT_MS = 10_000;
const STEP_MS = 100;
/**
 * Waits until the device behind a switch that was just turned on is open or has failed. 'off': the switch went back off meanwhile (its page
 * could not open the device, or somebody turned it off). 'opening': nothing was heard in time, so nobody may say it works.
 */
export async function waitForDevice(read: () => SenseDeviceState | 'off', options: { waitMs?: number; wait?(ms: number): Promise<void> } = {}): Promise<SenseDeviceState | 'off'> {
  const wait = options.wait ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  let left = options.waitMs ?? SENSE_OPEN_WAIT_MS, now = read();
  while (now === 'opening' && left > 0) { await wait(STEP_MS); left -= STEP_MS; now = read(); }
  return now;
}

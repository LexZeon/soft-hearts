// 感知: what the device behind each switch really did, read when asked (shared/foundation/sense-device.ts), for the agent channel's answers.
// No module-level side effects.
import { senseDevice, type SenseDeviceKind, type SenseDeviceState } from '../../shared/foundation/sense-device';
import { lockRests } from './call-locked-wiring';
import { audioCapture, audioReading, camerasNow } from './senses-wiring';

export function senseDeviceNow(kind: SenseDeviceKind): SenseDeviceState {
  const cameras = camerasNow();
  return senseDevice(kind, { switches: () => cameras, picturesOpening: () => cameras.picturesOpening, poseOpening: () => cameras.poseOpening,
    sound: source => !audioCapture || !audioCapture.getState().slots[source] ? 'none' : audioCapture.opening(source) ? 'opening' : 'ready',
    soundLost: () => audioReading?.getView().sources['system-audio'].capture.phase === 'error', locked: lockRests });
}

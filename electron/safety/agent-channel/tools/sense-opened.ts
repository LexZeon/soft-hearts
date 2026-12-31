// The internal channel never says a sense is open before its device said so (docs/claude/2026-12-26-read2-models.md): the switch reads on the
// moment it is set, the companion's window opens the camera or the microphone after that, and a device that is taken, missing or not allowed
// switches it back off a second later. One place for set_perception, set_setting voice_input and get_status.
import { waitForDevice, type SenseDeviceState } from '../../../../shared/foundation/sense-device';
import type { AgentAppBridge, PerceptionKind } from './app-bridge';
import { unavailable } from './common';

type SenseBridge = Pick<AgentAppBridge, 'perception' | 'perceptionDevice'>;

/** After the switch was turned on: what its device came to. null: this sense has no device of its own (the screen, the face check). */
export async function deviceAfterOpening(bridge: SenseBridge, kind: PerceptionKind, on: () => boolean, wait?: Parameters<typeof waitForDevice>[1]): Promise<SenseDeviceState | null> {
  if (!bridge.perceptionDevice || bridge.perceptionDevice(kind) === null) return null;
  const came = await waitForDevice(() => on() ? bridge.perceptionDevice!(kind) ?? 'open' : 'off', wait);
  return came === 'off' ? 'failed' : came;
}

/** What the user's Claude is told beside `on`; nothing when the device is open. `opened`: the switch itself was accepted. */
export function deviceNote(label: string, opened: boolean, on: boolean, device: SenseDeviceState | null): { note?: string } {
  if (!opened) return { note: '没有打开：可能缺少需要的组件或语音识别连接，soft hearts 上会有说明。' };
  if (!on) return { note: `没有打开成：开关开了，但${label}没能用（可能正被别的程序占着、没有插上，或者系统没有给权限），所以又关回去了。现在她用不了${label}。` };
  if (device === 'locked') return { note: `开关开好了，但电脑现在锁着屏，所以${label}先不打开：等用户解锁以后才会打开，在那之前她用不了${label}。请这样告诉用户，不要说已经在听或在看。` };
  if (device === 'opening') return { note: `开关已经开了，但还没确认${label}真的打开，先不要说开好了。过一会儿用 get_status 再看：notOpenYet 里没有它了才算打开。` };
  if (device === 'failed') return { note: `开关开着，但${label}没有接上，她现在用不了。可以关掉再打开试一次。` };
  return {};
}

/** set_setting voice_input or voice_call on: the same wait. One that went back off because the microphone did not open was not turned on. */
export async function microphoneReallyOpened(bridge: SenseBridge, on: () => boolean, wait?: Parameters<typeof waitForDevice>[1]): Promise<void> {
  await deviceAfterOpening(bridge, 'microphone', on, wait);
  if (!on()) throw unavailable(deviceNote('麦克风', true, false, 'failed').note!);
}
/** ... and one still opening after the wait is said as that. */
export const microphoneNote = (bridge: SenseBridge): { note?: string } => deviceNote('麦克风', true, true, bridge.perceptionDevice?.('microphone') ?? null);

const DEVICES = ['camera_images', 'camera_pose', 'microphone', 'system_audio'] as const;
/** get_status: the senses whose switch is on and whose device is not open (yet), by the names set_perception takes. Absent: every one is open. */
export function devicesNotOpen(bridge: SenseBridge): { notOpenYet?: PerceptionKind[]; notWorking?: PerceptionKind[]; /** The screen is locked: closed until it is unlocked. */ waitsForUnlock?: PerceptionKind[] } {
  try {
    const facts = bridge.perception!(), on = { camera_images: facts.cameraImages === true, camera_pose: facts.cameraPose === true, microphone: facts.microphone,
      system_audio: facts.systemAudio.music || facts.systemAudio.movie || facts.systemAudioRhythmOnly === true };
    const by = (state: SenseDeviceState) => DEVICES.filter(kind => on[kind] && bridge.perceptionDevice?.(kind) === state);
    const waiting = by('opening'), broken = by('failed'), locked = by('locked');
    return { ...(waiting.length ? { notOpenYet: waiting } : {}), ...(broken.length ? { notWorking: broken } : {}), ...(locked.length ? { waitsForUnlock: locked } : {}) };
  } catch { return {}; }
}

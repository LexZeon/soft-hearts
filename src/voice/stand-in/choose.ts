/** 2026-12-22: which output of the user's own 「听」 list stands in while the first one opens (./stand-in.ts). Pure. */
import { classifyOutput, realOutput, stripDeviceName, type DeviceInfo } from '../../../shared/voice/call-devices';
import type { Pace } from '../output-hold/output-pace';

const nameOf = (devices: readonly DeviceInfo[], id: string): string => stripDeviceName(realOutput(devices, id)?.label ?? '');
/** The ids of every output of a name on the list, in the list's order: two devices can carry one name, and the list holds names (2026-12-25). */
const onList = (order: readonly string[], devices: readonly DeviceInfo[]): string[] =>
  order.flatMap(name => devices.filter(d => d.kind === 'audiooutput' && nameOf(devices, d.deviceId) === name && realOutput(devices, d.deviceId) !== null).map(d => d.deviceId));
/**
 * What she says to somebody with headphones on is not for the room: only other headphones stand in for headphones, else she waits (2026-12-24). A speaker further down
 * the list is there for when the headphones are not.
 */
const staysInEar = (devices: readonly DeviceInfo[], first: string | undefined, id: string): boolean => {
  const ears = (output: string) => classifyOutput(realOutput(devices, output)?.label ?? '') === 'headphones';
  return !first || !ears(first) || ears(id);
};
/** The output `id` may still stand in: an entry of the user's list, and no speaker when headphones came first meanwhile. */
export const listed = (order: readonly string[], devices: readonly DeviceInfo[], id: string): boolean => { const mine = onList(order, devices); return mine.includes(id) && staysInEar(devices, mine[0], id); };

/** The device `id` is still there. A list the page may not read (no ids) says nothing: yes. */
export const plugged = (devices: readonly DeviceInfo[], id: string): boolean => {
  const outputs = devices.filter(d => d.kind === 'audiooutput' && d.deviceId);
  return !outputs.length || outputs.some(d => d.deviceId === id);
};

/**
 * `wanted`: where her sound goes ('' = the system default). null: nobody stands in, she waits as before.
 * - Every AudioContext waits for the system default too (../media-wake.ts wakeForBuild), so with a first output not known to be slow and a default not known to be quick the first
 *   output itself is used, and she comes from where she belongs at once.
 * - Otherwise the next plugged-in entry of the list that is not known to be slow. A list of one has none; what is not on the list is never used; a speaker never for headphones.
 *   Another device with the first one's own name is not "the next entry": nobody can tell which of the two the user is at.
 */
export function chooseStandIn(order: readonly string[], devices: readonly DeviceInfo[], wanted: string, pace: (id: string) => Pace | null): string | null {
  const first = realOutput(devices, wanted), base = realOutput(devices, '');
  if (!first || (pace(first.deviceId) === 'quick' && (!base || pace(base.deviceId) === 'quick'))) return null;
  const mine = onList(order, devices);
  if (base && pace(base.deviceId) !== 'quick' && first.deviceId !== base.deviceId && pace(first.deviceId) !== 'slow' && mine.includes(first.deviceId)) return first.deviceId;
  return mine.find(id => id !== first.deviceId && nameOf(devices, id) !== nameOf(devices, first.deviceId) && staysInEar(devices, first.deviceId, id) && pace(id) !== 'slow' && !(id === base?.deviceId && pace(id) !== 'quick')) ?? null;
}

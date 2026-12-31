// Renderer wiring, 声音 (2026-12-22): how long each sound output takes to open, and keeping a slow one open while she is wanted (src/voice/output-hold/).
// The companion window measures and holds for both windows: an output one window holds opens at once for the other.
// Nothing here runs on import (tests/renderer-golden.test.mjs).
import { mayHold } from '../voice/output-hold/hold';
import { KnownOutputs } from '../voice/output-hold/known-outputs';
import { OutputPace } from '../voice/output-hold/output-pace';
import { chooseStandIn, listed, plugged } from '../voice/stand-in/choose';
import { localCallDeviceStorage } from '../../shared/voice/call-device-storage';
import type { SharedAudioOutput } from '../voice';
import { readPageDevices } from '../voice/voice-call/call-mic';
import type { UserActivitySwitchView } from '../../shared/senses';

const LOOK_EVERY_MS = 5_000;

let outputs: KnownOutputs | null = null;
let look: () => void = () => {};
let usedAt = -Infinity;
/** Only the companion window measures: what it has open already opens at once for the other one, which would make every slow output look quick. */
let measures = false;

/** This window's output was used (SharedAudioOutput `used`). */
export function outputUsed(): void { usedAt = performance.now(); look(); }
/** An output opened in `ms` (SharedAudioOutput `opened`). */
export function outputOpened(id: string, ms: number): void { if (measures) void outputs?.opened(id, ms).then(() => look()); }

/** `id` ('' = the system default) is known to be slow to open. */
export const outputSlow = (id: string): boolean => outputs?.paceOf(id) === 'slow';
const listNow = (): readonly string[] => localCallDeviceStorage().load().prefs.outputOrder;
/** Who stands in for `wanted` while it opens: from the user's own 「听」 list, or nobody. */
export async function standInOutput(wanted: string): Promise<string | null> {
  if (!listNow().length || !outputs) return null;
  const known = outputs; await known.read();
  return chooseStandIn(listNow(), known.devices, wanted, id => known.paceOf(id));
}
/** `id` is still an entry of that list. Asked for each line, from what is known: the browser would answer only when the slow output is open. */
export const standInListed = (id: string): boolean => listed(listNow(), outputs?.devices ?? [], id);
export const standInPresent = (id: string): boolean => plugged(outputs?.devices ?? [], id);

/** `reading`: she reads aloud here with a voice of this output; `out`: she is on the desktop or out on the full screen (the host counts her window as on screen then, and tells every page so at its start); `call`: a call is open, in this window or the other. */
export function startOutputHold(audio: SharedAudioOutput, facts: { companion: boolean; reading(): boolean; out(): boolean; call(): boolean }): void {
  let storage: Storage | null = null;
  try { storage = localStorage; } catch { /* no storage: measured anew each start */ }
  outputs = new KnownOutputs(new OutputPace(storage), readPageDevices, () => performance.now());
  const known = outputs;
  // Both windows: each one's stand-in asks this list whether its output is still plugged in and on the user's list (`look` does nothing where nothing is held).
  navigator.mediaDevices?.addEventListener?.('devicechange', () => { void known.changed().then(() => look()); });
  if (!(measures = facts.companion)) return;
  let activity: UserActivitySwitchView = { enabled: false }, awayAt = 0, battery: { charging: boolean } | null = null, inCall = false;
  look = () => {
    const now = performance.now(), id = audio.output ?? '';
    if (facts.call() !== inCall && (inCall = !inCall)) usedAt = now; // a call is wanted from its first moment, however long ago she last spoke
    if (audio.waking) known.open(id);
    audio.keep(mayHold({ slow: known.paceOf(id) === 'slow', wireless: known.wireless(id), reading: facts.reading(), out: facts.out() || facts.call(), call: facts.call(),
      user: !activity.enabled ? 'unknown' : activity.gone ? 'gone' : activity.away ? 'away' : 'here', awayMs: now - awayAt, onBattery: battery ? !battery.charging : null, quietMs: now - usedAt }));
  };
  const follow = (view: UserActivitySwitchView) => { if (view.away && !activity.away) awayAt = performance.now(); activity = view; look(); };
  window.desktop.onUserActivity(follow); void window.desktop.getUserActivity().then(follow, () => {});
  void (navigator as Navigator & { getBattery?(): Promise<EventTarget & { charging: boolean }> }).getBattery?.().then(manager => { battery = manager; manager.addEventListener('chargingchange', () => look()); look(); }, () => {});
  usedAt = performance.now();
  setInterval(() => { look(); void known.look(facts.call() ? audio.output ?? '' : null).then(asked => { if (asked) look(); }); }, LOOK_EVERY_MS);
}

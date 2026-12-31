/**
 * 2026-12-21: WHO switched a sense. Every switch of the camera, the
 * pictures, the microphone, the screen, the computer's sound and the face check goes through three host handlers (setRuntimeState,
 * setAudioReadingIntent, setFaceCheck), whoever asks: the user's click in any window, a card of hers the user confirmed, the user's own
 * Claude, and the app itself (the permission bundle, a page whose device failed). A request says who makes it; the handler tells it here in
 * the same tick as the change. Nothing is guessed from times.
 *
 * A request that does not say is taken as THE USER'S HAND. That is the safe side: a forgotten mark can only leave something off that could
 * have come back, never read again what the user turned off. Switches the host makes on its own (a call hanging up, a device gone, a model
 * removed) never pass the handlers, so they are never taken as anybody's hand; when it was a device, the place that turned the sense off says
 * so (noteSenseLost), for the reason under the row only.
 */
import type { SenseSwitchItem, SwitchedBy } from '../../shared/senses/switched-by';
import { neverOpened } from './opening-wait';

export interface SwitchNote {
  item: SenseSwitchItem;
  /** What was asked for. */
  asked: boolean;
  /** What it reads now, right after. */
  on: boolean;
  by: SwitchedBy;
  /** Asked for on and refused: the handler's closed word. */
  refused?: string;
  /** The computer's sound: the request was 「和她一起看」's words (the 'movie' cell); `on` still says whether anything of the sound is left on. */
  watch?: true;
  /** Went off by itself (noteSenseLost): the device could not be used, or the sensing gave up. */
  lost?: SenseLost;
}
/** `changed`: the system's default microphone changed, so listening stopped. */
export type SenseLost = 'device' | 'changed' | 'failed';
/** The word for a lost microphone or sound, from the capture's own (electron/senses/audio-capture-host.ts). */
export const senseLostOf = (how: unknown): SenseLost => neverOpened(how) ? 'failed' : how === 'changed' ? 'changed' : 'device';

const BYS: readonly SwitchedBy[] = ['page', 'page-failed', 'app', 'watch'];
/** The marker of a request, checked: anything else (absent, unknown) is the user's hand. */
export function switchedBy(value: unknown): SwitchedBy { return BYS.includes(value as SwitchedBy) ? value as SwitchedBy : 'user'; }
/** A request with its marker taken off: the rest goes to the handler's own strict checks unchanged. */
export function splitSwitchedBy(value: unknown): { by: SwitchedBy; request: unknown } {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, 'by')) return { by: 'user', request: value };
  const { by, ...request } = value as Record<string, unknown>;
  return { by: switchedBy(by), request };
}

const listeners = new Set<(note: SwitchNote) => void>();
/** Hears every switch that went through the handlers, in the same tick. Returns the way to stop. */
export function onSwitched(listener: (note: SwitchNote) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function noteSwitched(note: SwitchNote): void {
  for (const listener of [...listeners]) { try { listener(note); } catch (error) { console.error(error); } }
}

/** A sense that is off now because its device could not be opened or went away, told by the host where it turns it off. Nobody's hand. */
export function noteSenseLost(item: SenseSwitchItem, lost: SenseLost = 'device'): void { noteSwitched({ item, asked: false, on: false, by: 'page-failed', lost }); }

type RuntimeReply = { cameraImages?: boolean; cameraLocal?: boolean; voiceInput?: boolean; screenSharing?: boolean; cameraRefused?: string; voiceRefused?: string };
/** One setRuntimeState request: which items it named, and what each reads now. `cameraSharing` is the old single switch (off: both; on: 「姿势识别」). */
export function noteRuntimeSwitched(by: SwitchedBy, patch: unknown, reply: RuntimeReply): void {
  if (!patch || typeof patch !== 'object') return;
  const p = patch as Record<string, unknown>;
  const camera = typeof p.cameraLocal === 'boolean' ? p.cameraLocal : p.cameraSharing;
  const images = typeof p.cameraImages === 'boolean' ? p.cameraImages : p.cameraSharing === false ? false : undefined;
  const tell = (item: SenseSwitchItem, asked: unknown, on: boolean | undefined, refused?: string) => {
    if (typeof asked === 'boolean') noteSwitched({ item, asked, on: on === true, by, ...(asked && on !== true && refused ? { refused } : {}) });
  };
  tell('camera', camera, reply.cameraLocal, reply.cameraRefused);
  tell('images', images, reply.cameraImages);
  tell('microphone', p.voiceInput, reply.voiceInput, reply.voiceRefused);
  tell('screen', p.screenSharing, reply.screenSharing);
}

/** One setAudioReadingIntent request (only the computer's sound is a sense of the panel; the microphone's cells are not). */
export function noteReadingSwitched(by: SwitchedBy, intent: { source: string; purpose: string; enabled: boolean }, on: boolean, refused?: string | null): void {
  if (intent.source !== 'system-audio') return;
  noteSwitched({ item: 'listen', asked: intent.enabled, on, by, ...(intent.enabled && refused ? { refused } : {}), ...(intent.purpose === 'movie' ? { watch: true as const } : {}) });
}

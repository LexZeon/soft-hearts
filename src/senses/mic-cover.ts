/**
 * With echo cancellation the microphone delivers no sound at all until the computer's speaker is open (13 s and more for a sleeping one,
 * docs/claude/2026-12-24-mic-before-speaker.md). Nothing can echo from a speaker that is not open, so a second stream of the same microphone
 * without it stands in: heard until the first block of the cancelling one, then closed. Nothing is guessed about whether the speaker sleeps.
 * Nothing made while her sound played is taken from it (`herSoundUntil`): the user gets silence from it, not her own voice back. It is asked
 * of the sound's own time, not of when the sound is read: a busy window reads it late, after she ended.
 *
 * Both facts below were measured in the app's own browser and decide how it is opened (docs/claude/2026-12-24-mic-stand-in.md):
 * - the stand-in is opened FIRST: while the cancelling one waits for the speaker, the browser opens nothing else;
 * - under ANOTHER NAME of the device (the system's default has two): a second request by the same name gets the processing of the stream
 *   that is open, so the cancelling one would silently come without echo cancellation.
 */
import { readMicrophone, soundSince } from './mic-reader';

/** At the change, the stand-in is waited for at most this long to reach where the other one begins. */
export const COVER_HANDOVER_MS = 300;

/**
 * The two names to open one microphone by: `main` as before (null: the system default, unnamed), `stand` for the stand-in. Null when this
 * microphone has one name only, or the names are not known yet: then nothing stands in. `chosen`: the device asked for, null the default.
 */
export function twoNames(devices: readonly { kind: string; deviceId: string; groupId: string; label: string }[], chosen: string | null): { main: string | null; stand: string } | null {
  const inputs = devices.filter(device => device.kind === 'audioinput' && device.label);
  const alias = inputs.find(device => device.deviceId === 'default');
  // The default's name ends with the device's own ("Default - Microphone (…)"): the group alone can hold two microphones of one sound card.
  const same = inputs.filter(device => device.deviceId !== 'default' && device.deviceId !== 'communications' && !!alias
    && device.groupId === alias.groupId && alias.label.endsWith(device.label));
  if (same.length !== 1) return null;
  if (chosen === null || chosen === 'default') return { main: chosen, stand: same[0].deviceId };
  return chosen === same[0].deviceId ? { main: chosen, stand: 'default' } : null;
}

type Deliver = (samples: Float32Array, rate: number, endedAt: number) => void;
export interface Reading {
  /** Stops both at once. */
  (): void;
  /** Closes the stand-in alone (before the same microphone is asked for again). */
  uncover(): void;
  /** The stand-in is heard at this moment. */
  readonly covered: boolean;
  /** The echo-cancelling stream ended before it was heard: this one, asked for again, takes its place (the stand-in goes on until it is heard). */
  renew(track: MediaStreamTrack | undefined): void;
}

/** `track`: the echo-cancelling one. `stand`: the stand-in, already open; this reading owns it from here and closes it. */
export function readCovered(track: MediaStreamTrack | undefined, stand: MediaStream | null, herSoundUntil: () => number, deliver: Deliver, failed: () => void): Reading | null {
  let live = true, heard = false, stopStand: (() => void) | null = null, giveUp: ReturnType<typeof setTimeout> | undefined;
  let standUntil = -Infinity; // how far the stand-in's sound has been dealt with
  let waiting: { samples: Float32Array; rate: number; endedAt: number }[] | null = null, from = 0;
  const close = () => stand?.getTracks().forEach(one => one.stop());
  /** The change: the stand-in closes, and from here on only the cancelling one (what it brought while the change waited goes out now). */
  const uncover = () => {
    clearTimeout(giveUp); stopStand?.(); stopStand = null; close();
    const held = waiting ?? []; waiting = null;
    for (const one of held) own(one.samples, one.rate, one.endedAt);
  };
  /** Of the cancelling stream: only what the stand-in has not dealt with (blocks of that time can still come, from a busy window). */
  const own = (samples: Float32Array, rate: number, endedAt: number) => {
    const rest = live ? soundSince(samples, rate, endedAt, standUntil) : null;
    if (rest) deliver(rest, rate, endedAt);
  };
  const follow = (one: MediaStreamTrack | undefined) => readMicrophone(one, (samples, rate, endedAt) => {
    if (!live) return;
    if (waiting) { waiting.push({ samples, rate, endedAt }); return; }
    if (heard) { own(samples, rate, endedAt); return; }
    heard = true; from = endedAt - samples.length / rate * 1000;
    waiting = [{ samples, rate, endedAt }];
    // The stand-in is behind where this one begins: a moment more of it, so that nothing is missing in between.
    if (stopStand && stand?.getAudioTracks()[0]?.readyState !== 'ended' && standUntil > -Infinity && standUntil < from) giveUp = setTimeout(uncover, COVER_HANDOVER_MS); else uncover();
  }, () => { live = false; uncover(); failed(); });
  let main = follow(track);
  if (!main) { close(); return null; }
  const read = stand && readMicrophone(stand.getAudioTracks()[0], (samples, rate, endedAt) => {
    if (!live || !stopStand) return;
    const fresh = soundSince(samples, rate, endedAt, standUntil);
    standUntil = Math.max(standUntil, endedAt);
    const clean = fresh && soundSince(fresh, rate, endedAt, herSoundUntil()); // while she sounds: until never ends, nothing is left
    if (clean) deliver(clean, rate, endedAt);
    if (heard && standUntil >= from) uncover();
  }, () => { stopStand?.(); stopStand = null; close(); if (heard) uncover(); });
  if (read) stopStand = read; else close();
  const off = () => { live = false; waiting = null; main?.(); uncover(); };
  return Object.defineProperties(off, { uncover: { value: uncover }, covered: { get: () => live && !heard && !!stopStand && stand?.getAudioTracks()[0]?.readyState !== 'ended' },
    renew: { value: (next: MediaStreamTrack | undefined) => { if (!live) return; main?.(); main = follow(next); } } }) as Reading;
}

/**
 * I-299: a little room around each instrument, made of arithmetic (no recorded impulse response, no files): four feedback combs with the
 * highs damped, then two all-passes (the Schroeder / Freeverb way; Schroeder 1962, Moorer 1979; written again here, no code copied), mixed in
 * under the dry sound. Each instrument has its own amount and room (a chip square is nearly dry, the cello has a hall). Deterministic: no
 * random numbers, so one text always sounds the same. Mono, in place, in slices so a window can be given back in between.
 */
import type { Instrument } from '../types';

export interface Room {
  /** How much of the room is mixed in (0 is dry). */
  wet: number;
  /** Seconds the room takes to die away by 60 dB. */
  rt60: number;
  /** The size of the room (1 is a middling one): scales the delays. */
  size: number;
  /** How quickly the highs die in the room (0 to 1; more is darker). */
  damp: number;
}

/** The room of each instrument (starting values from reading the waveforms; the user's ear decides). */
export const ROOMS: Readonly<Record<Instrument, Room>> = Object.freeze({
  square: { wet: 0.1, rt60: 0.25, size: 0.55, damp: 0.35 },
  ocarina: { wet: 0.22, rt60: 0.6, size: 1, damp: 0.45 },
  hum: { wet: 0.16, rt60: 0.45, size: 0.85, damp: 0.5 },
  cello: { wet: 0.24, rt60: 0.7, size: 1.1, damp: 0.35 },
});

const COMBS_44K = [1116, 1188, 1277, 1356];
const ALLPASS_44K = [556, 441];
/** How many seconds past the dry sound the room is still allowed to ring (the buffer is made this much longer). */
export const roomTailS = (room: Room): number => Math.min(0.16, room.rt60 * 0.25);

/** Mixes the room into `pcm` in place, yielding after every slice of samples. The room rings on only as far as the buffer goes: make it `roomTailS` longer. */
export function* addRoom(pcm: Float32Array, sampleRate: number, room: Room, slice = 8192): Generator<void, void, void> {
  const scale = sampleRate / 44100 * room.size;
  const combs = COMBS_44K.map(n => { const len = Math.max(8, Math.round(n * scale)); return { buf: new Float32Array(len), at: 0, len, store: 0, feedback: 10 ** (-3 * (len / sampleRate) / Math.max(0.05, room.rt60)) }; });
  const allpass = ALLPASS_44K.map(n => { const len = Math.max(4, Math.round(n * scale)); return { buf: new Float32Array(len), at: 0, len }; });
  const damp = Math.max(0, Math.min(0.95, room.damp));
  for (let from = 0; from < pcm.length; from += slice) {
    const to = Math.min(pcm.length, from + slice);
    for (let i = from; i < to; i++) {
      const x = pcm[i] * 0.03;
      let wet = 0;
      for (const c of combs) {
        const out = c.buf[c.at];
        c.store = out * (1 - damp) + c.store * damp;
        c.buf[c.at] = x + c.store * c.feedback;
        c.at = c.at + 1 === c.len ? 0 : c.at + 1;
        wet += out;
      }
      for (const a of allpass) {
        const buffered = a.buf[a.at], y = buffered - wet;
        a.buf[a.at] = wet + buffered * 0.5;
        a.at = a.at + 1 === a.len ? 0 : a.at + 1;
        wet = y;
      }
      pcm[i] += wet * room.wet * 8.5;
    }
    yield;
  }
}

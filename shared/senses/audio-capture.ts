import type { AudioReadingSource } from '../voice';

/** Finite, host-issued identities; none grants a renderer path or device choice. */
export interface ReadingCaptureToken {
  scopeId: string; source: AudioReadingSource; epoch: number; captureId: string;
}
export interface AudioCaptureDescriptor {
  id: string; source: AudioReadingSource; owner: 'controls' | 'pet'; revision: number;
  chat: boolean; dance: boolean; ambient: ReadingCaptureToken | null;
}
export interface AudioCaptureState {
  revision: number;
  slots: Record<AudioReadingSource, AudioCaptureDescriptor | null>;
  /** Sources whose rhythm is switched on but waits for the old capture's release: no slot yet, the switch still reads on. */
  waitingDance?: AudioReadingSource[];
}
const PHASES = ['ready', 'released', 'lost', 'speaker-asleep', 'speaker-awake'] as const;
export interface AudioCaptureAck {
  id: string; source: AudioReadingSource; revision: number;
  /** The two about the speaker: while the microphone is not heard yet, its window says whether that is because the speaker is not awake (src/senses/speaker-wait.ts). */
  phase: typeof PHASES[number];
  /** With 'lost' only: why it could not be opened, so it is not told as a disconnection. */
  why?: MicLostWhy;
  /** With 'ready' only: it is open and has brought no sound yet. 'ready' without it comes when it has (2026-12-30). */
  silent?: true;
}
export { MIC_DEFAULT_CHANGED } from '../foundation/mic-default-text';
export const MIC_LOST_WHYS = ['missing', 'denied', 'busy', 'changed'] as const;
export type MicLostWhy = typeof MIC_LOST_WHYS[number];
export interface AudioReadingPcm {
  token: ReadingCaptureToken; captureRevision: number; sequence: number; startedAtMs: number; pcm16: ArrayBuffer;
}
export interface AudioReadingPcmAck { accepted: boolean; reason?: string; segmentId?: string; }

const sources = ['system-audio', 'microphone'];
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128 && !/[\x00-\x1f\x7f]/.test(v);
const integer = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
function data(value: unknown, names: string[]): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== names.length || keys.some(k => typeof k !== 'string' || !names.includes(k))) return null;
  const out: Record<string, unknown> = {};
  for (const key of names) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d || !('value' in d)) return null;
    out[key] = d.value;
  }
  return out;
}
export function parseReadingCaptureToken(value: unknown): ReadingCaptureToken | null {
  const v = data(value, ['scopeId', 'source', 'epoch', 'captureId']);
  if (!v || !id(v.scopeId) || !sources.includes(v.source as string) || !integer(v.epoch) || v.epoch < 1 || !id(v.captureId)) return null;
  return { scopeId: v.scopeId, source: v.source as AudioReadingSource, epoch: v.epoch, captureId: v.captureId };
}
export function parseAudioCaptureAck(value: unknown): AudioCaptureAck | null {
  const why = !!value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'why');
  const silent = !why && !!value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'silent');
  const v = data(value, ['id', 'source', 'revision', 'phase', ...(why ? ['why'] : silent ? ['silent'] : [])]);
  if (!v || !id(v.id) || !sources.includes(v.source as string) || !integer(v.revision)
    || !(PHASES as readonly unknown[]).includes(v.phase)
    || silent && (v.phase !== 'ready' || v.silent !== true)
    || why && (v.phase !== 'lost' || !(MIC_LOST_WHYS as readonly unknown[]).includes(v.why))) return null;
  return { id: v.id, source: v.source as AudioReadingSource, revision: v.revision, phase: v.phase as AudioCaptureAck['phase'], ...(why ? { why: v.why as MicLostWhy } : {}), ...(silent ? { silent: true as const } : {}) };
}
export function parseAudioReadingPcm(value: unknown): AudioReadingPcm | null {
  const v = data(value, ['token', 'captureRevision', 'sequence', 'startedAtMs', 'pcm16']);
  const token = v && parseReadingCaptureToken(v.token);
  if (!v || !token || !integer(v.captureRevision) || !integer(v.sequence) || v.sequence < 1 || !integer(v.startedAtMs)
    || !(v.pcm16 instanceof ArrayBuffer) || !v.pcm16.byteLength || v.pcm16.byteLength % 2 || v.pcm16.byteLength > 384000) return null;
  return { token, captureRevision: v.captureRevision, sequence: v.sequence, startedAtMs: v.startedAtMs, pcm16: v.pcm16 };
}

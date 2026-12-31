/**
 * Unbound v1 step 3: where the user's voiceprint lives. One file in the profile directory:
 *
 *   voiceprint.json  { "version": 1, "enabled": boolean, "print"?: "<base64 of safeStorage-encrypted JSON>" }
 *
 * Only numbers (the mean of the user's own clips and two cut-offs from them), never a recording; encrypted with the system's secure
 * storage (Electron `safeStorage`, like the face check and the API keys). Without encryption nothing is enrolled (no plain-text
 * fallback). `deleteAll` removes the file. The switch itself is in the clear (it says nothing about a voice).
 *
 * 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md): a saved voiceprint that cannot be read now (no secure storage, decrypting
 * fails) is not "none": `load` says `locked`, and a save without a voiceprint keeps the encrypted one already in the file. Only
 * `deleteAll` removes it. Store operations run one after another, so a delete is never undone by a save that was under way.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readFirst, removeWhole } from '../../foundation/at-once';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import type { SecretStorage } from '../../settings';
import type { VoiceCalibration } from '../../../shared/senses/voiceprint';
import { VOICEPRINT_MODEL_SHAPE } from './manifest';

export const VOICEPRINT_DATA_FILE = 'voiceprint.json';

export interface Voiceprint { centroid: Float32Array; calibration: VoiceCalibration; clips: number; seconds: number; at: number }
/** `locked` (load only, set only when true): a voiceprint is saved but cannot be read now; it is kept and never written over. */
export interface VoiceprintData { enabled: boolean; print: Voiceprint | null; locked?: boolean }

export class VoiceprintEncryptionUnavailable extends Error {
  constructor() { super('secure storage is not available'); this.name = 'VoiceprintEncryptionUnavailable'; }
}
/** The file is there but could not be read: nothing is written over it. */
export class VoiceprintUnreadable extends Error {
  constructor() { super('the voiceprint file could not be read; it was left as it is'); this.name = 'VoiceprintUnreadable'; }
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function pack(print: Voiceprint): string {
  const v = Buffer.from(print.centroid.buffer, print.centroid.byteOffset, print.centroid.byteLength).toString('base64');
  return JSON.stringify({ v, r: print.calibration.reject, a: print.calibration.accept, c: print.clips, s: print.seconds, t: Math.round(print.at) });
}

function unpack(text: string): Voiceprint | null {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (!raw || typeof raw !== 'object' || typeof raw.v !== 'string' || !finite(raw.r) || !finite(raw.a) || !finite(raw.c) || !finite(raw.s) || !finite(raw.t)) return null;
  const bytes = Buffer.from(raw.v, 'base64');
  if (bytes.byteLength !== VOICEPRINT_MODEL_SHAPE.embedding * 4) return null;
  const centroid = new Float32Array(VOICEPRINT_MODEL_SHAPE.embedding);
  new Uint8Array(centroid.buffer).set(bytes);
  if (!centroid.every(Number.isFinite)) return null;
  return { centroid, calibration: { reject: raw.r, accept: raw.a }, clips: raw.c, seconds: raw.s, at: raw.t };
}

export class VoiceprintDataStore {
  readonly file: string;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(directory: string, private readonly secret: SecretStorage, private readonly write: AtomicFileWriter = atomicWriteFile) {
    this.file = path.join(directory, VOICEPRINT_DATA_FILE);
  }

  get encryptionAvailable(): boolean { try { return this.secret.isEncryptionAvailable(); } catch { return false; } }

  /** Missing or broken data reads as "off, nothing enrolled"; a file that cannot be read now, or a print that cannot be decrypted, as `locked` (never throws). */
  async load(): Promise<VoiceprintData> {
    let text: string;
    try { text = await readFile(this.file, 'utf8'); }
    catch (error) { return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? { enabled: false, print: null } : { enabled: false, print: null, locked: true }; }
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return { enabled: false, print: null }; }
    if (!raw || typeof raw !== 'object') return { enabled: false, print: null };
    const record = raw as Record<string, unknown>;
    const enabled = record.version === 1 && record.enabled === true;
    let print: Voiceprint | null = null;
    if (typeof record.print === 'string' && this.encryptionAvailable) {
      try { print = unpack(this.secret.decryptString(Buffer.from(record.print, 'base64'))); } catch { print = null; }
    }
    return typeof record.print === 'string' && !print ? { enabled, print, locked: true } : { enabled, print };
  }

  /**
   * Throws VoiceprintEncryptionUnavailable when there is a print to save and no secure storage. Without a print, the encrypted one already
   * in the file is kept (VoiceprintUnreadable, nothing written, when the file cannot be read to find out).
   */
  save(data: VoiceprintData): Promise<void> {
    return this.serial(async () => {
      const record: Record<string, unknown> = { version: 1, enabled: data.enabled };
      if (data.print) {
        if (!this.encryptionAvailable) throw new VoiceprintEncryptionUnavailable();
        record.print = this.secret.encryptString(pack(data.print)).toString('base64');
      } else {
        const kept = await this.savedPrint();
        if (kept !== null) record.print = kept;
      }
      await this.write(this.file, JSON.stringify(record) + '\n');
    });
  }

  /** One-click delete (and 「把已经记下的也删掉」): the whole file goes (switch off, nothing enrolled). */
  deleteAll(): Promise<void> { return this.serial(() => removeWhole(this.file)); }

  /** The encrypted voiceprint as the file holds it now (never decrypted here), or null when there is none. */
  // readFirst: a delete asked while this save is under way waits behind this reading, also when Windows is ending the session.
  private async savedPrint(): Promise<string | null> {
    let text: string;
    try { text = await readFirst(this.file); }
    catch (error) { if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null; throw new VoiceprintUnreadable(); }
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return null; }
    const print = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).print : undefined;
    return typeof print === 'string' ? print : null;
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

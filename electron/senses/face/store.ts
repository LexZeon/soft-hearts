/**
 * I-135: where the user's face embeddings live. One file in the profile directory:
 *
 *   face-check.json  { "version": 1, "enabled": boolean, "faces"?: "<base64 of safeStorage-encrypted JSON>" }
 *
 * Only numbers, never a picture; encrypted with the system's secure storage (Electron `safeStorage`, like the API keys in
 * electron/settings/settings.ts). When encryption is not available nothing is enrolled (no plain-text fallback). `deleteAll` removes
 * the file. The switch itself is saved in the same file in the clear (it says nothing about a face).
 *
 * 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, the voiceprint's twin): enrolled faces that cannot be read now (no secure
 * storage, decrypting fails) are not "none": `load` says `locked`, and a save without faces keeps the encrypted ones already in the file.
 * Only `deleteAll` removes them. Store operations run one after another, so a delete is never undone by a save that was under way.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readFirst, removeWhole } from '../../foundation/at-once';
import { atomicWriteFile, type AtomicFileWriter } from '../../foundation/atomic-file';
import type { SecretStorage } from '../../settings';
import type { EnrolledFace } from './enrolment';
import { EMBEDDING_SIZE } from './score';

export const FACE_DATA_FILE = 'face-check.json';
const MAX_FACES = 64;

/** `locked` (load only, set only when true): faces are saved but cannot be read now; they are kept and never written over. */
export interface FaceData { enabled: boolean; faces: EnrolledFace[]; locked?: boolean }

export class FaceEncryptionUnavailable extends Error {
  constructor() { super('secure storage is not available'); this.name = 'FaceEncryptionUnavailable'; }
}
/** The file is there but could not be read: nothing is written over it. */
export class FaceDataUnreadable extends Error {
  constructor() { super('the face file could not be read; it was left as it is'); this.name = 'FaceDataUnreadable'; }
}

function packFaces(faces: readonly EnrolledFace[]): string {
  return JSON.stringify(faces.map(face => ({ v: Buffer.from(face.vector.buffer, face.vector.byteOffset, face.vector.byteLength).toString('base64'), s: face.source, t: Math.round(face.at) })));
}

function unpackFaces(text: string): EnrolledFace[] {
  const raw = JSON.parse(text) as unknown;
  if (!Array.isArray(raw)) return [];
  const faces: EnrolledFace[] = [];
  for (const item of raw.slice(0, MAX_FACES)) {
    if (!item || typeof item !== 'object') continue;
    const { v, s, t } = item as Record<string, unknown>;
    if (typeof v !== 'string' || (s !== 'enrol' && s !== 'auto') || typeof t !== 'number' || !Number.isFinite(t)) continue;
    const bytes = Buffer.from(v, 'base64');
    if (bytes.byteLength !== EMBEDDING_SIZE * 4) continue;
    const vector = new Float32Array(EMBEDDING_SIZE);
    new Uint8Array(vector.buffer).set(bytes);
    if (!vector.every(Number.isFinite)) continue;
    faces.push({ vector, source: s, at: t });
  }
  return faces;
}

export class FaceDataStore {
  readonly file: string;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(directory: string, private readonly secret: SecretStorage, private readonly write: AtomicFileWriter = atomicWriteFile) {
    this.file = path.join(directory, FACE_DATA_FILE);
  }

  get encryptionAvailable(): boolean {
    try { return this.secret.isEncryptionAvailable(); } catch { return false; }
  }

  /** Missing or broken data reads as "off, nothing enrolled"; a file that cannot be read now, or faces that cannot be decrypted, as `locked` (never throws). */
  async load(): Promise<FaceData> {
    let text: string;
    try { text = await readFile(this.file, 'utf8'); }
    catch (error) { return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? { enabled: false, faces: [] } : { enabled: false, faces: [], locked: true }; }
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return { enabled: false, faces: [] }; }
    if (!raw || typeof raw !== 'object') return { enabled: false, faces: [] };
    const record = raw as Record<string, unknown>;
    const enabled = record.version === 1 && record.enabled === true;
    let faces: EnrolledFace[] = [];
    if (typeof record.faces === 'string' && this.encryptionAvailable) {
      try { faces = unpackFaces(this.secret.decryptString(Buffer.from(record.faces, 'base64'))); } catch { faces = []; }
    }
    return typeof record.faces === 'string' && !faces.length ? { enabled, faces, locked: true } : { enabled, faces };
  }

  /**
   * Throws FaceEncryptionUnavailable when there are faces to save and no secure storage. Without faces, the encrypted ones already in the
   * file are kept (FaceDataUnreadable, nothing written, when the file cannot be read to find out).
   */
  save(data: FaceData): Promise<void> {
    return this.serial(async () => {
      const record: Record<string, unknown> = { version: 1, enabled: data.enabled };
      if (data.faces.length) {
        if (!this.encryptionAvailable) throw new FaceEncryptionUnavailable();
        record.faces = this.secret.encryptString(packFaces(data.faces.slice(0, MAX_FACES))).toString('base64');
      } else {
        const kept = await this.savedFaces();
        if (kept !== null) record.faces = kept;
      }
      await this.write(this.file, JSON.stringify(record) + '\n');
    });
  }

  /** One-click delete: the whole file goes (switch off, nothing enrolled). */
  deleteAll(): Promise<void> {
    return this.serial(() => removeWhole(this.file));
  }

  /** The encrypted faces as the file holds them now (never decrypted here), or null when there are none. */
  // readFirst: a delete asked while this save is under way waits behind this reading, also when Windows is ending the session.
  private async savedFaces(): Promise<string | null> {
    let text: string;
    try { text = await readFirst(this.file); }
    catch (error) { if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null; throw new FaceDataUnreadable(); }
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return null; }
    const faces = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).faces : undefined;
    return typeof faces === 'string' ? faces : null;
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

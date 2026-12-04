/**
 * The soft layer's settings (I-238 + I-256, shared/stage/deform-settings.ts): one file beside the settings, presentation only. Every value is
 * validated and clamped on the way in and on load; a missing, unreadable or unknown file means everything off, and reading never creates one.
 */
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { defaultDeformSettings, normalizeDeformSettings, type DeformSettings } from '../../shared/stage/deform-settings';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';

export const DEFORM_SETTINGS_FILE = 'deform-settings.json';
const MAX_FILE_BYTES = 64_000;

export class DeformSettingsStore {
  private value = defaultDeformSettings();
  private pending: Promise<void> = Promise.resolve();

  constructor(private readonly directory: string, private readonly writeAtomic: AtomicFileWriter = atomicWriteFile) {}

  get current(): DeformSettings { return structuredClone(this.value); }

  load(): Promise<DeformSettings> {
    return this.enqueue(async () => {
      this.value = defaultDeformSettings();
      try {
        const file = path.join(this.directory, DEFORM_SETTINGS_FILE), info = await stat(file);
        if (info.isFile() && info.size <= MAX_FILE_BYTES) {
          const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
          if ((raw as { version?: unknown } | null)?.version === 1) this.value = normalizeDeformSettings(raw);
        }
      } catch { /* missing or unreadable: off */ }
      return this.current;
    });
  }

  /** A partial update on the last committed value; returns what was stored. */
  persist(input: unknown): Promise<DeformSettings> {
    const snapshot = structuredClone(input ?? {});
    return this.enqueue(async () => {
      const next = normalizeDeformSettings(snapshot, this.value);
      await mkdir(this.directory, { recursive: true });
      await this.writeAtomic(path.join(this.directory, DEFORM_SETTINGS_FILE), JSON.stringify(next, null, 2));
      this.value = next;
      return this.current;
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => undefined, () => undefined); // a failed write rejects its caller, never the next one
    return result;
  }
}

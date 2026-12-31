import { makeFolder } from '../foundation/at-once';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeMusicSettings, type MusicSettings } from '../../shared/senses/music-settings';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { KeptFields, splitUnknownFields } from '../foundation/unknown-fields';
import { UnreadableSidecar, fieldsOf } from '../foundation/unreadable-sidecar';

const FILE_FIELDS = { version: true, settings: fieldsOf(normalizeMusicSettings(undefined)) } as const;
/**
 * Independent of the legacy settings file rewritten by the fixed delivery. A file this version cannot use is copied aside before the first save
 * over it; fields a newer version added are written back (electron/foundation/unreadable-sidecar.ts).
 */
export class MusicSettingsStore {
  private value = normalizeMusicSettings(undefined);
  private pending: Promise<void> = Promise.resolve();
  private kept = KeptFields.none;
  private readonly aside: UnreadableSidecar;
  constructor(private readonly filePath: string, private readonly writeAtomic: AtomicFileWriter = atomicWriteFile) { this.aside = new UnreadableSidecar(filePath); }
  get current(): MusicSettings { return { ...this.value }; }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }
  load(): Promise<MusicSettings> {
    return this.enqueue(async () => {
      let next = normalizeMusicSettings(undefined);
      this.kept = KeptFields.none; this.aside.clear();
      try {
        const raw: unknown = JSON.parse(await readFile(this.filePath, 'utf8'));
        if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'version' in raw && raw.version === 1
          && 'settings' in raw && raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)) {
          next = normalizeMusicSettings(raw.settings);
          this.kept = splitUnknownFields(raw as Record<string, unknown>, FILE_FIELDS, { label: path.basename(this.filePath) }).kept;
        } else this.aside.owe();
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.aside.owe(); } // a missing or malformed one: the default
      this.value = next;
      return this.current;
    });
  }
  persist(input: unknown): Promise<MusicSettings> {
    // Capture only a setting primitive before waiting for another commit.
    const field = (key: string) => input && typeof input === 'object' && !Array.isArray(input) && Object.hasOwn(input, key)
      ? (input as Record<string, unknown>)[key] : undefined;
    const strength = field('strength'), alwaysDance = field('alwaysDance');
    const snapshot = { strength: typeof strength === 'number' ? strength : undefined,
      alwaysDance: typeof alwaysDance === 'boolean' ? alwaysDance : undefined };
    return this.enqueue(async () => {
      const next = normalizeMusicSettings(snapshot, this.value);
      await makeFolder(path.dirname(this.filePath));
      await this.aside.keep();
      await this.writeAtomic(this.filePath, JSON.stringify(this.kept.writeInto({ version: 1, settings: next }), null, 2));
      this.value = next;
      return this.current;
    });
  }
}

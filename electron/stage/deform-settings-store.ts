/**
 * The soft layer's settings (I-238 + I-256, shared/stage/deform-settings.ts): one file beside the settings, presentation only. Every value is
 * validated and clamped on the way in and on load; a missing, unreadable or unknown file means everything off, and reading never creates one. A file this version cannot use is
 * copied aside before the first save over it; fields a newer version added are written back (electron/foundation/unreadable-sidecar.ts).
 */
import { makeFolder } from '../foundation/at-once';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { defaultDeformSettings, normalizeDeformSettings, type DeformSettings } from '../../shared/stage/deform-settings';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { KeptFields, splitUnknownFields } from '../foundation/unknown-fields';
import { UnreadableSidecar, fieldsOf } from '../foundation/unreadable-sidecar';

export const DEFORM_SETTINGS_FILE = 'deform-settings.json';
const MAX_FILE_BYTES = 64_000;

export class DeformSettingsStore {
  private value = defaultDeformSettings();
  private pending: Promise<void> = Promise.resolve();
  private kept = KeptFields.none;
  private readonly aside: UnreadableSidecar;

  constructor(private readonly directory: string, private readonly writeAtomic: AtomicFileWriter = atomicWriteFile) {
    this.aside = new UnreadableSidecar(path.join(directory, DEFORM_SETTINGS_FILE));
  }

  get current(): DeformSettings { return structuredClone(this.value); }
  /** Off now after having been on (kept in the file): somebody's choice, which the early features leave alone. */
  private turned = false;
  get switched(): boolean { return this.turned; }

  load(): Promise<DeformSettings> {
    return this.enqueue(async () => {
      this.value = defaultDeformSettings(); this.kept = KeptFields.none; this.aside.clear(); this.turned = false;
      try {
        const file = path.join(this.directory, DEFORM_SETTINGS_FILE), info = await stat(file);
        const raw: unknown = info.isFile() && info.size <= MAX_FILE_BYTES ? JSON.parse(await readFile(file, 'utf8')) : null;
        if ((raw as { version?: unknown } | null)?.version === 1) {
          this.value = normalizeDeformSettings(raw);
          this.turned = (raw as { switched?: unknown }).switched === true;
          this.kept = splitUnknownFields(raw as Record<string, unknown>, fieldsOf(this.value, { switched: true }), { label: DEFORM_SETTINGS_FILE }).kept;
        } else this.aside.owe();
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.aside.owe(); } // missing or unreadable: off
      return this.current;
    });
  }

  /** A partial update on the last committed value; returns what was stored. */
  persist(input: unknown): Promise<DeformSettings> {
    const snapshot = structuredClone(input ?? {});
    return this.enqueue(async () => {
      const next = normalizeDeformSettings(snapshot, this.value);
      await makeFolder(this.directory);
      await this.aside.keep();
      const turned = !next.enabled && (this.turned || this.value.enabled); // off after having been on: somebody's choice
      await this.writeAtomic(path.join(this.directory, DEFORM_SETTINGS_FILE), JSON.stringify(this.kept.writeInto(turned ? { ...next, switched: true } : next), null, 2));
      this.value = next; this.turned = turned;
      return this.current;
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => undefined, () => undefined); // a failed write rejects its caller, never the next one
    return result;
  }
}

/**
 * R01 物理调参台: the per-model physics tuning the user saved in the lab ("保存为这个模型的设置"), one sidecar beside the settings
 * (physics-tuning.json). Keyed only by the model's content hash (the same identity as the model profile cache); it holds multipliers
 * and knobs, never paths, names or model bytes. Not part of any character card or its export (data map: cardExport 'never').
 * "恢复原样" removes the model's entry; with no entry the companion's physics is exactly as without the lab. Every value is validated and
 * clamped on the way in and on load (shared/stage/physics-tuning.ts). Missing or unreadable file: no tuning, and nothing is created. A file (or a
 * row, or a field) this version cannot use is copied aside before the first save over it (electron/foundation/unreadable-sidecar.ts).
 */
import { makeFolder } from '../foundation/at-once';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { normalizeModelPhysicsTuning, type ModelPhysicsTuning } from '../../shared/stage/physics-tuning';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { UnreadableSidecar, losesFields } from '../foundation/unreadable-sidecar';

export const PHYSICS_TUNING_FILE = 'physics-tuning.json';
/** Every entry is the user's own hand (关掉不等于删掉): none is dropped for a newer one; at this ceiling the new one is refused. */
export const MAX_TUNED_MODELS = 256;
export const PHYSICS_TUNING_FULL = '手调过物理的模型已经到上限了，这一个没有保存。在某个用不上的模型上点「恢复原样」就能腾出位置。';
const MAX_FILE_BYTES = 16_000_000;
const isKey = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

interface Stored { version: 1; models: { modelKey: string; tuning: ModelPhysicsTuning }[] }

export class PhysicsTuningStore {
  private readonly file: string;
  private readonly models = new Map<string, ModelPhysicsTuning>();
  private readonly aside: UnreadableSidecar;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(directory: string, private readonly writeAtomic: AtomicFileWriter = atomicWriteFile) {
    this.file = path.join(directory, PHYSICS_TUNING_FILE);
    this.aside = new UnreadableSidecar(this.file);
  }

  load(): Promise<void> {
    return this.serialize(async () => {
      this.models.clear(); this.aside.clear();
      try {
        const info = await stat(this.file);
        if (!info.isFile() || info.size > MAX_FILE_BYTES) { this.aside.owe(); return; }
        const raw = JSON.parse(await readFile(this.file, 'utf8')) as Partial<Stored>;
        if (raw?.version !== 1 || !Array.isArray(raw.models)) { this.aside.owe(); return; }
        for (const row of raw.models) {
          const tuning = normalizeModelPhysicsTuning(row?.tuning);
          if (isKey(row?.modelKey) && tuning) this.models.set(row.modelKey, tuning);
        }
        if (losesFields(raw, this.stored(this.models))) this.aside.owe();
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.aside.owe(); } // missing or unreadable: no model has a tuning
    });
  }

  /** The models with a saved tuning. */
  keys(): string[] { return [...this.models.keys()]; }

  get(key: string | null | undefined): ModelPhysicsTuning | null {
    if (!isKey(key)) return null;
    const tuning = this.models.get(key);
    return tuning ? structuredClone(tuning) : null;
  }

  /** Validates (clamps) and saves one model's tuning; returns what was stored. */
  set(key: string, input: unknown): Promise<ModelPhysicsTuning> {
    if (!isKey(key)) return Promise.reject(new Error('物理调参需要当前模型的内容身份。'));
    if (!normalizeModelPhysicsTuning(input)) return Promise.reject(new Error('物理调参的数据不对。'));
    return this.serialize(() => this.put(key, input));
  }

  /**
   * Read, change and write back one model's tuning as one step: two writers of one layer each (the two jelly switches) must not each
   * start from the old copy. `next` gets what is stored at its turn (a copy); undefined: nothing changes; null: the tuning goes.
   */
  change(key: string, next: (current: ModelPhysicsTuning | null) => unknown): Promise<void> {
    if (!isKey(key)) return Promise.reject(new Error('物理调参需要当前模型的内容身份。'));
    return this.serialize(async () => {
      const stored = this.models.get(key), value = next(stored ? structuredClone(stored) : null);
      if (value === undefined) return;
      if (value === null) { if (stored) { const rest = new Map(this.models); rest.delete(key); await this.write(rest); } return; }
      await this.put(key, value);
    });
  }

  private async put(key: string, input: unknown): Promise<ModelPhysicsTuning> {
    const tuning = normalizeModelPhysicsTuning(input);
    if (!tuning) throw new Error('物理调参的数据不对。');
    const next = new Map(this.models); next.delete(key); next.set(key, tuning);
    // A file over MAX_FILE_BYTES would not be read at all next time, so it is refused the same way.
    if (next.size > Math.max(MAX_TUNED_MODELS, this.models.size) || Buffer.byteLength(JSON.stringify(this.stored(next), null, 1)) > MAX_FILE_BYTES) throw new Error(PHYSICS_TUNING_FULL);
    await this.write(next);
    return structuredClone(tuning);
  }

  /** "恢复原样": the model goes back to running exactly as without the lab. True when there was something to remove. */
  remove(key: string): Promise<boolean> {
    if (!isKey(key)) return Promise.resolve(false);
    return this.serialize(async () => {
      if (!this.models.has(key)) return false;
      const next = new Map(this.models); next.delete(key);
      await this.write(next);
      return true;
    });
  }

  async flush(): Promise<void> { await this.queue; }

  private async write(next: Map<string, ModelPhysicsTuning>): Promise<void> {
    await makeFolder(path.dirname(this.file));
    await this.aside.keep();
    await this.writeAtomic(this.file, JSON.stringify(this.stored(next), null, 1));
    this.models.clear();
    for (const [key, tuning] of next) this.models.set(key, tuning);
  }

  private stored(models: ReadonlyMap<string, ModelPhysicsTuning>): Stored {
    return { version: 1, models: [...models].map(([modelKey, tuning]) => ({ modelKey, tuning })) };
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.queue.then(operation, operation); this.queue = pending.catch(() => {}); return pending;
  }
}

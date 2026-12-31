import { makeFolder } from '../foundation/at-once';
import { readFile } from 'node:fs/promises';
import path from "node:path";
import {
  normalizeModelPhysicsSettings,
  type ModelPhysicsSettings,
} from "../../shared/stage/model-physics";
import { atomicWriteFile, type AtomicFileWriter } from "../foundation/atomic-file";
import { KeptFields, splitUnknownFields } from "../foundation/unknown-fields";
import { UnreadableSidecar, fieldsOf } from "../foundation/unreadable-sidecar";

function ownField(value: unknown, key: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}

/** Capture only setting primitives before an update waits behind another write. */
function updateSnapshot(input: unknown): unknown {
  const part = (key: "hair" | "chest") => {
    const value = ownField(input, key);
    const enabled = ownField(value, "enabled");
    const strength = ownField(value, "strength");
    return {
      enabled: typeof enabled === "boolean" ? enabled : undefined,
      strength: typeof strength === "number" ? strength : undefined,
    };
  };
  const quality = ownField(input, "quality");
  return {
    hair: part("hair"),
    chest: part("chest"),
    quality: typeof quality === "string" ? quality : undefined,
  };
}

/**
 * What this file holds: the three switches and nothing else. What the host adds for the windows (the per-model tuning, the soft layer, 碰了才软)
 * has a file or a sender of its own and never comes from here; found in the file, it is somebody else's field: kept in place, not read (review c641 6, 7).
 */
const switchesOf = ({ hair, chest, quality }: ModelPhysicsSettings): ModelPhysicsSettings => ({ hair, chest, quality });
const FILE_FIELDS = { hairSwitched: true, version: true, settings: fieldsOf(switchesOf(normalizeModelPhysicsSettings(undefined))) } as const;

/**
 * Host-owned sidecar, independent of settings.json understood by older builds.
 * The host supplies its file path; the stored schema contains presentation
 * settings only. Reading missing or invalid data never creates a new file. A file this
 * version cannot use is copied aside before the first save over it; fields a newer
 * version added are written back (electron/foundation/unreadable-sidecar.ts).
 */
export class ModelPhysicsSettingsStore {
  private value = normalizeModelPhysicsSettings(undefined);
  private pending: Promise<void> = Promise.resolve();
  private kept = KeptFields.none;
  /** Hair physics is off after having been on (kept in the file): somebody's choice, which the early features leave alone. */
  private turned = false;
  get switched(): boolean { return this.turned; }
  private readonly aside: UnreadableSidecar;

  constructor(
    private readonly filePath: string,
    private readonly writeAtomic: AtomicFileWriter = atomicWriteFile,
  ) { this.aside = new UnreadableSidecar(filePath); }

  get current(): ModelPhysicsSettings {
    return structuredClone(this.value);
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    // A failed write rejects its caller but cannot poison later operations.
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }

  load(fallback?: unknown): Promise<ModelPhysicsSettings> {
    const fallbackSettings = switchesOf(normalizeModelPhysicsSettings(fallback));
    return this.enqueue(async () => {
      let next = fallbackSettings;
      this.kept = KeptFields.none; this.aside.clear(); this.turned = false;
      try {
        const raw: unknown = JSON.parse(await readFile(this.filePath, "utf8"));
        const settings = ownField(raw, "settings");
        if (ownField(raw, "version") === 1 && settings && typeof settings === "object" && !Array.isArray(settings)) {
          // A recognized sidecar takes precedence over the legacy main file.
          next = switchesOf(normalizeModelPhysicsSettings(settings));
          this.turned = ownField(raw, "hairSwitched") === true;
          this.kept = splitUnknownFields(raw as Record<string, unknown>, FILE_FIELDS, { label: path.basename(this.filePath) }).kept;
        } else this.aside.owe();
      } catch (error) {
        // Missing, unreadable or malformed data uses the explicitly supplied
        // migration fallback, otherwise both effects remain disabled.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.aside.owe();
      }
      this.value = next;
      return this.current;
    });
  }

  persist(input: unknown): Promise<ModelPhysicsSettings> {
    const snapshot = updateSnapshot(input);
    return this.enqueue(async () => {
      // Resolve partial updates against the last successfully committed value.
      const next = normalizeModelPhysicsSettings(snapshot, this.value); // both hold the three switches only
      const turned = !next.hair.enabled && (this.turned || this.value.hair.enabled); // off after having been on
      const data = JSON.stringify(this.kept.writeInto({ version: 1, settings: next, ...(turned ? { hairSwitched: true } : {}) }), null, 2);
      await makeFolder(path.dirname(this.filePath));
      await this.aside.keep();
      await this.writeAtomic(this.filePath, data);
      this.value = next; this.turned = turned;
      return this.current;
    });
  }
}

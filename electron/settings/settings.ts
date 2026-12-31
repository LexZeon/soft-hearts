import { MovedMotions } from './stage-model';
import { makeFolder } from '../foundation/at-once';
import { readFile, rename } from 'node:fs/promises';
import path from "node:path";
import type {
  AppSettings,
  AssetRef,
  VoiceInputConfig,
} from "../../shared/foundation/settings";
import { DEFAULT_SETTINGS } from "../../shared/foundation/defaults";
import { cleanInstrumentMigration } from "../../shared/foundation/instrument-migration";
import { cleanCardVoiceChoices } from "../../shared/foundation/card-voice-choice";
import { AssetRegistry } from "../foundation/assets";
import { migrateStoredSettings, validateSettings } from "./validation";
import { keepHostRecords, keepVoiceChoices } from "./host-records";
import { storedMemoryPin, withStoredMemoryPin } from "./memory-pin";
import { resolveTtsKey } from "../voice";
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { KeptFields, splitUnknownFields, type KnownFields } from '../foundation/unknown-fields';
import { UNREADABLE_SETTINGS_SAVE_REFUSED, settingsWereSetAside, unreadableSettingsDefaults, unreadableSettingsName, type UnreadableSettings } from './unreadable-settings';

import { KEY_SENTINEL } from "./key-sentinel";
import { LockedKeys } from "./locked-keys";
import { publicSettings } from "./public-settings";
import { validateSettingsSave } from "./save-form";
export { KEY_SENTINEL, publicSettings };
/**
 * Every settings.json field this version knows (docs/claude/2026-11-04-keep-unknown-fields.md); anything else a newer
 * version wrote is kept aside and written back, never used. A field listed here is read only by validateSettings and the
 * key handling below, exactly as before: the key ciphertexts and the plaintext key fields a validator drops stay dropped.
 * Add a new field here together with validateSettings (tests/keep-unknown-fields.test.ts checks every field it writes);
 * a field that is retired stays listed, so older files do not keep it forever. Asset references are whole values: their
 * own unknown parts would otherwise follow a different model or motion.
 */
export const SETTINGS_KNOWN_FIELDS: KnownFields = {
  version: true, model: true, motion: true, motionLayers: true,
  camera: { yaw: true, pitch: true, distance: true, targetY: true, targetX: true, targetZ: true, fov: true },
  provider: { kind: true, baseUrl: true, model: true, memoryModel: true, apiKey: true },
  persona: true,
  pet: { visible: true, alwaysOnTop: true, clickThrough: true, followMouse: true, fps: true, breath: true, scale: true,
    size: { width: true, height: true } },
  voice: { enabled: true, voiceURI: true, rate: true, volume: true, moodInfluence: true, firstChunk: true, pauseTalk: true, instrumentStyle: true },
  voiceInput: { baseUrl: true, model: true, language: true, apiKey: true, engine: true },
  tts: { provider: true, apiHost: true, region: true, model: true, voice: true, instruction: true, emotion: true, rate: true,
    apiKey: true, introduced: true, instrumentIntroduced: true, paidKeyFilled: true, styleBindings: true, fishApiKey: true, fishVoiceId: true, fishActingStyle: true, fishMonthlyCapUsd: true },
  agent: { workingDirectory: true, model: true, writable: true },
  innerLoop: true, proactiveTalk: true, callHangUpMin: true, callEarlyThink: true, selfLook: true, smileEyesOnReturn: true, easyStand: true, groundShadow: true, deleteShotsOnShareOff: true, waitForAnswer: true, experienceJournal: true, crisisRegion: true, appearance: true, headRhythm: true,
  instrumentVoiceMigration: true, // I-288: a whole value (its card voices are normalized by cleanInstrumentMigration)
  cardVoiceChoices: true, // Codex T-1773/T-1775: host-owned, a whole value (cleanCardVoiceChoices)
  apiKeyEncrypted: true, voiceInputApiKeyEncrypted: true, ttsApiKeyEncrypted: true, ttsFishApiKeyEncrypted: true,
  // Retired: the oldest profiles' persona, read once into the first card (electron/cards/gene-preinstalled-card.ts).
  systemPrompt: true,
};
export function resolveVoiceInputKey(
  next: VoiceInputConfig,
  previous?: VoiceInputConfig,
): VoiceInputConfig {
  if (next.apiKey !== KEY_SENTINEL) return next;
  return {
    ...next,
    apiKey: next.baseUrl === previous?.baseUrl ? previous.apiKey : "",
  };
}
export interface SecretStorage {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}
export interface PersistOptions {
  /** Only the settings save of the host: it may change the voice choices her cards have not dealt with (see persist). */
  writesVoiceChoices?: boolean;
  /** Only 恢复默认设置: a stored key goes with it, also one this run could not read. */
  forgetsLockedKeys?: boolean;
}

export class SettingsStore {
  readonly movedMotions = new MovedMotions();
  private value = structuredClone(DEFAULT_SETTINGS);
  /** What is stored, to read. Nobody assigns it: `update` writes, `hold` changes it for this run only. */
  get current(): AppSettings { return this.value; }
  /** Ciphertext of the retired chat-provider key, written back unchanged (see load()). */
  private retiredChatKey: string | undefined;
  /** The voice keys' ciphertexts this run could not read: written back unchanged (locked-keys.ts, c638-5). */
  private readonly locked = new LockedKeys();
  /** What a newer version wrote that this one does not know: written back by persist(), never read (unknown-fields.ts). */
  private kept = KeptFields.none;
  /**
   * 2026-11-26 (docs/claude/2026-11-26-update-blank-card.md): set by the bundled assets' start (electron/wiring/actions-wiring.ts) before
   * load(). Asked only when the saved stage model cannot be read: this install's copy of the same preinstalled model, or null (the stage
   * stays empty as before). A readable path and a user's own model are never replaced. settings.json is not rewritten here.
   */
  relocateUnreadableModel?: (storedPath: string) => Promise<AssetRef | null>;
  /** L-02 #2 (unreadable-settings.ts): what load() did with a settings.json it could not read; null when it read one or found none. */
  private problem: UnreadableSettings | null = null;
  get unreadable(): UnreadableSettings | null { return this.problem ? { ...this.problem } : null; }
  constructor(
    readonly directory: string,
    private secret: SecretStorage,
    readonly assets: AssetRegistry,
    private readonly writeAtomic: AtomicFileWriter = atomicWriteFile,
    private readonly log?: (line: string) => void,
  ) {}
  async load(): Promise<void> {
    await makeFolder(this.directory);
    this.kept = KeptFields.none;
    this.locked.forget();
    this.problem = null;
    const file = path.join(this.directory, "settings.json");
    let text: string;
    try { text = await readFile(file, "utf8"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") { // a new profile, or one set aside with nothing saved since
        if (await settingsWereSetAside(this.directory)) this.value = unreadableSettingsDefaults();
        return;
      }
      this.value = unreadableSettingsDefaults();
      // L-02 #2: there but not readable now (locked, no access): left as it is; persist() refuses to write over it this run.
      this.problem = { kind: "kept-in-place" };
      this.log?.("settings.json: cannot be read; kept in place, nothing is saved this run");
      return;
    }
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(text);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("settings.json is not an object");
    } catch {
      // L-02 #2: half written (a power cut, a killed write) or damaged. Read not, therefore not "no settings": set it aside.
      await this.setAside(file);
      this.value = unreadableSettingsDefaults();
      return;
    }
    // The retired OpenAI-compatible/Ollama chat key: kept byte-for-byte, never decrypted or used.
    this.retiredChatKey = typeof raw.apiKeyEncrypted === "string" ? raw.apiKeyEncrypted : undefined;
    try {
      // R29f: a version-1 file on the old default 30 fps moves to 60 once (validation.ts).
      const persisted = migrateStoredSettings(raw) as unknown as AppSettings;
      const previous = structuredClone(DEFAULT_SETTINGS);
      // I-288: the instrument voice move's record is the file's alone (a window's save never sets it): read here, carried by validateSettings.
      const migration = cleanInstrumentMigration((persisted as { instrumentVoiceMigration?: unknown }).instrumentVoiceMigration);
      if (migration) previous.instrumentVoiceMigration = migration;
      // T-1773/T-1775: the voice choices her cards have not dealt with yet are the file's alone too (shared/foundation/card-voice-choice.ts).
      const choices = cleanCardVoiceChoices((persisted as { cardVoiceChoices?: unknown }).cardVoiceChoices);
      if (choices) previous.cardVoiceChoices = choices;
      // I-222: where her memory is filed: the stored pin, or (a file from before 0.2.0) the model it is filed under today (memory-pin.ts).
      const pin = storedMemoryPin(persisted.provider);
      previous.provider.memoryModel = pin.model;
      if (typeof persisted.agent?.workingDirectory === "string")
        previous.agent.workingDirectory = persisted.agent.workingDirectory;
      for (const kind of ["model", "motion"] as const) {
        if (typeof persisted[kind]?.path === "string") {
          try {
            previous[kind] = await this.assets.register(persisted[kind]!.path);
          } catch {
            /* Moved or deleted local assets are not fatal. */
            if (kind === "model") previous.model = await this.relocateUnreadableModel?.(persisted.model!.path).catch(() => null) ?? null;
          }
        }
      }
      if (persisted.motionLayers && typeof persisted.motionLayers === "object") {
        previous.motionLayers = { gesture: null, expression: null };
        for (const layer of ["gesture", "expression"] as const) {
          const file = persisted.motionLayers[layer]?.path;
          if (typeof file !== "string" || path.extname(file).toLowerCase() !== ".vmd") continue;
          try {
            previous.motionLayers[layer] = await this.assets.register(file);
          } catch {
            /* Missing overlays clear only their own channel. */
          }
        }
      }
      this.value = validateSettings(persisted, previous);
      // The three voice keys: only ever from their ciphertexts (a plaintext field in the file never becomes a key). One that cannot be
      // read now (the system's secret storage is away, or the profile came from another computer) is held and written back as it is.
      this.locked.load(raw, this.value, this.secret);
      if (this.locked.size) this.log?.(`settings.json: ${this.locked.size} stored voice key(s) cannot be read now; kept as stored`);
      // Click-through keeps the saved choice across launches (穿透模式默认开启 — on by default, shared/foundation/defaults.ts).
      // Resuming it is safe: her body and the visible controls stay clickable (src/stage/pointer-passthrough.ts), and the tray and
      // Ctrl+Alt+P bring the window back. (It used to be forced off at every launch.)
      // Only a file this version could read keeps its unknown fields; `current` never sees them.
      const split = Array.isArray(raw) ? null : splitUnknownFields(raw, SETTINGS_KNOWN_FIELDS, { label: "settings.json", ...(this.log ? { log: this.log } : {}) });
      if (split) this.kept = split.kept;
      // I-222: a file from before the pin gets it written back now, before any window or channel save can change the chat model; nothing
      // else in the file changes. If the write fails the pin is still held here and rides on the next save (persist keeps it).
      // T-654: by a save's rules: no plaintext key (memory-pin.ts), no refused unknown field; the ciphertext fields as stored.
      if (pin.fresh && split) {
        try { await this.writeAtomic(path.join(this.directory, "settings.json"), JSON.stringify(this.kept.writeInto(withStoredMemoryPin(split.known, pin.model)), null, 2)); }
        catch { this.log?.("settings.json: memory pin not written yet; the next save writes it"); }
      }
    } catch {
      this.value = unreadableSettingsDefaults();
      this.kept = KeptFields.none;
      this.locked.forget(); // they stay in the file that is set aside
      // L-02 #2: parsed, but this version cannot use it: the defaults are used, the bytes are kept aside for the user.
      await this.setAside(file);
    }
  }
  /** L-02 #2: renames an unreadable settings.json out of the way; when that fails it stays in place and saves are refused. */
  private async setAside(file: string): Promise<void> {
    const keptAs = unreadableSettingsName(new Date());
    try {
      await rename(file, path.join(this.directory, keptAs));
      this.problem = { kind: "set-aside", keptAs };
      this.log?.(`settings.json: unreadable, kept as ${keptAs}; the defaults are used`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return; // gone meanwhile: nothing is there to overwrite
      this.problem = { kind: "kept-in-place" };
      this.log?.("settings.json: unreadable and could not be set aside; kept in place, nothing is saved this run");
    }
  }
  /** Every write of settings.json goes through this one line, in the order it was asked (DeepSeek c608 1.1: two writes in flight let the older snapshot land last). */
  private writes: Promise<unknown> = Promise.resolve();
  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.writes.then(job, job);
    this.writes = run.catch(() => undefined);
    return run;
  }
  /**
   * The one way to write settings.json: `change` gets the settings as they are when its turn comes and gives back what to store, so no caller can
   * put back an older copy it held while another write was on its way (review c641 5; there is no "write this whole value"). What the change
   * does not touch it takes from `current`. A change that throws writes nothing. Only the settings save of the host (`writesVoiceChoices`) may
   * change the voice choices her cards have not dealt with (cardVoiceChoices).
   */
  update(change: (current: AppSettings) => AppSettings, options: PersistOptions = {}): Promise<AppSettings> {
    return this.enqueue(() => this.persistNow(change(this.value), options));
  }
  /** The same for this run only: nothing is written (the next write carries it). */
  hold(change: (current: AppSettings) => AppSettings): Promise<void> {
    return this.enqueue(async () => { this.value = change(this.value); });
  }
  private async persistNow(next: AppSettings, options: PersistOptions): Promise<AppSettings> {
    if (this.problem?.kind === "kept-in-place") throw new Error(UNREADABLE_SETTINGS_SAVE_REFUSED); // L-02 #2
    if (!options.writesVoiceChoices) next = keepVoiceChoices(next, this.current);
    next = keepHostRecords(next, this.current); // what is the host's own (where her memory is filed, the voice move's record) no save takes away
    const data = structuredClone(next) as AppSettings & {
      apiKeyEncrypted?: string;
      voiceInputApiKeyEncrypted?: string;
      ttsApiKeyEncrypted?: string;
      ttsFishApiKeyEncrypted?: string;
    };
    // A stray renderer field can never become a stored key; only the old ciphertext survives.
    delete (data.provider as { apiKey?: unknown }).apiKey;
    if (this.retiredChatKey !== undefined) data.apiKeyEncrypted = this.retiredChatKey;
    const voiceKey = data.voiceInput?.apiKey;
    if (data.voiceInput) delete data.voiceInput.apiKey;
    if (voiceKey) {
      if (!this.secret.isEncryptionAvailable())
        throw new Error("系统密钥加密不可用，无法保存语音识别 API Key。");
      data.voiceInputApiKeyEncrypted = this.secret
        .encryptString(voiceKey)
        .toString("base64");
    }
    const ttsKey = data.tts?.apiKey;
    if (data.tts) delete data.tts.apiKey;
    if (ttsKey) {
      if (!this.secret.isEncryptionAvailable())
        throw new Error("系统密钥加密不可用，无法保存百炼语音 API Key。");
      data.ttsApiKeyEncrypted = this.secret.encryptString(ttsKey).toString("base64");
    }
    // I-070: Drama 3's key, encrypted apart from Bailian's. A redacted value is never stored as a key: it means the saved one.
    let fishKey = data.tts?.fishApiKey;
    if (fishKey === KEY_SENTINEL) fishKey = this.current.tts?.fishApiKey === KEY_SENTINEL ? "" : this.current.tts?.fishApiKey;
    if (data.tts) delete data.tts.fishApiKey;
    if (fishKey) {
      if (!this.secret.isEncryptionAvailable())
        throw new Error("系统密钥加密不可用，无法保存 Drama 3（Fish Audio）的 API Key。");
      data.ttsFishApiKeyEncrypted = this.secret.encryptString(fishKey).toString("base64");
    }
    if (next.tts && next.tts.fishApiKey === KEY_SENTINEL) next = { ...next, tts: { ...next.tts, fishApiKey: fishKey ?? "" } };
    if (!options.forgetsLockedKeys) this.locked.writeInto(data, next);
    const file = path.join(this.directory, "settings.json");
    // A save (from any window or the internal channel) can never add an unknown field: validateSettings drops them; only
    // the ones the file itself had come back.
    await this.writeAtomic(file, JSON.stringify(this.kept.writeInto(data), null, 2));
    this.locked.written(data); // a key typed now, or one whose service moved to another address, replaced the one held
    this.value = next;
    return publicSettings(next);
  }
  save(value: unknown): Promise<AppSettings> {
    return this.update(current => {
      const next = validateSettingsSave(value, current); // L-04: a malformed field keeps the stored value (save-form.ts)
      if (next.voiceInput) next.voiceInput = resolveVoiceInputKey(next.voiceInput, current.voiceInput);
      if (next.tts) next.tts = resolveTtsKey(next.tts, current.tts);
      return next;
    });
  }
}

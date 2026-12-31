// c638-5 (docs/claude/2026-12-24-audit-c637-638-settings.md): a voice key that is in settings.json but cannot be decrypted in this run (the
// system's secret storage is not available, or refuses: a locked keychain, a profile from another computer) is not "no key". Its ciphertext is
// held here and every save writes it back byte for byte, so the key is there again once the storage is. It is never decrypted, shown, logged or
// used in the meantime: the windows see no key, as before.
// What still ends it, by the rules a readable key has: a new key typed over it; its service moved to another address (a key never follows to
// another server, resolveVoiceInputKey / resolveTtsKey); 恢复默认设置. An empty field in a window's form does not: the window was never shown one.
import type { AppSettings } from "../../shared/foundation/settings";

interface KeyPlace {
  /** The ciphertext's field in settings.json. */
  readonly field: "voiceInputApiKeyEncrypted" | "ttsApiKeyEncrypted" | "ttsFishApiKeyEncrypted";
  put(settings: AppSettings, key: string): void;
  /** Where the key may be sent: it stays only while this stays. null: the section is not there. */
  service(settings: AppSettings): string | null;
}
const PLACES: readonly KeyPlace[] = [
  { field: "voiceInputApiKeyEncrypted", put: (s, key) => { if (s.voiceInput) s.voiceInput.apiKey = key; },
    service: s => s.voiceInput ? JSON.stringify([s.voiceInput.baseUrl]) : null },
  { field: "ttsApiKeyEncrypted", put: (s, key) => { if (s.tts) s.tts.apiKey = key; },
    service: s => s.tts ? JSON.stringify([s.tts.apiHost, s.tts.region]) : null },
  // I-070: Drama 3 has one fixed address.
  { field: "ttsFishApiKeyEncrypted", put: (s, key) => { if (s.tts) s.tts.fishApiKey = key; }, service: s => s.tts ? "fish" : null },
];
type Ciphertexts = Partial<Record<KeyPlace["field"], string>>;

export class LockedKeys {
  private held = new Map<KeyPlace["field"], { ciphertext: string; service: string }>();
  /** How many keys are held (for the developer log; never which value). */
  get size(): number { return this.held.size; }
  forget(): void { this.held.clear(); }

  /** Puts the decrypted keys of the file into `settings` ('' for none), and holds those that are there but cannot be read. */
  load(raw: Record<string, unknown>, settings: AppSettings, secret: { isEncryptionAvailable(): boolean; decryptString(value: Buffer): string }): void {
    this.forget();
    for (const place of PLACES) {
      place.put(settings, "");
      const ciphertext = raw[place.field], service = place.service(settings);
      if (typeof ciphertext !== "string" || !ciphertext || service === null) continue;
      try {
        if (secret.isEncryptionAvailable()) { place.put(settings, secret.decryptString(Buffer.from(ciphertext, "base64"))); continue; }
      } catch { /* held below */ }
      this.held.set(place.field, { ciphertext, service });
    }
  }

  /** Puts the held ciphertexts into what is about to be written, except where it has a key of its own or the service moved. */
  writeInto(data: Ciphertexts, next: AppSettings): void {
    for (const place of PLACES) {
      const held = this.held.get(place.field);
      if (held && data[place.field] === undefined && place.service(next) === held.service) data[place.field] = held.ciphertext;
    }
  }

  /** `data` is on the disk: only what it still holds is held. */
  written(data: Ciphertexts): void {
    for (const [field, held] of [...this.held]) if (data[field] !== held.ciphertext) this.held.delete(field);
  }
}

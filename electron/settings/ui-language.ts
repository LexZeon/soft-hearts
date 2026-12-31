import { makeFolder } from '../foundation/at-once';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { KeptFields, splitUnknownFields } from '../foundation/unknown-fields';
import { UnreadableSidecar } from '../foundation/unreadable-sidecar';
import { parseUiLanguagePreference, resolveUiLanguage, type UiLanguage, type UiLanguagePreference, type UiLanguageView } from '../../shared/foundation/ui-language';

/**
 * Separate sidecar so older complete deliveries can keep writing legacy AppSettings safely. A file this version cannot use is copied aside
 * before the first choice over it; fields a newer version added are written back (electron/foundation/unreadable-sidecar.ts).
 */
export class UiLanguageStore {
  private preference: UiLanguagePreference = 'system';
  private language: UiLanguage;
  private notice: UiLanguageView['notice'];
  private pending: Promise<void> = Promise.resolve();
  private kept = KeptFields.none;
  private readonly aside: UnreadableSidecar;
  constructor(private readonly file: string, private readonly systemLocale: string,
    private readonly writeAtomic: AtomicFileWriter = atomicWriteFile) {
    this.language = resolveUiLanguage('system', systemLocale);
    this.aside = new UnreadableSidecar(file);
  }
  get current(): UiLanguageView {
    return { preference: this.preference, language: this.language, ...(this.notice ? { notice: this.notice } : {}) };
  }
  async load(): Promise<UiLanguageView> {
    this.kept = KeptFields.none; this.aside.clear();
    try {
      const raw: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      if (raw && typeof raw === 'object' && !Array.isArray(raw)
        && 'version' in raw && raw.version === 1 && 'preference' in raw) {
        this.preference = parseUiLanguagePreference(raw.preference);
        this.kept = splitUnknownFields(raw as Record<string, unknown>, { version: true, preference: true }, { label: path.basename(this.file) }).kept;
      } else { this.notice = 'preference-unavailable'; this.aside.owe(); }
    } catch (error) {
      // A missing sidecar is an ordinary first run; a read/parse failure stays visible.
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') {
        this.notice = 'preference-unavailable'; this.aside.owe();
      }
    }
    this.language = resolveUiLanguage(this.preference, this.systemLocale);
    return this.current;
  }
  persist(input: unknown): Promise<UiLanguageView> {
    const preference = parseUiLanguagePreference(input);
    const operation = async (): Promise<UiLanguageView> => {
      await makeFolder(path.dirname(this.file));
      await this.aside.keep();
      await this.writeAtomic(this.file, JSON.stringify(this.kept.writeInto({ version: 1, preference }), null, 2));
      this.preference = preference;
      this.notice = undefined;
      return this.current;
    };
    const result = this.pending.then(operation);
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }
}

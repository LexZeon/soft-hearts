import { makeFolder } from '../foundation/at-once';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_EMOJI_SETTINGS, readEmojiSettings, type EmojiSettings } from '../../shared/stage/single-emoji';
import { atomicWriteFile, type AtomicFileWriter } from '../foundation/atomic-file';
import { UnreadableSidecar } from '../foundation/unreadable-sidecar';

/**
 * Latest-only host sidecar; no changes to legacy settings or portable cards. A file this version cannot use is left as it is until the user
 * saves, and copied aside then (electron/foundation/unreadable-sidecar.ts).
 */
export class EmojiSettingsStore {
  /** Until it is read (and when it cannot be read: the file is kept): off. Nothing saved yet is the default, on. */
  private value: EmojiSettings = { ...readEmojiSettings(DEFAULT_EMOJI_SETTINGS), enabled: false };
  private pending: Promise<void> = Promise.resolve();
  private readonly filePath: string;
  private readonly aside: UnreadableSidecar;

  constructor(directory: string, private readonly writeAtomic: AtomicFileWriter = atomicWriteFile) {
    this.filePath = path.join(directory, 'single-emoji-settings.json');
    this.aside = new UnreadableSidecar(this.filePath);
  }

  get current(): EmojiSettings { return readEmojiSettings(this.value); }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }

  load(): Promise<EmojiSettings> {
    return this.enqueue(async () => {
      let next: EmojiSettings;
      this.aside.clear();
      try {
        next = readEmojiSettings(JSON.parse(await readFile(this.filePath, 'utf8')));
      } catch (error) {
        if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') { this.aside.owe(); throw error; }
        next = readEmojiSettings(DEFAULT_EMOJI_SETTINGS);
      }
      this.value = next;
      return this.current;
    });
  }

  save(input: unknown): Promise<EmojiSettings> {
    let snapshot: EmojiSettings;
    try { snapshot = readEmojiSettings(input); }
    catch (error) { return Promise.reject(error); }
    return this.enqueue(async () => {
      await makeFolder(path.dirname(this.filePath));
      await this.aside.keep();
      await this.writeAtomic(this.filePath, JSON.stringify(snapshot, null, 2));
      this.value = snapshot;
      return this.current;
    });
  }
}

/**
 * I-091 step 2: her short sounds ("嗯……", "诶？") for calls, made once with her CURRENT reading voice and kept on this computer
 * per character and voice (<profile>/voice-call-fillers/<character>/<voice>/<id>.pcm, 24 kHz mono PCM16). A different voice
 * for the character is a different folder. The earlier voices' clips are kept (关掉不等于删掉): switching back uses them
 * without making or paying for them again, and a voice only ever reads its own folder. Only the user's button removes them (clearOthers).
 * So that they cannot pile up without end, past CALL_FILLER_KEPT_VOICES sets no new one is made (status.full says so) rather than one being dropped.
 *
 * Spending: the system voice needs nothing (free, local; the window says the fixed text itself). Bailian and Drama 3 are paid:
 * the clips are generated only through generate(), which the window calls after it has shown the notice for exactly this voice
 * (its key comes back with the request) — never on start, never silently. At most CALL_FILLER_IDS.length short calls per voice,
 * each once, and no further one once the caller no longer wants them (hung up, muted, another voice); Drama 3 goes through the monthly limit like every reading. Folder and file names are hashes and fixed ids: no
 * voice name, key or text is written. Nothing here is conversation: no archive, reward or history.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, promises as fsPromises } from 'node:fs';
import path from 'node:path';
import { FEED_CUE_MAX_BYTES } from '../../../shared/initiative';
import type { TtsConfig } from '../../../shared/foundation/tts-config';
import { CALL_FILLER_IDS, CALL_FILLER_TEXT, CALL_FILLER_TONE, type CallFillerClips, type CallFillerId, type CallFillerStatus } from '../../../shared/voice/voice-call';
import { supportsTurnSpeechEmotion } from '../../mood';
import type { SpeechSynthesizer } from '../speech-runtime';
import { validateTtsConfig } from '../tts';
import { callFillerCharacterFolder } from '../../foundation/card-cache-keys';

export const CALL_FILLER_FOLDER = 'voice-call-fillers';
/** One filler synthesis that takes longer than this is abandoned. */
export const CALL_FILLER_TIMEOUT_MS = 8000;
/** A storage ceiling, not a behaviour: voices whose clips are kept for one character (about 1 MB each at most). */
export const CALL_FILLER_KEPT_VOICES = 32;

export interface CallFillerFs {
  readFile(file: string): Promise<Buffer>;
  writeFile(file: string, data: Buffer): Promise<void>;
  mkdir(dir: string, options: { recursive: true }): Promise<unknown>;
  readdir(dir: string): Promise<string[]>;
  rm(target: string, options: { recursive: true; force: true }): Promise<void>;
  exists(file: string): boolean;
  /** The names in a folder, read at once (status() answers without waiting); none for a folder that is not there. */
  names?(dir: string): string[];
}
export interface CallFillerStorePorts {
  /** The profile directory, or null before settings are loaded. */
  directory(): string | null;
  /** The reading synthesizer (Drama 3 under its monthly limit; Bailian). */
  synthesize: SpeechSynthesizer;
  fs?: CallFillerFs;
  /** Whether she still has a card: nothing more is written for one who was deleted (also when her folder was still empty then). */
  exists?(characterId: string): boolean;
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 16);

/** Everything that changes how her voice sounds (never the key). */
export function callFillerVoiceKey(config: TtsConfig): string {
  return hash(JSON.stringify([config.provider, config.apiHost, config.region, config.model, config.voice, config.rate,
    config.provider === 'fish' ? config.fishVoiceId ?? '' : '', config.provider === 'fish' ? config.fishActingStyle ?? '' : '',
    // I-288 batch 2: her instrument and pitch, so the window makes her short sounds again when they change (paid keys, their clip folders, unchanged).
    ...(config.provider === 'instrument' ? [config.voicePlan?.instrument ?? '', config.voicePlan?.instrumentPitch ?? 0] : [])]));
}
const paid = (config: TtsConfig) => config.provider === 'bailian' || config.provider === 'fish';

export class CallFillerStore {
  private readonly memory = new Map<string, Buffer>();
  /** One run for each folder (a character and a voice): another character's clips are not this one's. */
  private readonly running = new Map<string, Promise<{ generated: number; failed: number }>>();
  private readonly fs: CallFillerFs;
  /** Characters deleted in this run: a clip still being made for one is not written. */
  private readonly deleted = new Set<string>();
  /** The clip going to disk right now. */
  private writing: Promise<unknown> = Promise.resolve();
  constructor(private readonly ports: CallFillerStorePorts) {
    this.fs = ports.fs ?? {
      readFile: file => fsPromises.readFile(file), writeFile: (file, data) => fsPromises.writeFile(file, data),
      mkdir: (dir, options) => fsPromises.mkdir(dir, options), readdir: dir => fsPromises.readdir(dir),
      rm: (target, options) => fsPromises.rm(target, options),
      exists: file => { try { return existsSync(file); } catch { return false; } },
      names: dir => { try { return readdirSync(dir); } catch { return []; } },
    };
  }

  private folder(characterId: string, config: TtsConfig): string | null {
    const root = this.ports.directory();
    return root ? path.join(root, CALL_FILLER_FOLDER, callFillerCharacterFolder(characterId), callFillerVoiceKey(config)) : null;
  }

  /** Resolves when no clip is going to disk (the recycle bin looks at her folder after this). */
  idle(): Promise<unknown> { return this.writing; }
  /** She was deleted (her folder is moved into the recycle bin): nothing of hers stays in memory. */
  forgetCharacter(characterId: string): void {
    this.deleted.add(characterId);
    const root = this.ports.directory();
    if (root) for (const key of [...this.memory.keys()]) if (key.startsWith(path.join(root, CALL_FILLER_FOLDER, callFillerCharacterFolder(characterId)))) this.memory.delete(key);
  }
  /** She was found back. */
  returnCharacter(characterId: string): void { this.deleted.delete(characterId); }

  status(characterId: string, config: TtsConfig): CallFillerStatus {
    const voiceKey = callFillerVoiceKey(config);
    if (!paid(config)) return { provider: config.provider, paid: false, ready: true, missing: 0, voiceKey };
    const folder = this.folder(characterId, config);
    const missing = folder ? CALL_FILLER_IDS.filter(id => !this.memory.has(path.join(folder, id)) && !this.fs.exists(path.join(folder, `${id}.pcm`))).length : CALL_FILLER_IDS.length;
    return { provider: config.provider, paid: true, ready: missing === 0, missing, voiceKey, of: callFillerCharacterFolder(characterId),
      ...(folder && missing > 0 && this.noRoom(folder) ? { full: true as const } : {}) };
  }

  /** This voice has no folder yet and her character already keeps as many as there is room for. */
  private noRoom(folder: string): boolean {
    if (this.fs.exists(folder)) return false;
    const characterFolder = path.dirname(folder), names = this.fs.names?.(characterFolder) ?? [];
    return names.filter(name => (this.fs.names?.(path.join(characterFolder, name)).length ?? 0) > 0).length >= CALL_FILLER_KEPT_VOICES;
  }

  /** The clips kept for her other voices than `config`'s: how many sets and bytes. */
  async kept(characterId: string, config: TtsConfig): Promise<{ voices: number; bytes: number }> {
    let voices = 0, bytes = 0;
    for (const folder of await this.otherFolders(characterId, config)) {
      let size = 0;
      for (const name of await this.fs.readdir(folder).catch(() => [] as string[])) size += await this.fs.readFile(path.join(folder, name)).then(data => data.length, () => 0);
      if (size > 0) { voices++; bytes += size; }
    }
    return { voices, bytes };
  }

  /** The user's button: removes those sets (not the one of `config`, nor one being made right now). Returns how many went. */
  async clearOthers(characterId: string, config: TtsConfig): Promise<number> {
    await this.writing;
    let gone = 0;
    for (const folder of await this.otherFolders(characterId, config)) {
      if (this.running.has(folder)) continue;
      await this.fs.rm(folder, { recursive: true, force: true });
      for (const key of [...this.memory.keys()]) if (key.startsWith(folder + path.sep)) this.memory.delete(key);
      gone++;
    }
    return gone;
  }

  private async otherFolders(characterId: string, config: TtsConfig): Promise<string[]> {
    const current = this.folder(characterId, config);
    if (!current) return [];
    const characterFolder = path.dirname(current), names = await this.fs.readdir(characterFolder).catch(() => [] as string[]);
    return names.filter(name => name !== path.basename(current)).map(name => path.join(characterFolder, name));
  }

  /**
   * Makes the missing clips of the current voice. `noticedKey`: the voice key the window showed the spending notice for; a
   * paid voice without that exact key generates nothing. `wanted` is asked before each clip.
   */
  generate(characterId: string, config: TtsConfig, noticedKey: unknown, wanted: () => boolean = () => true): Promise<{ generated: number; failed: number }> {
    if (!paid(config)) return Promise.resolve({ generated: 0, failed: 0 });
    if (noticedKey !== callFillerVoiceKey(config)) return Promise.reject(Error('还没有给这个声音显示过费用说明，没有生成。'));
    const folder = this.folder(characterId, config);
    if (!folder) return Promise.resolve({ generated: 0, failed: 0 });
    const current = this.running.get(folder);
    if (current) return current;
    const run = this.make(characterId, config, folder, wanted).finally(() => { if (this.running.get(folder) === run) this.running.delete(folder); });
    this.running.set(folder, run);
    return run;
  }

  /** The clips of the current voice that exist (base64 PCM16 24 kHz mono); none for the system voice. */
  async clips(characterId: string, config: TtsConfig): Promise<CallFillerClips> {
    const voiceKey = callFillerVoiceKey(config), clips: CallFillerClips['clips'] = {};
    const folder = paid(config) ? this.folder(characterId, config) : null;
    if (folder) for (const id of CALL_FILLER_IDS) {
      const pcm = await this.read(folder, id);
      if (pcm) clips[id] = pcm.toString('base64');
    }
    return { voiceKey, provider: config.provider, clips };
  }

  private async read(folder: string, id: CallFillerId): Promise<Buffer | null> {
    const key = path.join(folder, id), cached = this.memory.get(key);
    if (cached) return cached;
    try {
      const data = await this.fs.readFile(path.join(folder, `${id}.pcm`));
      if (data.length < 2 || data.length > FEED_CUE_MAX_BYTES || data.length % 2) return null;
      this.memory.set(key, data);
      return data;
    } catch { return null; }
  }

  private async make(characterId: string, config: TtsConfig, folder: string, wanted: () => boolean): Promise<{ generated: number; failed: number }> {
    if (this.noRoom(folder)) return { generated: 0, failed: 0 };
    await this.fs.mkdir(folder, { recursive: true });
    let voice: TtsConfig;
    try { voice = validateTtsConfig(structuredClone(config.provider === 'bailian' && supportsTurnSpeechEmotion(config.model) ? { ...config, emotion: 'custom', instruction: CALL_FILLER_TONE } : { ...config })); }
    catch { return { generated: 0, failed: CALL_FILLER_IDS.length }; }
    let generated = 0, failed = 0;
    for (const id of CALL_FILLER_IDS) {
      if (await this.read(folder, id)) continue;
      if (!wanted()) return { generated, failed };
      const pcm = await this.synthesize(voice, CALL_FILLER_TEXT[id]);
      if (this.deleted.has(characterId) || this.ports.exists?.(characterId) === false) break;
      if (!pcm) { failed++; continue; }
      const write = this.fs.writeFile(path.join(folder, `${id}.pcm`), pcm);
      this.writing = Promise.all([this.writing, write.catch(() => undefined)]);
      try { await write; generated++; if (!this.deleted.has(characterId)) this.memory.set(path.join(folder, id), pcm); }
      catch { failed++; }
    }
    return { generated, failed };
  }

  private async synthesize(config: TtsConfig, text: string): Promise<Buffer | null> {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), CALL_FILLER_TIMEOUT_MS);
    (timer as { unref?: () => void }).unref?.();
    const chunks: Buffer[] = [];
    let bytes = 0, bad = false;
    try {
      await this.ports.synthesize(config, text, controller.signal, event => {
        if (event.type !== 'audio' || controller.signal.aborted) return;
        if (event.format !== 'pcm_s16le' || event.sampleRate !== 24000 || event.channels !== 1) { bad = true; controller.abort(); return; }
        const chunk = Buffer.from(event.data, 'base64');
        bytes += chunk.length;
        if (bytes > FEED_CUE_MAX_BYTES) { bad = true; controller.abort(); return; }
        chunks.push(chunk);
      });
    } catch { return null; }
    finally { clearTimeout(timer); }
    if (bad || controller.signal.aborted || bytes < 2) return null;
    const pcm = Buffer.concat(chunks);
    return pcm.subarray(0, pcm.length - (pcm.length % 2));
  }
}

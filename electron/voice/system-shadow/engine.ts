/**
 * I-286 step 4: the engines that say a shadow (./host.ts). Windows: the OneCore voices through one long-lived PowerShell (./script.ts),
 * the same voices and pace the browser speaks with. macOS: `say` into a temporary file that is read and deleted at once (no word marks;
 * built but not tried on a Mac). Anything else: none. Each answers "who can speak" and "say this", nothing more.
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SHADOW_SCRIPT } from './script';
import { spawnShadowPipe, type ShadowPipe, type ShadowPipeSpawn } from './pipe';

export interface ShadowVoice { name: string; lang: string }
/** One shadow's sound: mono PCM (-1..1) and where each word starts (flat triples [first char, last char, ms]). */
export interface ShadowSound { sampleRate: number; pcm: Float32Array; words: number[] }
export interface ShadowEngine {
  /** The voices it can say with ([] when it cannot run at all). */
  voices(): Promise<ShadowVoice[]>;
  /** `voice` is an index into voices(); `browserRate` is the rate the window handed the browser (macOS needs it: its pace is not SAPI's). Null: it could not. */
  say(voice: number, speakingRate: number, text: string, browserRate?: number): Promise<ShadowSound | null>;
  close(): void;
  /** False once it ended (the host makes a new one when asked again). */
  readonly alive: boolean;
}

/** Windows PowerShell from the system folder, never one found on PATH (as electron/senses/foreground-app.ts does). */
export function windowsPowerShell(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** A 16-bit PCM WAV (any channel count; the first channel is kept), or null. */
export function parseWav(bytes: Buffer): { sampleRate: number; pcm: Float32Array } | null {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') return null;
  let at = 12, rate = 0, channels = 0, bits = 0;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString('ascii', at, at + 4), size = bytes.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ' && size >= 16 && body + 16 <= bytes.length) {
      if (bytes.readUInt16LE(body) !== 1) return null;
      channels = bytes.readUInt16LE(body + 2); rate = bytes.readUInt32LE(body + 4); bits = bytes.readUInt16LE(body + 14);
    } else if (id === 'data') {
      if (bits !== 16 || channels < 1 || !(rate >= 8000 && rate <= 96000)) return null;
      const end = Math.min(bytes.length, body + size), frames = Math.floor((end - body) / (2 * channels));
      const pcm = new Float32Array(frames);
      for (let n = 0; n < frames; n++) pcm[n] = bytes.readInt16LE(body + n * 2 * channels) / 32768;
      return { sampleRate: rate, pcm };
    }
    at = body + size + (size % 2);
  }
  return null;
}

function triples(value: unknown): number[] {
  const out: number[] = [];
  if (!Array.isArray(value)) return out;
  for (const item of value) if (Array.isArray(item) && item.length === 3 && item.every(x => typeof x === 'number' && Number.isFinite(x))) out.push(item[0], item[1], item[2]);
  return out;
}

/** Windows: the OneCore voices through the PowerShell program; one request at a time (the host never sends two). */
export class WindowsShadowEngine implements ShadowEngine {
  private readonly pipe: ShadowPipe;
  private readonly ready: Promise<ShadowVoice[]>;
  private readonly waiting = new Map<number, (answer: Record<string, unknown> | null) => void>();
  private next = 1;
  private ended = false;
  private hello: (voices: ShadowVoice[]) => void = () => {};

  constructor(spawn: ShadowPipeSpawn = spawnShadowPipe, powershell = windowsPowerShell()) {
    this.ready = new Promise(resolve => { this.hello = resolve; });
    this.pipe = spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SHADOW_SCRIPT, 'utf16le').toString('base64')]);
    this.pipe.onLine(line => {
      let value: Record<string, unknown>;
      try { value = JSON.parse(line); } catch { return; }
      if (Array.isArray(value.voices)) {
        this.hello(value.voices.flatMap(item => Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string'
          ? [{ name: Buffer.from(item[0], 'base64').toString('utf8'), lang: item[1] }] : []));
        return;
      }
      const id = typeof value.id === 'number' ? value.id : -1, done = this.waiting.get(id);
      if (done) { this.waiting.delete(id); done(value); }
    });
    this.pipe.onExit(() => {
      this.ended = true; this.hello([]);
      for (const done of this.waiting.values()) done(null);
      this.waiting.clear();
    });
  }

  get alive(): boolean { return !this.ended; }
  voices(): Promise<ShadowVoice[]> { return this.ready; }

  async say(voice: number, speakingRate: number, text: string): Promise<ShadowSound | null> {
    if (this.ended) return null;
    const id = this.next++;
    const answer = await new Promise<Record<string, unknown> | null>(resolve => {
      this.waiting.set(id, resolve);
      this.pipe.write(JSON.stringify({ id, voice, rate: speakingRate, text: Buffer.from(text, 'utf8').toString('base64') }));
    });
    if (!answer || typeof answer.wav !== 'string') return null;
    const sound = parseWav(Buffer.from(answer.wav, 'base64'));
    return sound ? { ...sound, words: triples(answer.words) } : null;
  }

  close(): void { this.ended = true; this.hello([]); this.pipe.kill(); for (const done of this.waiting.values()) done(null); this.waiting.clear(); }
}

type Exec = (file: string, args: readonly string[], input: string | null) => Promise<string | null>;
const execText: Exec = (file, args, input) => new Promise(resolve => {
  try {
    const child = execFile(file, [...args], { timeout: 10_000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout) => resolve(error ? null : String(stdout)));
    child.stdin?.on('error', () => {});
    if (input !== null) child.stdin?.end(input, 'utf8'); else child.stdin?.end();
  } catch { resolve(null); }
});

/** `say -v ?` lines: "Tingting             zh_CN    # 你好，我叫婷婷。". */
export function parseSayVoices(text: string): ShadowVoice[] {
  const out: ShadowVoice[] = [];
  for (const line of text.split('\n')) {
    const match = /^(.+?)\s{2,}([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#/.exec(line);
    if (match) out.push({ name: match[1].trim(), lang: match[2] });
  }
  return out;
}

/**
 * macOS: `say` writes the shadow to a temporary WAV that is read and deleted at once. It gives no word marks, so the window lines it up by
 * the share of characters said (src/voice/system-shadow/align.ts). Only the normal pace (the browser's rate mapping on macOS is not known).
 */
export class MacShadowEngine implements ShadowEngine {
  private list: Promise<ShadowVoice[]> | null = null;
  constructor(private readonly exec: Exec = execText, private readonly tmp = os.tmpdir()) {}
  get alive(): boolean { return true; }
  voices(): Promise<ShadowVoice[]> {
    return (this.list ??= this.exec('/usr/bin/say', ['-v', '?'], null).then(text => (text ? parseSayVoices(text) : [])));
  }
  async say(voice: number, speakingRate: number, text: string, browserRate?: number): Promise<ShadowSound | null> {
    const name = (await this.voices())[voice]?.name;
    // I286-S4: host.ts maps the browser's rate with the Windows SAPI step rule before calling an engine. On macOS that rule is not the
    // browser's: only a browser rate of exactly 1 is the same pace as `say`'s default. Check the window's rate, not the mapped one.
    const samePace = browserRate === undefined ? Math.abs(speakingRate - 1) <= 1e-6 : Math.abs(browserRate - 1) <= 1e-6;
    if (!name || !samePace) return null;
    const file = path.join(this.tmp, `soft-hearts-shadow-${randomBytes(8).toString('hex')}.wav`);
    try {
      if ((await this.exec('/usr/bin/say', ['-v', name, '-o', file, '--file-format=WAVE', '--data-format=LEI16@16000', '-f', '-'], text)) === null) return null;
      const sound = parseWav(await fs.readFile(file));
      return sound ? { ...sound, words: [] } : null;
    } catch { return null; }
    finally { await fs.rm(file, { force: true }).catch(() => {}); }
  }
  close(): void { /* nothing stays running */ }
}

/** The engine for this computer, or null where there is none. */
export function platformShadowEngine(platform = process.platform): ShadowEngine | null {
  if (platform === 'win32') return new WindowsShadowEngine();
  if (platform === 'darwin') return new MacShadowEngine();
  return null;
}

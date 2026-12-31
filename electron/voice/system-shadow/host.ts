/**
 * I-286 step 4 (docs/claude/2026-12-08-i286-lipsync-plan.md, "第 4 步"): the host side of the system voice's shadow. The window asks
 * (systemVoiceShadow): "these words, in this browser voice, at this rate". This says them again silently in the very same voice (./engine.ts),
 * reads the vowels of that sound on this thread (shared/voice/vowel-reader/, one reader per voice so it knows the speaker) and answers with
 * numbers only: the vowel frames and where each word starts. The sound is dropped as soon as it is read: never kept, never sent, never
 * logged. The text goes only to the local engine.
 *
 * Guards: the request is checked (shared/voice/system-shadow/ bounds: text length, rate range, a voice name); a voice that is not installed
 * under exactly the browser's name and language gets nothing (no other voice stands in); one shadow at a time: a newer request makes an
 * older one answer null; an engine that does not answer within `sayTimeoutMs` (or never starts) is closed, and after `maxStarts` such
 * failures in a row the shadow stays off until the app restarts; an idle engine is closed after `idleMs`.
 */
import { createHash } from 'node:crypto';
import { VowelReader } from '../../../shared/voice/vowel-reader';
import { SHADOW_LIMITS, engineRate, matchShadowVoice, readShadowFramesPaced, sanitizeShadowRequest, shadowLevels, type ShadowRequest, type ShadowResult } from '../../../shared/voice/system-shadow';
import { FRAME_MS } from '../../../shared/voice/vowel-reader';
import { VOWEL_STRIDE } from '../../../shared/voice/speech-face-cue';
import type { ShadowEngine } from './engine';

export interface ShadowTimers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
export interface SystemShadowHostOptions {
  /** A new engine (null: this computer has none). */
  engine(): ShadowEngine | null;
  now?(): number;
  timers?: ShadowTimers;
  /** Whether the shadow is on at all (the knob). */
  enabled?(): boolean;
  startTimeoutMs?: number;
  sayTimeoutMs?: number;
  idleMs?: number;
  maxStarts?: number;
}

/** What one request cost (ms): for the record and the tests; no text. */
export interface ShadowTiming { totalMs: number; sayMs: number; readMs: number; audioMs: number; cached: boolean }

interface Job { request: ShadowRequest; resolve(result: ShadowResult | null): void; superseded: boolean }

const defaultTimers: ShadowTimers = { set: (callback, ms) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; }, clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };
const CACHE = 8, READERS = 4;
/** A reply's job whose answer someone still waits for (not a preview, not superseded). */
const wantedReply = (job: Job | null): boolean => job !== null && !job.superseded && job.request.preview !== true;

export class SystemShadowHost {
  private engine: ShadowEngine | null = null;
  /** Engines that did not come up and sentences it did not say in time, since the last one it said; at maxStarts the shadow stays off. */
  private strikes = 0;
  private pending: Job | null = null;
  private running: Job | null = null;
  private idle: unknown = null;
  private readonly cache = new Map<string, ShadowResult>();
  private readonly readers = new Map<string, VowelReader>();
  /** The last request's cost (tests, the record). */
  lastTiming: ShadowTiming | null = null;

  constructor(private readonly options: SystemShadowHostOptions) {}

  /** Start the engine ahead of the first sentence (it takes about 2 s to come up); nothing else. */
  prepare(): void {
    if (!this.on()) return;
    this.touch(); // I286-S4: a reply that never gets a sentence must not keep the engine forever (the idle rule is the only owner)
    void this.ready().catch(() => null);
  }

  /** The window's request; resolves null whenever there is no shadow (off, refused, no such voice, superseded, failed, too slow). */
  read(value: unknown): Promise<ShadowResult | null> {
    const request = sanitizeShadowRequest(value);
    if (!request || !this.on()) return Promise.resolve(null);
    this.touch();
    const cached = this.cache.get(this.key(request));
    if (cached) { this.lastTiming = { totalMs: 0, sayMs: 0, readMs: 0, audioMs: cached.durationMs, cached: true }; return Promise.resolve(cached); }
    // I-286 S5 review: a preview is presentation only. It must never take the one engine from a reply's shadow: the reply would lose the
    // vowels and loudness of a whole sentence (its mouth falls back to the beat). A preview asked while a reply is still wanted gets none;
    // a newer preview still replaces an older one (the one clicked last is the one heard), and a reply supersedes anything, as before.
    if (request.preview === true && (wantedReply(this.running) || wantedReply(this.pending))) return Promise.resolve(null);
    // One at a time: whatever was waiting, or is being said now, is no longer wanted.
    if (this.pending) this.pending.resolve(null);
    if (this.running) this.running.superseded = true;
    return new Promise(resolve => { this.pending = { request, resolve, superseded: false }; this.pump(); });
  }

  /** The app is going away: the engine ends, nothing answers any more. */
  dispose(): void {
    this.strikes = Number.POSITIVE_INFINITY; // final: no engine starts after this (on() is false for good)
    this.pending?.resolve(null); this.pending = null;
    // A make() already under way still finishes (its engine's say resolves null when closed), but its answer is thrown away and the
    // caller is let go now rather than at app exit.
    if (this.running) { this.running.superseded = true; this.running.resolve(null); }
    this.engine?.close(); this.engine = null;
    if (this.idle !== null) { this.timers.clear(this.idle); this.idle = null; }
    this.cache.clear(); this.readers.clear();
  }

  private on(): boolean { return (this.options.enabled?.() ?? true) && this.strikes < (this.options.maxStarts ?? 3); }

  private async pump(): Promise<void> {
    if (this.running || !this.pending) return;
    const job = this.running = this.pending;
    this.pending = null;
    let result: ShadowResult | null = null;
    try { result = await this.make(job.request); } catch { result = null; }
    this.running = null;
    job.resolve(job.superseded ? null : result);
    void this.pump();
  }

  private async make(request: ShadowRequest): Promise<ShadowResult | null> {
    const started = this.now();
    const rate = engineRate(request.rate);
    if (!(rate >= 0.5 && rate <= 6)) return null; // the engine's own range; a pace it cannot say gets no shadow
    const engine = await this.ready();
    if (!engine) return null;
    const voices = await this.within(engine.voices(), this.options.startTimeoutMs ?? 15_000);
    if (voices === undefined) { this.fail(engine); return null; }
    const index = matchShadowVoice(voices, request);
    if (index < 0) return null;
    const said = await this.within(engine.say(index, rate, request.text, request.rate), this.options.sayTimeoutMs ?? 5000);
    const saidAt = this.now();
    if (said === undefined) { this.fail(engine); return null; }
    if (!said || said.pcm.length === 0) {
      // The helper ended while saying it: a crash, not a text it could not say. Count it, or every sentence starts another helper.
      if (!engine.alive) this.fail(engine);
      return null;
    }
    this.strikes = 0;
    const audioMs = (said.pcm.length / said.sampleRate) * 1000;
    if (audioMs > SHADOW_LIMITS.maxAudioMs) return null;
    const frames = await readShadowFramesPaced(this.reader(`${voices[index].name}|${said.sampleRate}`, said.sampleRate), said.pcm, () => new Promise(done => setImmediate(done)));
    const words: number[] = [];
    for (let n = 0; n + 2 < said.words.length; n += 3) {
      const [first, last, ms] = [said.words[n], said.words[n + 1], said.words[n + 2]];
      if (Number.isInteger(first) && Number.isInteger(last) && first >= 0 && last >= first && last < request.text.length && ms >= 0 && ms <= audioMs) words.push(first, last, ms);
    }
    // I-286 step 5: the loudness of the same sound, one per frame: her lips open and close per syllable (numbers only, like the frames).
    const result: ShadowResult = { stepMs: FRAME_MS, frames, words, durationMs: Math.round(audioMs), levels: shadowLevels(said.pcm, said.sampleRate, frames.length / VOWEL_STRIDE) };
    this.lastTiming = { totalMs: this.now() - started, sayMs: saidAt - started, readMs: this.now() - saidAt, audioMs, cached: false };
    this.cache.set(this.key(request), result);
    while (this.cache.size > CACHE) this.cache.delete(this.cache.keys().next().value!);
    return result;
  }

  /** The running engine, starting one when there is none (null: none on this computer, or it did not come up in time). */
  private async ready(): Promise<ShadowEngine | null> {
    if (this.engine?.alive) return this.engine;
    this.engine = null;
    if (!this.on()) return null;
    const engine = this.options.engine();
    if (!engine) { this.strikes = Number.POSITIVE_INFINITY; return null; } // none on this computer
    this.engine = engine;
    const voices = await this.within(engine.voices(), this.options.startTimeoutMs ?? 15_000);
    // I286-S4: "the program ran but knows no voice" is a broken helper, not a computer without one: close and count it. (The host used
    // to keep it and let every later sentence start a fresh PowerShell, because nothing ever reached maxStarts.)
    if (voices === undefined || voices.length === 0 || !engine.alive) { this.fail(engine); return null; }
    return this.engine === engine ? engine : null;
  }

  private fail(engine: ShadowEngine): void {
    if (this.engine === engine || engine.alive) this.strikes++;
    engine.close();
    if (this.engine === engine) this.engine = null;
  }

  private reader(voice: string, sampleRate: number): VowelReader {
    let reader = this.readers.get(voice);
    if (!reader) {
      reader = new VowelReader(sampleRate);
      this.readers.set(voice, reader);
      while (this.readers.size > READERS) this.readers.delete(this.readers.keys().next().value!);
    }
    return reader;
  }

  private key(request: ShadowRequest): string {
    return createHash('sha256').update(JSON.stringify([request.voice, request.lang, engineRate(request.rate), request.rate === 1, request.text])).digest('hex');
  }

  /** Close an engine nobody used for `idleMs`. */
  private touch(): void {
    if (this.idle !== null) this.timers.clear(this.idle);
    this.idle = this.timers.set(() => { this.idle = null; if (!this.running && !this.pending) { this.engine?.close(); this.engine = null; } }, this.options.idleMs ?? 300_000);
  }

  /** `promise`, or undefined when it took longer than `ms`. */
  private within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
    return new Promise(resolve => {
      const timer = this.timers.set(() => resolve(undefined), ms);
      promise.then(value => { this.timers.clear(timer); resolve(value); }, () => { this.timers.clear(timer); resolve(undefined); });
    });
  }

  private now(): number { return this.options.now?.() ?? performance.now(); }
  private get timers(): ShadowTimers { return this.options.timers ?? defaultTimers; }
}

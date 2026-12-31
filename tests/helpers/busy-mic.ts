// A microphone whose browser keeps its frames until the window reads them, in a window that can be busy (tests/mic-reader.test.ts,
// tests/mic-counts-from.test.ts). Time is only what `say` and `settle` let pass: on the real clock a busy computer put some milliseconds between a
// sound and its being read, and the sound counted as made that much later (a real browser brings a frame every 10 ms and tells its clock by the best).
import { MicrophoneInput } from '../../src/senses/MicrophoneInput';
import type { AudioCaptureDescriptor } from '../../shared/senses/audio-capture';

/** What one `settle` waits, and lets pass. */
const SETTLE_MS = 70;

/** The browser's half: 16 kHz in 10 ms frames. `level`: every sample; without it the samples count up. */
export function busyBrowser(options: { reader?: 'none' | 'fails' } = {}) {
  let time = performance.now();
  const g = globalThis as Record<string, any>, before = Object.fromEntries(['MediaStreamTrackProcessor', 'navigator', 'AudioContext', 'performance'].map(key => [key, Object.getOwnPropertyDescriptor(g, key)]));
  let kept: any[] = [], wake: (() => void) | null = null, cancelled = 0, made = 0, scripts = 0, frame = 0, bufferSize = 0;
  Object.defineProperty(g, 'performance', { configurable: true, value: { now: () => time } });
  const track = { stop() {}, addEventListener() {}, removeEventListener() {} }, stream = { getTracks: () => [track] };
  const node = () => ({ connect() {}, disconnect() {} });
  Object.defineProperty(g, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
  g.AudioContext = class { sampleRate = 48000; state = 'running'; destination = {}; createMediaStreamSource() { return node(); } createScriptProcessor() { scripts++; return { ...node(), onaudioprocess: null }; }
    createGain() { return { ...node(), gain: { value: 1 } }; } async resume() {} async close() { this.state = 'closed'; } };
  if (options.reader === 'none') delete g.MediaStreamTrackProcessor;
  else g.MediaStreamTrackProcessor = class { readable; constructor(value: { maxBufferSize: number }) { made++; bufferSize = value.maxBufferSize; let open = true;
    this.readable = { getReader: () => ({ read: async () => { if (options.reader === 'fails') throw Error('not for audio'); while (open && !kept.length) await new Promise<void>(resolve => { wake = resolve; }); return open ? { done: false, value: kept.shift() } : { done: true }; },
      cancel: async () => { cancelled++; open = false; wake?.(); } }) }; } };
  let recorded: number | null = null; // the track's sound goes on without a gap: what no `say` covered is silence
  const push = (level?: number) => { const n = frame++, from = recorded!; recorded = from + 10; kept.push({ numberOfFrames: 160, sampleRate: 16000, timestamp: from * 1000, copyTo(to: Float32Array) { for (let s = 0; s < 160; s++) to[s] = level ?? n * 160 + s; }, close() {} }); };
  /** The time these frames take passes, then they are there at once: the window was busy. */
  const say = (frames: number, level?: number) => { recorded ??= performance.now(); while (recorded + 10 <= performance.now()) push(level === undefined ? undefined : 0); for (let i = 0; i < frames; i++) push(level); time = Math.max(time, recorded!) + 1; wake?.(); };
  return { say, stats: () => ({ cancelled, made, scripts, bufferSize, kept: kept.length }), settle: async () => { await new Promise(resolve => setTimeout(resolve, SETTLE_MS)); time += SETTLE_MS; },
    restore: () => { for (const [key, value] of Object.entries(before)) if (value) Object.defineProperty(g, key, value); else delete g[key]; kept = []; } };
}

export const micDescriptor = (over: Partial<AudioCaptureDescriptor> = {}) => ({ id: 'm', source: 'microphone', owner: 'controls', revision: 1, chat: true, dance: false, ambient: null, ...over }) as AudioCaptureDescriptor;

/** The microphone alone on it. */
export function busyMic(options: { reader?: 'none' | 'fails' } = {}) {
  const browser = busyBrowser(options), pcm: { first: number; length: number; rate: number; endedAt: number }[] = [], errors: string[] = [];
  const input = new MicrophoneInput({ owner: 'controls', acknowledge: async () => true, onError: message => { errors.push(message); }, onPcm: (samples, rate, endedAt) => { pcm.push({ first: samples[0], length: samples.length, rate, endedAt }); } });
  return { ...browser, input, pcm, errors, descriptor: micDescriptor, done: async () => { await input.dispose(); browser.restore(); } };
}

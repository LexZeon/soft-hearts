// Random calls for one rule (docs/claude/2026-12-26-call-onset.md): what the user says is never thrown away because her voice begins. A seed gives when she
// sounds (a short sound, a pause, a sentence, a reply dropped and another begun) and when the user speaks; every chunk of the user's carries its own number, so
// what reached recognition is told chunk by chunk. Only the microphone's side: MediaInput and the mic of ./call-mic.ts (or an older one: `Mic`, `knobs` are given).
import type { mic as Mic } from './call-mic';
const RATE = 16000;
export interface OnsetLine { from: number; ms: number; /** A breath in the middle of it. */ gap: [number, number] | null; chunks: number; /** How many of them reached recognition. */ got: number; /** Begun this long after her nearest beginning (ms, negative: before). */ after: number }
export interface OnsetCase { /** Samples per chunk: a real microphone gives 85 ms of 48 kHz. */ chunk: number; headphones: boolean; vad: boolean; echo: number; her: [number, number][]; lines: OnsetLine[]; /** Chunks of her voice alone that reached recognition among the user's. */ hers: number; /** Chunks of the user's that reached it twice. */ twice: number }

export function onsetCase(seed: number): OnsetCase {
  let x = Math.imul(seed + 1, 2654435761) >>> 0; const r = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  for (let i = 0; i < 5; i++) r();
  const between = (a: number, b: number) => a + r() * (b - a), pick = <T>(...a: T[]) => a[Math.floor(r() * a.length)]!;
  const headphones = r() < 0.5, vad = r() < 0.6, echo = headphones ? 0 : pick(0.004, 0.012, 0.03), chunk = pick(512, 1024, 1365), her: [number, number][] = [];
  let at = 1500;
  for (let reply = 0; reply < 3; reply++) { for (let part = pick(1, 2, 3); part > 0; part--) { const ms = pick(between(250, 900), between(900, 2500), between(2500, 4000)); her.push([at, at + ms]); at += ms + pick(between(60, 200), between(200, 900), between(900, 1500)); } at += pick(between(200, 1200), between(1500, 4000)); }
  const lines: OnsetLine[] = []; let free = 0;
  for (const [begin] of her) if (r() < 0.6) { const after = pick(between(-1000, 0), between(-1000, 0), between(0, 450)), from = begin + after, ms = pick(between(300, 700), between(700, 1500), between(1500, 2500)); if (from < free) continue; free = from + ms + 1300; lines.push({ from, ms, gap: ms > 900 && r() < 0.4 ? [from + between(300, ms - 400), between(150, 420)] : null, chunks: 0, got: 0, after: Math.round(after) }); }
  return { chunk, headphones, vad, echo, her, lines, hers: 0, twice: 0 };
}

const NOISE = (() => { let n = 7; return Float32Array.from({ length: 4096 }, () => { n = (n * 9301 + 49297) % 233280; return (n / 233280 * 2 - 1) * Math.sqrt(3); }); })();
/** Whose sound a clip is made of: the numbers of the user's chunks in it, and how many of hers alone. */
function numbered(wav: ArrayBuffer): { users: number[]; hers: number } {
  const pcm = new Int16Array(wav.slice(44)), users: number[] = [], near = (i: number, value: number) => Math.abs(pcm[i]! - value) <= 1; let hers = 0;
  for (let i = 0; i + 3 < pcm.length; i++) if (near(i, 1000) && near(i + 1, 1000) && near(i + 3, -1000)) { const id = Math.round(pcm[i + 2]! / 8); if (id > 0 && near(i + 2, id * 8)) users.push(id); } else if (near(i, 2000) && near(i + 1, 2000)) hers++;
  return { users, hers };
}
/** Said to a call's microphone after one quiet reply of hers and a sentence of the user's (so both are known here). */
export async function playOnset(seed: number, mic: typeof Mic, knobs: (output: 'headphones' | 'speakers') => Parameters<Parameters<Parameters<typeof Mic>[0]>[0]['media']['setCall']>[0]): Promise<OnsetCase> {
  const c = onsetCase(seed), CHUNK = c.chunk, MS = CHUNK / RATE * 1000, numbers = new Map<number, OnsetLine>(), heard = new Set<number>();
  let n = seed * 31 + 7; const noise = (rms: number) => { n = (n * 9301 + 49297) % 233280; const from = n % 2048; return NOISE.subarray(from, from + CHUNK).map(value => value * rms); };
  const vad = c.vad ? { callVad: { ready: true, start() {}, stop() {}, probe: async (s: Float32Array) => Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length) > 0.003 ? [0.9, 0.9] : [0.02, 0.02] } } : {};
  await mic(async m => {
    m.media.setCall(knobs(c.headphones ? 'headphones' : 'speakers'));
    // The host's word on a clip of her own voice alone, as long after it as recognition takes: nothing of the user's was in it.
    let told = 0, now = 0; const answers: number[] = [];
    const host = () => {
      now += MS;
      for (; told < m.submits.length; told++) if (!numbered(m.submits[told]!).users.length) answers.push(now + 500);
      while (answers.length && now >= answers[0]!) { answers.shift(); (m.media as { onWayHeld?: (echo: boolean) => void }).onWayHeld?.(true); }
    };
    const put = async (user: number, line: OnsetLine | null, her: boolean) => {
      const at = noise(0.0004), echo = her ? noise(c.echo * (Math.floor(n / 7) % 3 ? 1 : 0.5)) : null, said = user ? noise(user) : null;
      for (let i = 0; i < CHUNK; i++) at[i]! += (echo?.[i] ?? 0) + (said?.[i] ?? 0);
      if (line) { numbers.set(numbers.size + 1, line); line.chunks++; at[0] = 1000 / 32768; at[1] = 1000 / 32768; at[2] = numbers.size * 8 / 32768; at[3] = -1000 / 32768; }
      else if (her && c.echo) { at[0] = 2000 / 32768; at[1] = 2000 / 32768; }
      m.feed(at); await m.settle(); host();
    };
    m.media.setSpeaking(true); for (let t = 0; t < 3800; t += MS) await put(0, null, true); m.media.setSpeaking(false);
    for (const [ms, level] of [[2500, 0], [900, 0.1], [1900, 0]] as const) for (let t = 0; t < ms; t += MS) await put(level, null, false);
    let on = false; const end = Math.max(c.her.at(-1)![1], ...c.lines.map(line => line.from + line.ms)) + 3000;
    for (let t = 0; t < end; t += MS) {
      const her = c.her.some(([from, to]) => t >= from && t < to); if (her !== on) m.media.setSpeaking(on = her);
      const line = c.lines.find(line => t >= line.from && t < line.from + line.ms && !(line.gap && t >= line.gap[0] && t < line.gap[0] + line.gap[1])) ?? null;
      await put(line ? 0.1 * (0.55 + 0.6 * Math.abs(Math.sin((t - line.from) / 70))) : 0, line, her);
    }
    await m.runTimers();
    for (const wav of m.submits) { const { users, hers } = numbered(wav); for (const id of users) { if (heard.has(id)) c.twice++; heard.add(id); } c.hers += hers; }
  }, true, vad);
  for (const id of heard) { const line = numbers.get(id); if (line) line.got++; }
  return c;
}
/** All of the line was heard: one chunk at an edge may be missing. */
export const whole = (line: OnsetLine): boolean => line.got >= line.chunks - 1 - Math.floor(line.chunks / 12);

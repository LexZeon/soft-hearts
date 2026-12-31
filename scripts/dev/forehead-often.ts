// I-278 (docs/claude/2026-12-23-forehead.md): how often she comes to put her forehead against yours by herself. The real hosts (peek.ts and
// close-moments.ts, their own caps, cooldowns and dice) through many simulated evenings; the clock, your idle time and her mood are made up here:
// four hours in full screen, ten minutes at the keyboard and five away from it in turn, her mood held still. No arbiter: her other wishes would take some
// of the turns, so the app gives at most this. Opens nothing.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/forehead-often.ts [--evenings 300] [--off]
import { PeekDirectorHost } from '../../electron/unbound/peek';
import { CloseMomentsHost } from '../../electron/unbound/close-moments';
import { NEUTRAL_MOOD, type PeekCommand } from '../../shared/unbound/director';
import type { MoodLabel } from '../../shared/foundation/mood';

const at = process.argv.indexOf('--evenings'), EVENINGS = at > 0 ? Number(process.argv[at + 1]) : 300, on = !process.argv.includes('--off');
const HOURS = 4, AT_KEYS = 600, AWAY = 300, HELD_S = 20;
const HER: [string, Partial<typeof NEUTRAL_MOOD>, MoodLabel, boolean][] = [
  ['her usual', { M: 0 }, 'calm', false], ['a good evening', { O: 60, E: 58, M: 15 }, 'happy', false], ['close', { O: 75, E: 62, M: 20 }, 'close', false],
  ['missed you', { O: 60, E: 52, M: 60 }, 'longing', false], ['close and missed you', { O: 84, E: 66, M: 40 }, 'close', false], ['hurt', { D: 44, O: 47, E: 48, N: 55, M: 0 }, 'disappointed', true]];
let seed = 20261223;
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
for (const [name, mood, label, hurt] of HER) {
  const count: Record<string, number> = { look: 0, forehead: 0, kiss: 0, hug: 0 }; let some = 0;
  for (let e = 0; e < EVENINGS; e++) {
    const from = 1_700_000_000_000; let now = from, tick = () => {}, start: { id: number | string; until: number } | null = null, foreheads = 0;
    const reading = { ...NEUTRAL_MOOD, ...mood }, idle = () => { const s = ((now - from) / 1000) % (AT_KEYS + AWAY); return s < AT_KEYS ? 0 : s - AT_KEYS; };
    const close = new CloseMomentsHost({ clock: () => now, random, day: () => 'today', mood: () => reading, typing: () => false, moment: () => true, forehead: () => on,
      view: () => ({ expressions: true, snapshot: { primary: label, ...(hurt ? { hurt: { by: 'words' } } : {}) } }) as never });
    const host = new PeekDirectorHost({ clock: () => now, random, idleSeconds: idle, asleep: () => false, inCall: () => false, userTalking: () => false, mood: () => reading, lastInteractionAt: () => null, answered: () => true,
      readingAloud: () => false, close, every: (_ms, run) => { tick = run; return () => {}; } }, { shown: () => true, fullscreen: () => false, changed: () => {}, send: (c: PeekCommand) => {
      if (c.type !== 'start') return; const kind = (c.plan as { kind?: string }).kind ?? 'look'; count[kind] = (count[kind] ?? 0) + 1; if (kind === 'forehead') foreheads++; start = { id: c.id, until: now + HELD_S * 1000 }; } });
    for (let s = 0; s < HOURS * 3600; s++) {
      now += 1000; host.tick(); tick();
      const run = start as { id: number | string; until: number } | null;
      if (run && now >= run.until) { start = null; host.report({ id: run.id, phase: 'hold' }); host.report({ id: run.id, phase: 'done' }); }
    }
    if (foreheads) some++;
  }
  console.log(JSON.stringify({ name, perEvening: Object.fromEntries(Object.entries(count).map(([k, n]) => [k, Math.round(100 * n / EVENINGS) / 100])), eveningsWithOne: Math.round(100 * some / EVENINGS) + '%' }));
}

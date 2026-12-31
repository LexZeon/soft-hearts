// What a recognised moment is about can be taken away, or can grow old, while it waits for the gate or for her line (host.ts). Two questions, asked
// again at the time they matter: is the thing still there (a reminder cancelled, her alarms switched off, the screen no longer shared, the
// camera's pose sensing off), and what are the facts now (the hour it is, how long ago it was noticed). Reads only.
import type { Moment, MomentOutcome, MomentWhy } from '../../../shared/behaviors/moments/interface';
import type { MomentHostPorts } from './ports';

/** How a moment ends when what it is about is no longer there; null: it is. A fact that cannot be read counts as gone. */
export function takenAway(ports: MomentHostPorts, moment: Moment, now: number): { outcome: MomentOutcome; why: MomentWhy } | null {
  const { kind, reminderId, characterId, facts } = moment;
  const off = { outcome: 'skipped', why: 'switch' } as const;
  const read = <T>(get: () => T, fallback: T): T => { try { return get(); } catch { return fallback; } };
  if ((kind === 'reminder' || kind === 'her-alarm') && reminderId) {
    if (kind === 'her-alarm' && !read(() => ports.alarms?.on === true, false)) return off;
    const state = read(() => (kind === 'her-alarm' ? ports.alarms?.keep(characterId, reminderId, now) : ports.reminders?.stateOf(reminderId)) ?? null, null);
    return state === 'due' ? null : state === 'missed' ? { outcome: 'expired', why: 'late' } : { outcome: 'cancelled', why: 'user' };
  }
  if ((kind === 'own-folder' || kind === 'own-folder-reply') && !read(() => ports.ownFolder?.live(kind, characterId) === true, false)) return off;
  if (kind === 'screen' && !read(() => ports.watching?.() === true, false)) return off;
  if (facts.stillSensed && !read(() => facts.stillSensed!() === true, false)) return off;
  return null;
}

/** Kinds whose facts say "now" or "just": told how long ago it was noticed, once a minute or more has gone by. */
const NOTICED: ReadonlySet<Moment['kind']> = new Set(['screen', 'fullscreen-back', 'back', 'posture', 'staring', 'staring-away', 'sitting']);

/** The moment with its facts as they are now. */
export function asNow(moment: Moment, now: number, localMinute: (wallMs: number) => number): Moment {
  const { kind, facts, at } = moment;
  if (kind === 'late-night' && facts.nowMinute !== undefined) {
    // The clock's own minutes since it was recognised (the shorter way round midnight), on the same scale as the bedtime.
    const passed = ((localMinute(now) - localMinute(at) + 2160) % 1440) - 720;
    return Number.isFinite(passed) ? { ...moment, facts: { ...facts, nowMinute: facts.nowMinute + passed } } : moment;
  }
  const ago = Math.floor((now - at) / 60_000);
  return NOTICED.has(kind) && ago >= 1 ? { ...moment, facts: { ...facts, noticedMinutesAgo: ago } } : moment;
}

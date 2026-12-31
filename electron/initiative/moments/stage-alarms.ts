// I-195 with several on the full-screen stage: the alarm someone beside the desktop companion set for herself (alarms.ts files it under her). At its
// time she says it herself, her own line there, behind the moments host's one gate. One at a time; the alarm stays 'due' until her line is out.
// Not on stage (she left, full screen is closed): it waits in the store, as after a character switch, and the store gives it up when too late.
import { alarmWokeLine } from '../../../shared/behaviors/alarms/prompt';
import { MOMENT_KNOBS } from '../../../shared/behaviors/moments/knobs';
import type { MomentWhy } from '../../../shared/behaviors/moments/interface';
import type { HerAlarms } from './alarms';
import type { StageFollowUp } from './wait-answer';

/** One line of hers on stage about these facts, or nothing: one Claude call at most. Her line waits while not `clear`. */
export type StageRing = (owner: string, facts: string, signal: AbortSignal, clear: () => boolean, shown?: () => void) => Promise<StageFollowUp>;
export interface StageCompany { ids(): readonly string[]; speak: StageRing }

export class StageAlarms {
  private ringing: { owner: string; id: string; stop: AbortController; withdrawn?: boolean; shown?: boolean } | null = null;
  /** A line that spent no try waits before the next ask (each may be a paid call): since when, and how long. */
  private readonly held = new Map<string, { at: number; ms: number }>();

  constructor(private readonly alarms: HerAlarms, private readonly speak: StageRing) {}

  /** Whoever is on stage when she speaks; all of the arguments go through (`shown` marks the alarm as said). */
  static company(on: () => StageCompany | null): StageRing { return (...line) => on()?.speak(...line) ?? Promise.resolve('not-shown'); }

  /** The moments host's tick. */
  tick(now: number, gate: () => MomentWhy | null): void {
    const ringing = this.ringing;
    if (ringing) {
      // Switched off, she left, or cancelled, while her line was on its way. Off and left are not a try of hers, though she may be back before it ends.
      if (!this.alarms.on || !this.alarms.guests().includes(ringing.owner)) ringing.withdrawn = true;
      if (ringing.withdrawn || (!ringing.shown && this.alarms.keep(ringing.owner, ringing.id, now) !== 'due')) ringing.stop.abort('user');
      return;
    }
    if (!this.alarms.on) return;
    const guests = this.alarms.guests();
    if (!guests.length || gate()) return;
    for (const owner of guests) {
      const woken = this.alarms.due(owner, now);
      const held = woken && this.held.get(woken.id);
      if (!woken || (held && now >= held.at && now - held.at < held.ms)) continue; // `now` before `at`: the clock was set back, not held longer
      const mine: NonNullable<StageAlarms['ringing']> = { owner, id: woken.id, stop: new AbortController() };
      this.ringing = mine;
      this.alarms.saying = woken.id;
      const facts = alarmWokeLine(woken.note, woken.why, woken.time ? Math.max(0, (now - woken.dueAt) / 60_000) : 0);
      const done = (outcome: StageFollowUp) => {
        this.ringing = null; this.alarms.saying = null;
        if (outcome === 'said') this.alarms.said(owner, mine.id);
        else if ((outcome === 'dropped' || outcome === 'busy') && !mine.withdrawn) this.held.set(mine.id, { at: now, ms: outcome === 'busy' ? MOMENT_KNOBS.reminder.retryMinutes * 60_000 : MOMENT_KNOBS.ask.retrySeconds * 1000 });
        else if (!mine.withdrawn && this.alarms.guests().includes(owner) && gate() !== 'away') this.alarms.unsaid(owner, mine.id); // gone, or someone else sat down: it waits, no try spent (nor above: talked over, or the stage never came free)
      };
      // Fired as soon as her line is shown: an app closed while she is still reading it must not say it again at the next start.
      const shown = () => { mine.shown = true; this.alarms.said(owner, mine.id); };
      void Promise.resolve().then(() => this.speak(owner, facts, mine.stop.signal, () => gate() === null && this.alarms.keep(owner, mine.id, now) === 'due', shown)).then(done, () => done('failed'));
      return;
    }
  }

  /** The computer's clock was moved: a held line waits as long as it had left (each ask may be a paid call). */
  clockMoved(by: number): void { for (const held of this.held.values()) held.at += by; }

  /** The user began a turn: her line on its way does not talk over it. */
  userTurn(): void { this.ringing?.stop.abort('user'); }
}

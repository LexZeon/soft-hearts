// I-188: which moment there is now, if any (the recognising half of moments/host.ts, moved here unchanged when that file reached the size
// limit). MomentHost extends this: the spacing of the moments of her own lives here, asking her and ending a moment stay there.
import type { AlarmEvent } from '../../../shared/behaviors/alarms/interface';
import { eveningMinute, eveningNightKey, lateNight, usualBedtime, wokeAgain } from '../../../shared/behaviors/moments/bedtime';
import type { Moment, MomentFacts, MomentKind, MomentWhy, ScreenMomentEvent } from '../../../shared/behaviors/moments/interface';
import type { MomentKnobs } from '../../../shared/behaviors/moments/knobs';
import { backAtSeat, firstToday, momentDayKey, previousEveningKey } from '../../../shared/behaviors/moments/recognise';
import { alarmMoment } from './alarms';
import type { MomentHostPorts, MomentJournalRow } from './ports';
import type { ReminderStore } from './reminder-store';

/** Moments that are also events her alarms may wait for (I-195). */
const ALARM_OF_MOMENT: Readonly<Partial<Record<MomentKind, AlarmEvent>>> = { 'late-night': 'late-night', 'first-today': 'first-today', sitting: 'sitting' }; // sitting: I-189's pose moment (the keyboard stretch in HerAlarms.tick also raises it)

export abstract class MomentRecognition {
  protected abstract readonly ports: MomentHostPorts;
  protected abstract readonly knobs: MomentKnobs;
  protected lastScreenAt = -Infinity;
  protected lastScreenSpoke = -Infinity;
  // Local dates can recur after a time-zone change. Keep only a count per charged day for this host's lifetime.
  private readonly screenDays = new Map<string, number>();
  protected seenInFullscreen: ScreenMomentEvent | null = null;
  protected lastFullscreen = -Infinity;
  protected lastBack = -Infinity;
  /** Reminders that already rang for the visitor who is there now (memory only; emptied when the user is back). */
  protected readonly rang = new Set<string>();

  protected abstract visitor(): boolean;
  protected abstract gate(kind?: MomentKind): MomentWhy | null;
  protected abstract screenNow(characterId: string, now: number): { event: ScreenMomentEvent; at: number } | null;
  protected abstract journal(row: MomentJournalRow): void;
  protected abstract read<T>(get: () => T, fallback: T): T;
  protected abstract random(): number;
  protected abstract id(): string;

  protected recognise(characterId: string, now: number, localMinute: number, active: boolean, watching: boolean, fullscreenMinutes: number | null,
    backMinutes: number | null): Moment | null {
    const window = this.knobs.ask.windowSeconds * 1000;
    const make = (kind: MomentKind, facts: MomentFacts, extra: Partial<Pick<Moment, 'quietOk' | 'budget' | 'night' | 'reminderId' | 'until'>> = {}): Moment => {
      const event = ALARM_OF_MOMENT[kind];
      if (event) this.ports.alarms?.event(event); // I-195: her alarms waiting for this event are armed (they wake after this moment)
      return {
        id: this.id(), kind, characterId, at: now, until: extra.until ?? now + window, facts, quietOk: extra.quietOk ?? false, budget: extra.budget ?? true,
        ...(extra.night ? { night: extra.night } : {}), ...(extra.reminderId ? { reminderId: extra.reminderId } : {}) };
    };
    // I-203: her kiss / hug from her reply was just interrupted: one immediate turn with the facts.
    // Not her own autonomous behaviour: no cooldown, no budget roll ('promise' below). Taken only with the gate open: someone typing or a chat
    // turn under way leaves the facts for that next turn instead (close-cut.ts turnLine). Never a second turn for the same moment (take is once).
    const cut = this.ports.closeCut;
    if (cut && this.read(() => cut.waiting, false) && !this.gate()) {
      const taken = this.read(() => cut.take(characterId), null); // I-209 step 2: only the one whose reply was cut
      if (taken) return { ...make('close-cut', { closeCut: taken.line }, { quietOk: true, budget: false }), cutId: taken.id };
    }
    if (this.visitor()) return this.dueReminder(characterId, now); // nothing of her own, nothing of the user's: only the reminder the user set
    // I-247: the user just tapped her folder card: the fact, once (her answer to the user's own act: no budget roll, no cooldown).
    const replied = this.read(() => this.ports.ownFolder?.reply(characterId) ?? null, null);
    if (replied) return make('own-folder-reply', { ownFolder: replied }, { budget: false, until: now + 30 * 60_000 });
    // #13: a reminder whose time came (it waits for you to come back; too late and it is missed).
    const reminder = this.dueReminder(characterId, now);
    if (reminder) return reminder;
    // I-304: her question went unanswered for the time she chose: the facts, once ('promise' below: the wait itself is the spacing; no budget roll).
    const waited = this.dueWait(characterId, now);
    if (waited) return waited;
    // I-195: one of her own alarms woke (a time, an event she waited for): the information goes to her like any moment, by the same gates.
    const woken = this.ports.alarms?.due(characterId, now) ?? null;
    if (woken) return alarmMoment(woken, this.id(), characterId, now);
    // #4: still at the computer well past the usual bedtime: once a night, sharing the old rest reminder's night.
    const night = this.read(() => this.ports.nightKey(now), '');
    if (night && active && !this.ports.state.used('late-night', night) && !this.read(() => this.ports.restUsed(night), true)) {
      const late = this.lateNow(now, localMinute, active);
      if (late) {
        this.ports.state.remember('late-night', night);
        return make('late-night', { bedMinute: late.bedMinute, nowMinute: late.nowMinute, nights: late.nights }, { quietOk: true, night });
      }
    }
    // #9: something on the screen while watching together (screenNow is the one check: never read otherwise).
    {
      const seen = this.screenNow(characterId, now);
      if (seen && seen.at !== this.lastScreenAt) {
        this.lastScreenAt = seen.at;
        const day = momentDayKey(now, localMinute, this.knobs);
        const count = this.screenDays.get(day) ?? 0;
        if (now - this.lastScreenSpoke < this.knobs.screen.cooldownMinutes * 60_000) this.journal({ characterId, kind: 'screen', outcome: 'skipped', why: 'cooldown', screen: seen.event });
        else if (count >= this.knobs.screen.perDay) this.journal({ characterId, kind: 'screen', outcome: 'skipped', why: 'cap', screen: seen.event });
        else { this.screenDays.set(day, count + 1); return make('screen', { screen: seen.event }); }
      }
    }
    // #18: out of a full-screen program in Unbound (what was seen meanwhile only while watching together).
    if (fullscreenMinutes !== null) {
      const seen = watching ? this.seenInFullscreen : null;
      this.seenInFullscreen = null;
      if (now - this.lastFullscreen >= this.knobs.fullscreen.cooldownMinutes * 60_000) return make('fullscreen-back', { fullscreenMinutes, ...(seen ? { screen: seen } : {}) });
      this.journal({ characterId, kind: 'fullscreen-back', outcome: 'skipped', why: 'cooldown' });
    }
    // #2: today's first meeting (once a day, whatever then happens to it).
    const today = momentDayKey(now, localMinute, this.knobs);
    if (localMinute >= this.knobs.firstToday.dayStartMinute && localMinute < 22 * 60 && !this.ports.state.used('first-today', today)) {
      const presence = this.read(() => this.ports.presence(), null);
      const bed = usualBedtime(this.ports.state.bedNights(), eveningNightKey(now, localMinute), this.knobs);
      const first = firstToday({ back: presence?.presence === 'back' ? presence.awayMinutes ?? null : null, active, lastInteractionAt: this.read(() => this.ports.lastInteractionAt(), null),
        now, weekday: new Date(now).getDay(), lastNight: localMinute < 720 ? eveningNightKey(now, localMinute) : previousEveningKey(now, localMinute), nights: this.ports.state.bedNights(), bedMinute: bed.minute,
        ...(localMinute < 720 ? { evening: eveningMinute(localMinute) } : {}) }, this.knobs);
      if (first) { this.ports.state.remember('first-today', today); return make('first-today', first); }
    }
    // #3: back at the seat after a short absence (once per return, by chance, with its own spacing).
    if (backMinutes !== null && backAtSeat(backMinutes, this.knobs)) {
      if (now - this.lastBack < this.knobs.back.cooldownMinutes * 60_000) this.journal({ characterId, kind: 'back', outcome: 'skipped', why: 'cooldown' });
      // Words she is holding for you are said on this return: no welcome on top of them.
      else if (this.read(() => this.ports.heldWaiting?.(characterId) === true, false)) this.journal({ characterId, kind: 'back', outcome: 'skipped', why: 'held-words' });
      else if (!(this.random() < this.knobs.back.chance)) this.journal({ characterId, kind: 'back', outcome: 'skipped', why: 'chance' });
      else { this.lastBack = now; return make('back', { awayMinutes: backMinutes }); }
    }
    // #11: she is about to fall asleep and the user is still here: one goodnight a night.
    if (this.knobs.goodnight.enabled && night && active && this.read(() => this.ports.drowsy?.() === true, false) && !this.ports.state.used('goodnight', night)) {
      this.ports.state.remember('goodnight', night);
      return make('goodnight', {}, { quietOk: true });
    }
    // I-189: what the local pose watchers noticed (information only; the same gate, interval and hourly cap as every moment).
    const posed = this.read(() => this.ports.pose?.(now) ?? null, null);
    if (posed) return make(posed.kind, posed.facts);
    // I-247: one day together and no folder of her own yet: the fact, once a day until she has asked once (own.ts has the floor).
    const own = this.read(() => this.ports.ownFolder?.ask(characterId, now) ?? null, null);
    if (own) return make('own-folder', { ownFolder: own });
    return null;
  }

  /** #4: well past the usual bedtime at this hour. */
  protected lateNow(now: number, localMinute: number, active: boolean): ReturnType<typeof lateNight> {
    if (!Number.isFinite(localMinute)) return null;
    const nights = this.ports.state.bedNights(), tonight = eveningNightKey(now, localMinute);
    return wokeAgain(nights, tonight, localMinute, this.knobs) ? null : lateNight({ localMinute, active, bed: usualBedtime(nights, tonight, this.knobs) }, this.knobs);
  }

  /** #13: the reminder whose time came as a moment (journals the ones that went too late). Null when none; the store is asked once per call. */
  protected dueReminder(characterId: string, now: number): Moment | null {
    const reminders = this.ports.reminders;
    if (!reminders) return null;
    let due: ReturnType<ReminderStore['due']> = { item: null, missed: [] };
    try { due = reminders.due(characterId, now, this.rang); } catch { /* none */ }
    for (const _ of due.missed) this.journal({ characterId, kind: 'reminder', outcome: 'expired', why: 'late' });
    if (!due.item) return null;
    // It waits for you; the store says when it is too late (tryAsk).
    const asked = due.item.to ?? due.item.characterId; // said to another than the one who tells it: who that was is part of the fact
    const askedOf = asked === characterId ? null : this.read(() => this.ports.nameOf?.(asked) ?? null, null) || '另一位';
    return { id: this.id(), kind: 'reminder', characterId, at: now, until: Infinity, quietOk: true, budget: false, reminderId: due.item.id,
      facts: { ...(askedOf ? { askedOf } : {}), what: due.item.what, dueAt: due.item.dueAt, lateMinutes: Math.max(0, (now - due.item.dueAt) / 60_000), guessed: due.item.guessed } };
  }

  /** I-304: her wait for an answer whose time came, as a moment. Null: none, or not now. */
  protected dueWait(characterId: string, now: number): Moment | null {
    const waited = this.ports.waits?.due(characterId, now) ?? null;
    return waited && { id: this.id(), kind: 'wait-answer', characterId, at: now, until: waited.until, quietOk: false, budget: false, reminderId: waited.id, facts: {} };
  }
}

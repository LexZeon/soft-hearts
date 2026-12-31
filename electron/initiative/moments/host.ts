// I-188: the moments she recognises locally and then may speak about
// through the existing proactive path. On the one-second clock (no timer of its own) it:
//  1. notes tonight's last active minute (#4 learns the usual bedtime: numbers only);
//  2. recognises at most one moment at a time: a reminder whose time came (#13), a late night past the usual bedtime (#4), something on the
//     screen while watching together (#9), out of a full-screen program in Unbound (#18), the first meeting of the day (#2), her goodnight
//     (#11), back at the seat after a short absence (#3). Each moment
//     is only information handed to her (shared/behaviors/moments/prompt.ts); nothing here plays a reaction or words one for her;
//  3. asks the mood clock for one speech opportunity (MoodHost.welcomeAttention: its interval and hourly cap hold; a promised reminder uses
//     promiseAttention: only the hard state holds) after its own gate (never while typing, in a call, away, asleep or hidden: momentGate);
//  4. the opening choice gives that very cue to the inner loop with focus 'moment' (claims → put), rolling the interaction budget except
//     for a reminder; the inner loop's haiku decides with the moment line in its prompt, through the one proactive-speech gate;
//  5. one journal line per moment when it ends (spoke / quiet / expired / skipped, with a closed why), never a word.
import { randomUUID } from 'node:crypto';
import { onlyStill, type PresenceView } from '../../../shared/senses';
import { eveningNightKey, isNightMinute } from '../../../shared/behaviors/moments/bedtime';
import { momentGate, type Moment, type MomentFacts, type MomentKind, type MomentOutcome, type MomentWhy, type PoseMomentCandidate, type ScreenEvent, type ScreenMomentEvent } from '../../../shared/behaviors/moments/interface';
import { MOMENT_KNOBS, type MomentKnobs } from '../../../shared/behaviors/moments/knobs';
import { momentPromptLine } from '../../../shared/behaviors/moments/prompt';
import { FullscreenTracker, screenMoment } from '../../../shared/behaviors/moments/recognise';
import type { MomentHostPorts, MomentJournalRow } from './ports';
import type { ReminderStore, StoredReminder } from './reminder-store';
import type { RepeatReminders } from './reminder-repeats';
import { OnceReminders } from './reminder-page';
import type { RecentlySaid } from './cancel-target';
import { ReminderChat } from './reminder-chat';
import { repeatLabel } from '../../../shared/behaviors/moments/reminder-repeat';
import { SpokenReminders } from './reminder-spoken';
import { RemindShadow } from './remind-shadow';
import { movePending, type Pending } from './pending';
import type { WaitForAnswer } from './wait-answer';
import { asNow, takenAway } from './still-there';
import { MomentAlarmEvents } from './alarm-events';
import { FirstAgain } from './first-again';
import { SentAgain } from './sent-again';
import { MomentRecognition } from './moment-recognise';

export type { MomentHostPorts, MomentJournalRow };

/** What the opening choice gets for the cue it asked about (claims): whether to roll the budget, and where to say how it went. */
export interface MomentClaim { readonly budget: boolean; readonly still?: boolean; readonly ring?: boolean; readonly film?: boolean; readonly asked?: boolean; put(outcome: 'inner' | 'quiet' | 'budget' | 'held'): void }

const SAVE_EVERY_MS = 60_000;
/** The inner loop answers within its own 60 s request; past this the offer is taken as not said. */
const OFFERED_MS = 90_000;

export class MomentHost extends MomentRecognition {
  private pending: Pending | null = null;
  /** The one of her own moments a due reminder stepped in front of; it takes the slot back when the reminder is over (nothing is dropped). */
  private parked: Pending | null = null;
  private asking: Pending | null = null;
  /** The reminder she said last (T-1545): "不用提醒了" right after it means that one, not another waiting one. */
  private lastSaid: (RecentlySaid & { characterId: string }) | null = null;
  private outcome: 'inner' | 'quiet' | 'budget' | 'held' | null = null;
  private claimed = false;
  /** I-304: the last cue that carried her wait for an answer. */
  private waitCue: string | null = null;
  /** Cues whose moment was ended while her line was on its way (cancelled, switched off, another character): nothing of it comes out. */
  private readonly withdrawn = new Set<string>();
  private readonly fullscreen: FullscreenTracker;
  private fullscreenFor: string | null = null; // whose full-screen timer the tracker holds
  private backHandled = false;
  private lastSave = -Infinity;
  private lastTickAt = -Infinity;
  private readonly alarmEvents: MomentAlarmEvents;
  private readonly firstAgain: FirstAgain;
  protected readonly knobs: MomentKnobs;
  /** I-309: the reminders' old and new way of being taken away, side by side (the chat turn and her finished reply pass through it). */
  readonly remind: RemindShadow;
  private readonly reminderChat: ReminderChat;
  private readonly cancelledByUser: (characterId: string, id: string) => void;
  private readonly notedByUser: (characterId: string) => void;
  private readonly sentAgain: SentAgain;
  /** What the user asks for out loud (a call, push-to-talk): the same reading, once for each thing said. */
  readonly spoken: SpokenReminders;

  constructor(protected readonly ports: MomentHostPorts) {
    super();
    this.knobs = ports.knobs ?? MOMENT_KNOBS;
    this.sentAgain = new SentAgain(() => ports.reminders, () => this.now());
    this.remind = new RemindShadow(ports, () => this.sentAgain.answered());
    this.firstAgain = new FirstAgain(this.knobs);
    this.alarmEvents = new MomentAlarmEvents(ports);
    this.fullscreen = new FullscreenTracker(this.knobs);
    const cancelled = this.cancelledByUser = (characterId: string, id: string) => { ports.repeats?.tick(this.now()); if (this.pending?.moment.reminderId === id) this.end(this.pending, 'cancelled', 'user'); else this.journal({ characterId, kind: 'reminder', outcome: 'cancelled', why: 'user' }); };
    this.spoken = new SpokenReminders({ reminders: () => ports.reminders, characterId: () => this.read(() => ports.characterId(), null), now: () => this.now(), knobs: this.knobs,
      call: () => this.read(() => ports.call() === true, false), chat: () => this.reminderChat, alarms: () => ports.alarms, cancelled });
    this.reminderChat = new ReminderChat({ reminders: () => ports.reminders, characterId: () => this.read(() => ports.characterId(), null), now: () => this.now(), knobs: this.knobs,
      beingSaid: characterId => this.pending?.moment.kind === 'reminder' && this.pending.moment.characterId === characterId ? this.pending.moment.reminderId ?? null : null,
      lastSaid: () => this.lastSaid, saidAnswered: () => { this.lastSaid = null; },
      cancelled,
      noted: this.notedByUser = characterId => this.journal({ characterId, kind: 'reminder', outcome: 'set' }), deskName: () => ports.deskName?.() ?? null,
      herTakes: (text, owner) => ports.alarms?.takes(text, owner) === true, herNoneFits: (text, owner) => ports.alarms?.noneFits(text, owner) ?? 'off',
      readAsUsers: text => ports.alarms?.readAsUsers(text), twin: (characterId, request, now) => this.spoken.twin(characterId, request, now) });
  }

  // ---------------------------------------------------------------- the clock

  tick(): void {
    const now = this.now();
    if (now < this.lastTickAt) this.clockMoved(now - this.lastTickAt); // a step too small for her mood's clock, or nobody to tell us
    this.lastTickAt = now;
    if (!this.visitor()) this.rang.clear();
    const characterId = this.read(() => this.ports.characterId(), null), waits = this.ports.waits;
    waits?.tick(now, () => this.gate());
    this.read(() => this.ports.repeats?.tick(now), undefined); // I-317: before anything asks which reminder is due
    if (!characterId) { if (this.pending) this.end(this.pending, 'skipped', 'switch'); return; }
    const localMinute = this.read(() => this.ports.localMinute(now), NaN);
    const active = this.active(now);
    if (active && !this.visitor() && Number.isFinite(localMinute) && isNightMinute(localMinute)) this.ports.state.noteActive(eveningNightKey(now, localMinute), localMinute);
    if (now - this.lastSave >= SAVE_EVERY_MS) { this.lastSave = now; try { this.ports.state.save(); } catch { /* next minute */ } }
    const watching = this.read(() => this.ports.watching?.() === true, false);
    if (this.fullscreenFor !== characterId) { this.fullscreen.update(null, now); this.fullscreenFor = characterId; } // another character: not the last one's minutes
    const before = this.fullscreen.inFront, fullscreenMinutes = this.fullscreen.update(this.read(() => this.ports.unbound?.() ?? null, null), now);
    if (!before) this.seenInFullscreen = null; // another program: not what the last one showed
    /** Her alarm waits for the user coming out, whatever is in her hand and whether or not she is told of it as a moment (which goes first). */
    const cameOut = () => { if (fullscreenMinutes !== null && !this.visitor()) this.ports.alarms?.event('fullscreen-back'); };
    if (this.fullscreen.inFront) { const seen = this.screenNow(characterId, now); if (seen) this.seenInFullscreen = seen.event; }
    const backMinutes = this.backEpisode();
    this.alarmEvents.tick(characterId, now, active, backMinutes, () => this.screenNow(characterId, now));
    const pending = this.pending;
    this.ports.stageAlarms?.tick(now, () => this.gate());
    if (pending) {
      cameOut();
      if (pending.moment.characterId !== characterId) return this.end(pending, 'skipped', 'switch');
      if (now >= pending.moment.until) return this.end(pending, 'expired', pending.lastWhy ?? 'cap');
      if (pending.moment.kind === 'her-alarm' && pending.moment.reminderId) {
        // I-195: the switch turned off, or she/the user cancelled it, even after the offer went to the inner loop: it does not speak (done() then finds nothing).
        if (!this.read(() => this.ports.alarms?.on === true, false)) return this.end(pending, 'skipped', 'switch');
        if (pending.phase === 'offered' && this.read(() => this.ports.alarms?.keep(characterId, pending.moment.reminderId!, now) ?? null, null) === 'cancelled') return this.end(pending, 'cancelled', 'user');
      }
      if (pending.moment.kind === 'wait-answer') { const over = waits?.over(pending.moment.reminderId, pending.phase === 'offered'); if (over) return this.end(pending, over.outcome, over.why); } // I-304: answered (or a call, the switch, nobody there) meanwhile
      if (pending.phase === 'offered') { if (now - pending.offeredAt > OFFERED_MS) this.notSaid(pending, now); return; }
      // "Out of the full-screen program" waited (she was being typed to) and a program is full screen on her display again: that is no longer true.
      if (pending.moment.kind === 'fullscreen-back' && this.fullscreen.inFront) return this.end(pending, 'skipped', 'switch');
      // Her own moment is only waiting (nothing asked yet): a reminder whose time came, or her wait for an answer (I-304), does not stand behind it (they ask 'promise', no interval).
      // With her own choice switched off, nothing but a reminder can be asked: whatever else holds the slot steps aside for one.
      if (!this.parked && (!isPromiseKind(pending.moment.kind) || (pending.moment.kind !== 'reminder' && !this.read(() => this.ports.enabled() === true, false)))) {
        const due = this.dueReminder(characterId, now) ?? this.dueWait(characterId, now);
        if (due) { this.parked = pending; this.pending = { moment: due, nextTryAt: now, lastWhy: null, phase: 'waiting', cueId: null, offeredAt: 0 }; this.tryAsk(this.pending, now); return; }
      }
      if (now >= pending.nextTryAt) this.tryAsk(pending, now);
      return;
    }
    if (!Number.isFinite(localMinute)) return;
    const moment = this.recognise(characterId, now, localMinute, active, watching, fullscreenMinutes, backMinutes);
    cameOut();
    if (!moment) return this.askFirstAgain(characterId, now);
    this.pending = { moment, nextTryAt: now, lastWhy: null, phase: 'waiting', cueId: null, offeredAt: 0 };
    this.tryAsk(this.pending, now);
  }

  /** Today's first meeting once more (first-again.ts), when nothing else has the slot; not asked this second: it lets go of it again. */
  private askFirstAgain(characterId: string, now: number): void {
    const { pending, givenUp } = this.firstAgain.due(characterId, now, this.read(() => this.ports.lastInteractionAt(), null));
    if (givenUp) this.journal({ kind: 'first-today', ...givenUp });
    if (!pending) return;
    this.pending = pending;
    this.tryAsk(pending, now);
    const taken = pending.phase === 'offered';
    if (!taken && this.pending === pending) this.pending = null;
    this.firstAgain.asked(taken || pending.ended === true, pending.nextTryAt);
  }

  /**
   * The computer's clock was moved (electron/mood/mood-clock.ts tells the inner loop's host, which tells this one, once): every wait here and in what
   * runs on this tick goes on for as long as it had left. An hour of the day (a reminder's, an alarm's) stays that hour.
   */
  clockMoved(by: number): void {
    const now = this.now();
    for (const p of [this.pending, this.parked]) {
      movePending(p, by);
      if (p?.moment.kind === 'late-night' && !this.lateNow(now, this.read(() => this.ports.localMinute(now), NaN), true)) p.moment = { ...p.moment, until: 0 }; // it is not late any more
    }
    this.firstAgain.clockMoved(by);
    this.lastTickAt += by; this.lastSave += by; this.lastScreenSpoke += by; this.lastFullscreen += by; this.lastBack += by;
    if (this.lastSaid) this.lastSaid = { ...this.lastSaid, at: this.lastSaid.at + by };
    this.fullscreen.clockMoved(by);
    this.spoken.clockMoved(by); this.ports.waits?.clockMoved(by); this.ports.alarms?.clockMoved(by); this.ports.stageAlarms?.clockMoved(by);
    this.ports.reminders?.clockMoved(by, now); // the user's reminders and her alarms: one store, told once
  }

  // ---------------------------------------------------------------- the opening choice and the inner loop

  /** The opening choice's claimant: this speech cue is the one a moment just asked for. Null for any other cue. */
  claims(cue: { id?: unknown; kind?: unknown; source?: unknown } | null | undefined): MomentClaim | null {
    const asking = this.asking;
    if (!asking || !cue || cue.kind !== 'speech' || cue.source !== undefined || typeof cue.id !== 'string' || this.claimed) return null;
    this.claimed = true;
    asking.cueId = cue.id;
    if (asking.moment.kind === 'wait-answer') this.waitCue = cue.id;
    return { budget: asking.moment.budget, ...(asking.moment.kind === 'wait-answer' ? { still: true } : {}), ...(asking.moment.kind === 'reminder' && this.visitor() ? { ring: true } : {}), ...(this.filmOn(asking.moment.kind) ? { film: true } : {}), ...(asking.moment.kind === 'reminder' ? { asked: true } : {}), put: outcome => { if (this.asking === asking) this.outcome = outcome; } };
  }

  /** The inner loop, at the offer: the moment this cue carries (focus 'moment'), or null. */
  current(characterId: string): { kind: MomentKind; quietOk: boolean; night?: string; lastTry?: boolean } | null {
    const p = this.asking ?? this.pending;
    if (!p || p.moment.characterId !== characterId || p.cueId === null || this.alarmOff(p)) return null;
    const lastTry = p.moment.kind === 'reminder' && !!p.moment.reminderId && this.read(() => this.ports.reminders?.lastTry(p.moment.reminderId!) === true, false);
    return { kind: p.moment.kind, quietOk: p.moment.quietOk, ...(p.moment.night ? { night: p.moment.night } : {}), ...(lastTry ? { lastTry } : {}) };
  }

  /**
   * What her line is about is still there: asked again before it is shown, and while the shown one is not yet confirmed. A clock set back to before
   * the hour takes a line not yet on the screen back (it comes at its hour); one already there (`shown`) has been said and stays said.
   */
  stands(cueId: string, shown?: () => boolean): boolean {
    const p = this.asking?.cueId === cueId ? this.asking : this.pending?.cueId === cueId ? this.pending : null;
    return !this.withdrawn.has(cueId) && !(p && (takenAway(this.ports, p.moment, this.now()) || (this.notYet(p) && !this.read(() => shown?.() === true, false))));
  }

  /** A cue the inner loop is thinking of is still wanted: it stands, and for her wait (I-304) also the user is not answering now. */
  goesOn(cueId: string): boolean {
    if (!this.stands(cueId)) return false;
    if (cueId !== this.waitCue) return true;
    const p = this.asking ?? this.pending;
    return !!p && p.cueId === cueId && !this.alarmOff(p) && !this.ports.waits?.answering();
  }

  /** I-304: the facts of the wait her cue carries, as they are now (moments/wait-line.ts asks her with them); '' for any other moment. */
  waited(characterId: string): string {
    const p = this.asking ?? this.pending;
    return p && p.moment.characterId === characterId && p.cueId !== null && p.moment.kind === 'wait-answer' ? this.ports.waits?.line(p.moment.reminderId, this.now()) ?? '' : '';
  }

  /** Her prompt's moment line (inner loop context, focus 'moment'). */
  promptLine(characterId: string): string {
    const p = this.asking ?? this.pending;
    if (!p || p.moment.characterId !== characterId || p.cueId === null || this.alarmOff(p)) return '';
    // A reminder that waited for you: how late it is now, not when it was recognised.
    const due = p.moment.kind === 'reminder' || (p.moment.kind === 'her-alarm' && p.moment.facts.alarmWhy === 'time') ? p.moment.facts.dueAt : undefined;
    if (p.moment.kind === 'reminder') p.ring = this.visitor(); // asked as the prompt is built: what it says and what counts as said are one answer
    const rule = p.moment.kind === 'reminder' && p.moment.reminderId ? this.read(() => this.ports.repeats?.ofItem(p.moment.reminderId!) ?? null, null) : null; // I-317
    const moment = due !== undefined ? { ...p.moment, facts: { ...p.moment.facts, ...(rule ? { repeat: repeatLabel(rule) } : {}), lateMinutes: Math.max(0, (this.now() - due) / 60_000), ...(p.ring ? { withheld: true } : {}) } } : p.moment;
    try { return momentPromptLine(asNow(moment, this.now(), this.ports.localMinute)); } catch { return ''; }
  }

  /** A line of her own was shown and kept (`owner`: whose; absent: the desktop one's). */
  herSpoke(owner?: string | null): void {
    const characterId = owner || this.read(() => this.ports.characterId(), null), gone = characterId ? this.firstAgain.spoke(characterId) : null;
    if (gone) this.journal({ kind: 'first-today', ...gone });
  }

  /** I-306: asked for this cue, she chose to say nothing (told before `done`). Only a wait for an answer feels it. */
  silent(cueId: string): void { const p = this.pending; if (!p || p.cueId !== cueId) return; p.chose = true; if (p.moment.kind === 'wait-answer') this.ports.waits?.silent(p.moment.reminderId); }

  /** The inner loop finished the cue it took for a moment: her line was delivered, or it ended without one. */
  done(cueId: string, delivered: boolean, said?: string, cut?: boolean): void {
    const p = this.pending;
    if (!p || p.cueId !== cueId) return;
    if (delivered) {
      if (p.moment.kind === 'wait-answer') this.ports.waits?.spoke(p.moment.reminderId, said); // I-304: how it began
      if (p.moment.kind === 'own-folder' && typeof said === 'string') p.said = said.slice(0, 2000); // I-247: did she ask? (own.ts reads it once)
      if (p.ring && p.moment.reminderId) { this.rung(p.moment.reminderId); this.end(p, 'spoke'); return; } // the user has not heard it: it stays due
      if ((p.moment.kind === 'reminder' || p.moment.kind === 'her-alarm') && p.moment.reminderId) { try { this.ports.reminders?.fired(p.moment.reminderId, this.now()); } catch { /* the in-memory state already moved */ } }
      if (p.moment.kind === 'reminder' && p.moment.reminderId) this.lastSaid = { characterId: p.moment.characterId, id: p.moment.reminderId, what: p.moment.facts.what ?? '', at: this.now(), dueAt: p.moment.facts.dueAt };
      if (p.moment.kind === 'screen') this.lastScreenSpoke = this.now();
      this.end(p, 'spoke');
      return;
    }
    this.notSaid(p, this.now(), cut);
  }

  /** She rang for it without the words: once for it and for the ones alike (reminder-store.ts). */
  private rung(id: string): void { for (const one of [id, ...this.ports.reminders?.alike(id) ?? []]) this.rang.add(one); }

  /** The user's message of this chat turn and what it did to the user's reminders (reminder-chat.ts). `owner`: whose turn (null: the desktop one). */
  chatTurn(text: unknown, visitor = false, owner: string | null = null): string {
    const theirs = visitor || (!!owner && owner !== this.read(() => this.ports.characterId(), null));
    return this.sentAgain.turn(text, () => this.spoken.typed(text, theirs, () => this.reminderChat.turn(text, visitor, owner)));
  }

  /** The clock stopped before the next minute's save. Queue the latest night first, then wait for it. */
  flushNight(): Promise<void> { this.ports.state.save(); return this.ports.state.flush(); }

  /** 数据地图 (I-188): the reminder store, so deleting a character takes her reminders. */
  get reminderStore(): ReminderStore | null { return this.ports.reminders ?? null; }
  /** The one-off ones as the user's page lists and stops them: a stop is told here as words in chat are. */
  readonly once = new OnceReminders(() => this.ports.reminders, (characterId, id) => this.userCancelled(characterId, id), () => this.ports.repeats);
  /** I-317: the repeating ones (deleting a character takes hers; the user's page lists them). */
  get repeats(): RepeatReminders | null { return this.ports.repeats ?? null; }

  // I-317: what the small model's read does to the user's reminders is told to the host as the user's own words are (electron/wiring/reminder-ear-wiring.ts).
  time(): number { return this.now(); }
  rangLately(): boolean { return !!this.lastSaid && this.now() - this.lastSaid.at <= this.knobs.reminder.justSaidMinutes * 60_000; }
  userCancelled(characterId: string, id: string): void { this.cancelledByUser(characterId, id); }
  userNoted(characterId: string): void { this.notedByUser(characterId); }
  notedLine(item: StoredReminder, aside: string | null): string { return this.reminderChat.notedLine(item, this.now(), aside); }

  /** Developer view and tests: the moment waiting now (kind and phase only). */
  view(): { kind: MomentKind; phase: 'waiting' | 'offered'; why: MomentWhy | null } | null {
    const p = this.pending;
    return p ? { kind: p.moment.kind, phase: p.phase, why: p.lastWhy } : null;
  }

  // ---------------------------------------------------------------- inside

  /** I-195: a pending alarm of hers while the switch is off (I-304: or her wait is over): the inner loop is told nothing (no moment, no line). */
  private alarmOff(p: Pending): boolean { return p.moment.kind === 'wait-answer' ? !this.ports.waits?.line(p.moment.reminderId, this.now()) : p.moment.kind === 'her-alarm' && !this.read(() => this.ports.alarms?.on === true, false); }

  private tryAsk(p: Pending, now: number): void {
    if (this.notYet(p)) return this.putBack();
    if (p.moment.kind === 'her-alarm' && p.moment.reminderId) {
      // I-195: the switch turned off meanwhile: nothing fires (the alarm stays, dormant); the store gives up a late one or a cancelled one is gone.
      if (!this.read(() => this.ports.alarms?.on === true, false)) return this.end(p, 'skipped', 'switch');
      const state = this.read(() => this.ports.alarms?.keep(p.moment.characterId, p.moment.reminderId!, now) ?? null, null);
      if (state !== 'due') return this.end(p, state === 'missed' ? 'expired' : 'cancelled', state === 'missed' ? 'late' : 'user');
    }
    if (p.moment.kind === 'reminder' && p.moment.reminderId) {
      // The store decides when a reminder is too late (lateHours: 'missed'); cancelled in chat meanwhile: 'cancelled'.
      let state: string | null = null;
      try { this.ports.reminders?.due(p.moment.characterId, now); state = this.ports.reminders?.stateOf(p.moment.reminderId) ?? null; } catch { state = null; }
      if (state !== 'due') return this.end(p, state === 'missed' ? 'expired' : 'cancelled', state === 'missed' ? 'late' : 'user');
    }
    // I-203: the user's next chat turn already heard the facts of this cut (close-cut.ts turnLine): no immediate turn after that.
    if (p.moment.kind === 'close-cut' && p.moment.cutId !== undefined && !this.read(() => this.ports.closeCut?.live(p.moment.cutId!) === true, false)) return this.end(p, 'skipped', 'user');
    // I-247: the switch went off or she has asked meanwhile; or a chat turn already carried the user's answer.
    if ((p.moment.kind === 'own-folder' || p.moment.kind === 'own-folder-reply') && !this.read(() => this.ports.ownFolder?.live(p.moment.kind as 'own-folder', p.moment.characterId) === true, false))
      return this.end(p, 'skipped', p.moment.kind === 'own-folder' ? 'switch' : 'user');
    const why = this.gate(p.moment.kind) ?? (p.moment.kind === 'wait-answer' && this.ports.waits?.answering() ? 'answering' : null); // I-304: the user is answering, the words are not there yet
    if (why) { p.lastWhy = why; p.nextTryAt = now + this.knobs.ask.retrySeconds * 1000; return; }
    this.asking = p; this.outcome = null; this.claimed = false; p.cueId = null;
    let made = false;
    try { made = this.ports.askSpeech(isPromiseKind(p.moment.kind) ? 'promise' : 'capped') === true; } catch { made = false; } // I-203: a cut is not autonomous: no cooldown; I-247: nor her answer to the user's tap
    const claimed = this.claimed, outcome = this.outcome;
    this.asking = null; this.claimed = false; this.outcome = null;
    // Its spacing counts from when she was told (or her budget said no), not from when it was noticed: one that never reached her is no greeting.
    if (made && claimed && p.moment.kind === 'fullscreen-back' && (outcome === 'inner' || outcome === 'budget')) this.lastFullscreen = now;
    if (made && claimed && outcome === 'inner') { p.phase = 'offered'; p.offeredAt = now; if (p.moment.kind === 'wait-answer') this.ports.waits?.told(p.moment.reminderId); return; }
    p.cueId = null;
    if (made && claimed && outcome === 'budget') return this.end(p, 'quiet', 'budget');
    p.lastWhy = !made ? 'cap' : outcome === 'held' ? 'away' : 'refused';
    p.nextTryAt = now + this.knobs.ask.retrySeconds * 1000;
  }

  /** `cut`: the user or the app took the turn back (typing, a message, hidden); that is no try of hers. */
  private notSaid(p: Pending, now: number, cut = false): void {
    const taken = takenAway(this.ports, p.moment, now);
    if (taken) return this.end(p, taken.outcome, taken.why);
    p.phase = 'waiting'; p.cueId = null;
    if (p.moment.kind === 'fullscreen-back' && !p.chose) this.lastFullscreen = -Infinity; // offered and cut or never answered: no greeting, no half hour
    // Rung for a visitor and nothing came out: it has rung, and it is still the user's. Someone else sat down meanwhile: not a try (tries run out).
    if (p.ring && p.moment.reminderId) { this.rung(p.moment.reminderId); this.end(p, 'quiet', 'not-said'); return; }
    if ((p.moment.kind === 'reminder' || p.moment.kind === 'her-alarm') && this.visitor()) { p.lastWhy = 'away'; p.nextTryAt = now + this.knobs.ask.retrySeconds * 1000; return; }
    if ((p.moment.kind === 'reminder' || p.moment.kind === 'her-alarm') && p.moment.reminderId) {
      // It waits while the user is at it (the gate) and is asked again after.
      if (cut) { p.lastWhy = 'not-said'; p.nextTryAt = now + this.knobs.ask.retrySeconds * 1000; return; }
      let state: string | null = null;
      try { state = this.ports.reminders?.tried(p.moment.reminderId, now) ?? null; } catch { state = null; }
      if (state === 'due') { p.lastWhy = 'not-said'; p.nextTryAt = this.ports.reminders?.nextTry(p.moment.reminderId) ?? now + this.knobs.reminder.retryMinutes * 60_000; return; }
    }
    // Today's first meeting and no answer from her (not her silence, not the user taking the turn): asked again later.
    if (p.moment.kind === 'first-today' && !p.chose && !cut) {
      if (this.firstAgain.keep(p, now)) { this.pending = this.parked; this.parked = null; return; }
      return this.end(p, 'quiet', 'ask-failed');
    }
    this.end(p, 'quiet', p.moment.kind === 'wait-answer' && this.ports.waits?.answering() ? 'answering' : 'not-said');
  }

  /** The clock was set back to before the hour it is for: it leaves her hand and comes again at that hour (nothing is written down). */
  private notYet(p: Pending): boolean { return !!p.moment.reminderId && this.read(() => this.ports.reminders?.early(p.moment.reminderId!, this.now()) === true, false); }
  private putBack(): void { this.pending = this.parked; this.parked = null; }

  private end(p: Pending, outcome: MomentOutcome, why?: MomentWhy): void {
    p.ended = true;
    // Ended with her line still on its way, and not by running out of time: it was taken back.
    if (p.phase === 'offered' && p.cueId && outcome !== 'spoke' && outcome !== 'expired') this.withdrawn.add(p.cueId);
    if (this.pending === p) { this.pending = this.parked; this.parked = null; }
    if (p.moment.kind === 'close-cut' && p.moment.cutId !== undefined) { const id = p.moment.cutId; this.read(() => { this.ports.closeCut?.settled(id, outcome === 'spoke'); return true; }, false); } // I-203: not said: her next chat turn hears it
    if (p.moment.kind === 'wait-answer') this.ports.waits?.finished(p.moment.reminderId); // I-304
    if (p.moment.kind === 'own-folder' || p.moment.kind === 'own-folder-reply') { const kind = p.moment.kind, said = p.said; p.said = undefined; this.read(() => { this.ports.ownFolder?.ended(kind, p.moment.characterId, outcome, why, said); return true; }, false); } // I-247
    this.journal({ characterId: p.moment.characterId, kind: p.moment.kind, outcome, ...(why ? { why } : {}), ...(p.moment.facts.screen ? { screen: p.moment.facts.screen } : {}) });
  }

  protected visitor(): boolean { return this.read(() => this.ports.visitor?.() === true, false); }

  /** The one gate: never while typing, in a call, asleep, hidden, away (or with the switch off); with someone else there, only the user's reminder. */
  protected gate(kind?: MomentKind): MomentWhy | null {
    const presence = this.read(() => this.ports.presence(), null);
    const on = () => kind === 'reminder' && this.ports.remindersEnabled ? this.ports.remindersEnabled() : this.ports.enabled();
    const why = momentGate({ enabled: this.read(() => on() === true, false), typing: this.read(() => this.ports.typing() === true, true),
      call: this.read(() => this.ports.call() === true, true) || presence?.presence === 'meeting', asleep: this.read(() => this.ports.asleep() === true, true),
      visible: this.read(() => this.ports.visible() === true, false), away: presence?.presence === 'away' && !this.filmOn(kind, presence) });
    if (!why && kind !== undefined && isOwnKind(kind) && this.read(() => this.ports.serious?.() === true, false)) return 'cap'; // the journal's plain word for "not now": it never says why
    return why ?? (kind !== 'reminder' && this.visitor() ? 'away' : null);
  }

  /** The user's own reminder, and all that says nobody is there is still keys, during a film they watch together. */
  private filmOn(kind: MomentKind | undefined, presence = this.read(() => this.ports.presence(), null)): boolean {
    return kind === 'reminder' && onlyStill(presence) && this.read(() => this.ports.filmPlaying?.(this.ports.characterId() ?? '') === true, false);
  }

  /** The minutes away of a return the presence judgment just reported ('back'), once per return; null otherwise. */
  private backEpisode(): number | null {
    const presence = this.read(() => this.ports.presence(), null);
    if (presence?.presence !== 'back') { this.backHandled = false; return null; }
    if (this.backHandled) return null;
    this.backHandled = true;
    return typeof presence.awayMinutes === 'number' ? presence.awayMinutes : null;
  }

  protected screenNow(characterId: string, now: number): { event: ScreenMomentEvent; at: number } | null {
    if (!this.read(() => this.ports.watching?.() === true, false)) return null;
    return screenMoment(this.read(() => this.ports.screen?.(characterId) ?? null, null), now, this.knobs);
  }

  private active(now: number): boolean {
    const idle = this.read(() => this.ports.idleSeconds(), null);
    if (typeof idle === 'number' && Number.isFinite(idle) && idle >= 0 && idle <= this.knobs.active.idleSeconds) return true;
    const at = this.read(() => this.ports.lastInteractionAt(), null);
    return typeof at === 'number' && Number.isFinite(at) && at <= now && now - at <= this.knobs.active.interactionMinutes * 60_000;
  }

  protected journal(row: MomentJournalRow): void { try { this.ports.journal?.(row); } catch { /* the journal never changes what she does */ } }
  protected read<T>(get: () => T, fallback: T): T { try { return get(); } catch { return fallback; } }
  protected random(): number { try { const value = (this.ports.random ?? Math.random)(); return Number.isFinite(value) ? value : 1; } catch { return 1; } }
  protected id(): string { try { return (this.ports.createId ?? randomUUID)(); } catch { return `m${this.now()}`; } }
  private now(): number { try { const value = (this.ports.clock ?? Date.now)(); return Number.isFinite(value) ? value : Date.now(); } catch { return Date.now(); } }
}

/** Raised by her for its own sake: not what the user set or did, nor the time she chose herself to come back to something. */
function isOwnKind(kind: MomentKind): boolean { return !isPromiseKind(kind) && kind !== 'her-alarm'; }
/** The moments that answer the user (a reminder they asked for, a cut kiss, a tap on her folder card) ask with no interval; the rest are her own and wait their turn. */
function isPromiseKind(kind: MomentKind): boolean { return kind === 'reminder' || kind === 'close-cut' || kind === 'own-folder-reply' || kind === 'wait-answer'; }

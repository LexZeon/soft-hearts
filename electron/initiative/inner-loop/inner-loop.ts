import { randomUUID } from 'node:crypto';
import type { MoodParameters } from '../../../shared/foundation/mood';
import type { ProactiveSpeechLease } from '../../../shared/brain';
import { INNER_INITIATIVE_LABEL, REMINDER_INITIATIVE_LABEL } from '../../../shared/senses';
import { innerLoopUserRecentlyActive, parseInnerLoopDecision, sanitizeInnerLoopDiagnostic, type InnerLoopAction, type InnerLoopCueKind, type InnerLoopDecision,
  type InnerLoopDiagnostic, type InnerLoopFocus, type InnerLoopQuiet, type InnerLoopResult } from '../../../shared/initiative/inner-loop';
import { asksNoAnswer } from '../../../shared/behaviors/impulse/answered';
import type { HerLifeActivity, HerLifeSwitchOffer } from '../../../shared/stage';
import { softTouchFact, softTouchNow, touchStopsAtQuiet } from '../../../shared/mood';
import { beginDay, cancelDay, settleDay, splitDayAnswer, type InnerLoopDayCall, type InnerLoopDayFields } from './her-day';
import { cueOpen, innerCue } from './inner-cue';
import { ACK_MS, DECIDE_MS, NO_USAGE, REQUEST_MS, frozen, remember, untilAborted, usage } from './engine-helpers';
import { drawRhythm, rhythmFactor, talkScale } from './pace';
import type { InnerLoopClaim, InnerLoopDependencies, InnerLoopMessage, InnerLoopUsage } from './ports';
export type { InnerLoopClaim, InnerLoopDependencies, InnerLoopMessage, InnerLoopUsage } from './ports';

interface Pending {
  claim: InnerLoopClaim;
  lease: ProactiveSpeechLease;
  allowSpeech: boolean;
  /** The night this opportunity may spend its one rest reminder on, or null. */
  reminderNight: string | null;
  quiet: InnerLoopQuiet;
  deadline: number;
  message: InnerLoopMessage | null;
  offeredAt: number | null;
  presenting: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  called: boolean;
  /** The host offered "邀请玩猜拳" on this opportunity. */
  play: boolean;
  /** I-020 #10: what the opening choice gave it for (undefined: a motion opportunity, or a caller without the choice). */
  focus: InnerLoopFocus | undefined;
  decision: InnerLoopAction;
  ms: number | null;
  usage: InnerLoopUsage | null;
  releaseAbort: () => void;
  /** The line asks for no answer (shared/behaviors/impulse/answered.ts). */
  noAnswer: boolean;
}

/**
 * Her own decision on a mood cue. Motion cues come straight here; a speech cue comes only when the opening choice
 * (electron/brain/opening-host.ts, I-020 #10) gave it her small feeling, an invite to play or the night's rest reminder
 * (`focus`). It owns at most one motion/speech opportunity at a time, holds the shared proactive-speech gate while deciding, and asks
 * the model at most once per opportunity (motion: at most every 2 × motionIntervalMs). Anything other
 * than a valid, visibly presented decision is "do nothing"; late results are dropped. No timer of its own.
 */
export class InnerLoop {
  private pending: Pending | null = null;
  private readonly claimed = new Set<string>();
  private readonly seen = new Set<string>();
  /** Last model call per character, either cue kind: a speech decision could already choose a motion. */
  private readonly lastAsked = new Map<string, number>();
  /** The last ask of her own (never a touch's answer): 「少一点」 spaces her speech from it. */
  private readonly lastOwnAsked = new Map<string, number>();
  /** I-013: the random multiplier drawn after the last real ask, per character. */
  private readonly rhythmDraw = new Map<string, number>();
  private readonly saidAt = new Map<string, number>();
  private disposed = false;
  private lastNow = -Infinity;
  private readonly clock: () => number;
  constructor(private readonly deps: InnerLoopDependencies) { this.clock = deps.clock ?? Date.now; }

  get busy(): boolean { return this.pending !== null; }
  /** The computer's clock was moved (electron/mood/mood-clock.ts): the high mark starts again, and what was noted is as long ago as it was. */
  clockMoved(by: number): void {
    this.lastNow = -Infinity;
    if (this.pending) { this.pending.deadline += by; if (this.pending.offeredAt !== null) this.pending.offeredAt += by; }
    for (const times of [this.lastAsked, this.lastOwnAsked, this.saidAt]) for (const [id, at] of times) times.set(id, at + by);
  }
  /** Her answer to a touch is being thought of or shown: your hand again does not end it (initiative-wiring.ts cancelProactiveVision). */
  get answeringTouch(): boolean { return this.pending?.focus === 'touch'; }
  /** An offered line waiting for the companion's acknowledgement. */
  owns(id: unknown): boolean { return typeof id === 'string' && this.pending?.message?.id === id; }
  /** Cues this loop took; the host hides them from the renderer (no fixed line, no rule motion). */
  claims(cueId: unknown): boolean { return typeof cueId === 'string' && this.claimed.has(cueId); }

  /**
   * `focus` (I-020 #10): the opening choice gave this speech cue her small feeling ('mood'), an invite to play ('play') or the night's
   * rest reminder ('rest'); with a focus a listen-together pause-point cue (one with a source) is taken too. Without one a speech cue
   * keeps its old meaning (a source cue is refused, the invite is offered when eligible): single-claimant harnesses and the old arm
   * of the frequency comparison.
   */
  offerOpportunity(value: unknown, focus?: InnerLoopFocus): boolean {
    const cue = innerCue(value, focus !== undefined);
    if (!cue) return false;
    if (this.claimed.has(cue.id)) return true;
    if (this.disposed || this.seen.has(cue.id)) return false;
    // Decided once, on first sight: a cue the renderer may already show is never taken later.
    remember(this.seen, cue.id);
    const now = this.now();
    if (!Number.isFinite(now) || !cueOpen(cue, now, this.deps.asOf) || this.pending) return false;
    if (!this.safe(() => this.deps.enabled(focus, cue.id))) return false;
    if (!this.safe(() => this.deps.canStart(focus))) return false;
    let scope: { characterId: string; gateScope: string } | null = null;
    let p: MoodParameters;
    try { scope = this.deps.scope(); p = this.deps.parameters(); } catch { return false; }
    if (!scope) return false;
    const claim: InnerLoopClaim = { id: cue.id, kind: cue.kind, at: cue.at, characterId: scope.characterId };
    if (this.saidAt.has(scope.characterId)) claim.saidAt = this.saidAt.get(scope.characterId); // I-309: a fact for her prompt
    let quiet: InnerLoopQuiet;
    try { quiet = this.deps.quiet(); } catch { quiet = { asleep: false, drowsy: false, night: false, quiet: true }; }
    if (cue.kind === 'motion') {
      const last = this.lastAsked.get(scope.characterId);
      // A motion opportunity asks the model at most once per 2 × the card's motion interval
      // (since the last call of either kind); the others keep the existing rule motion.
      // With the rhythm (I-013): x her last random draw x the night / user-away stretch (all >= 1).
      if (last !== undefined && now >= last && now - last < 2 * p.frequency.motionIntervalMs * rhythmFactor(this.deps.rhythm, this.rhythmDraw.get(scope.characterId) ?? 1, quiet)) return false;
    }
    if (quiet.asleep) {
      if (cue.kind !== 'speech') return false;
      this.sleptThrough(claim);
      return true;
    }
    const speechLimits = p.frequency.speechPerHour > 0 && p.frequency.speechWithoutReply > 0;
    // I-188: a recognised moment (information for her, never a scripted reaction); its late night spends the night's one rest reminder.
    let moment: { kind?: string; quietOk: boolean; night?: string } | null = null;
    if (focus === 'moment') { try { moment = cue.kind === 'speech' ? this.deps.moment?.current(scope.characterId) ?? null : null; } catch { moment = null; } if (!moment) return false; }
    // your own touch at night or drowsy may be answered once, softly. It spends no rest reminder; nothing else is loosened.
    const soft = cue.kind === 'speech' && focus === 'touch' && this.softTouch(cue.id, quiet);
    const reminderNight = soft ? null : moment ? (moment.night ? this.momentNight(moment.night) : null) : cue.kind === 'speech' ? this.reminderNight(now, p, quiet) : null;
    if (moment?.night && !reminderNight) return false;
    // The card's speech counts are for her speaking up on her own: a reminder the user set is not that.
    const allowSpeech = cue.kind === 'speech' && (speechLimits || moment?.kind === 'reminder') && (!quiet.quiet || soft || reminderNight !== null || moment?.quietOk === true);
    if (moment) { if (!allowSpeech) return false; if (quiet.quiet && moment.quietOk) quiet = { ...quiet, quiet: false }; }
    else if (reminderNight) quiet = { ...quiet, restReminder: true };
    else if (soft && allowSpeech) quiet = { ...quiet, quiet: false, softTouch: softTouchFact(quiet) };
    // With "少一点" the speech cues she could really speak on are spaced out the same way (the card's caps still decide the rest).
    // An answer to a touch is not her seeking you out: 「少一点」's spacing neither holds it nor counts from it (2026-12-21).
    if (cue.kind === 'speech' && focus !== 'touch' && this.paced(scope.characterId, p, quiet, allowSpeech, now)) return false;
    // I-050: the keepsake line needs a speech opportunity that may really speak (not the quiet hours) and a source for the written line.
    if (focus === 'keepsake' && (cue.kind !== 'speech' || !allowSpeech || !this.deps.keepsake)) return false;
    // I-086: handing you something needs a line that may really be said, and the host that starts the stage.
    if (focus === 'give' && (cue.kind !== 'speech' || !allowSpeech || !this.deps.give)) return false;
    // I-136: answering a touch needs a line that may really be said (not the quiet hours, the card's speech limits on).
    if (focus === 'touch' && (cue.kind !== 'speech' || !allowSpeech || quiet.quiet)) return false;
    let lease: ProactiveSpeechLease | null = null;
    try { lease = this.deps.gate.tryAcquire({ scope: scope.gateScope, opportunityId: cue.id, expiresAt: now + REQUEST_MS }, 'inner'); }
    catch { lease = null; }
    if (!lease) return false;
    remember(this.claimed, cue.id);
    // I-050: a keepsake line is already written; no model is asked, so the call spacing is not moved.
    if (focus !== 'keepsake') { this.lastAsked.set(scope.characterId, now); drawRhythm(this.deps.rhythm, this.rhythmDraw, scope.characterId, p); }
    if (focus !== 'keepsake' && focus !== 'touch') this.lastOwnAsked.set(scope.characterId, now);
    const pending: Pending = { claim, lease, allowSpeech, reminderNight, quiet: { ...quiet }, deadline: now + REQUEST_MS,
      message: null, offeredAt: null, presenting: false, timer: null, called: false, play: false, focus: cue.kind === 'speech' ? focus : undefined, decision: 'none', ms: null,
      usage: null, releaseAbort: () => {}, noAnswer: asksNoAnswer(focus, moment?.kind) };
    const aborted = () => { if (this.pending === pending) this.finish(pending, 'cancelled'); };
    lease.signal.addEventListener('abort', aborted, { once: true });
    pending.releaseAbort = () => lease!.signal.removeEventListener('abort', aborted);
    this.pending = pending;
    void this.run(pending);
    return true;
  }

  /**
   * A speech cue she has nothing to say on (night, drowsy, limits) is a look-only call: it takes the night / user-away stretch too (x her last
   * random draw, but only when the stretch applies); with "少一点" the ones she could speak on are spaced the same way. Refused, the opening
   * choice reads it as "这次不说" and returns the quota.
   */
  private paced(characterId: string, p: MoodParameters, quiet: Readonly<InnerLoopQuiet>, allowSpeech: boolean, now: number): boolean {
    if (!this.deps.rhythm || (allowSpeech && talkScale(this.deps.rhythm) <= 1)) return false;
    const last = this.lastOwnAsked.get(characterId), stretch = rhythmFactor(this.deps.rhythm, 1, quiet);
    return stretch > 1 && last !== undefined && now >= last && now - last < 2 * p.frequency.motionIntervalMs * stretch * (this.rhythmDraw.get(characterId) ?? 1);
  }

  /**
   * Look, don't take (I-136, 2026-12-21): what of her own keeps an answer to a touch back now: 'night' (asleep, or a quiet that is neither night
   * nor drowsiness: since 2026-12-22 those two only make the answer soft), 'cap' (her
   * speech limits are zero), 'her-line' (another opportunity is with her). Null: nothing of the loop's.
   */
  touchBlock(): 'night' | 'cap' | 'her-line' | null {
    if (this.pending) return 'her-line';
    let p: MoodParameters;
    try { p = this.deps.parameters(); } catch { return 'her-line'; }
    const quiet = this.quietNow();
    if (touchStopsAtQuiet(quiet)) return 'night';
    if (!(p.frequency.speechPerHour > 0 && p.frequency.speechWithoutReply > 0)) return 'cap';
    return null;
  }

  /** She is asleep (asleep / micro-awake), by the same quiet rules as her own decisions; electron/initiative/inner-loop/claim.ts asks it for every claimant. */
  asleep(): boolean {
    try { return this.deps.quiet().asleep === true; } catch { return false; }
  }

  /** The quiet rules now (night, drowsy, asleep), for the opening choice's "深夜""有点困". An unreadable clock counts as quiet. */
  quietNow(): InnerLoopQuiet {
    try { return { ...this.deps.quiet() }; } catch { return { asleep: false, drowsy: false, night: false, quiet: true }; }
  }

  /**
   * Look, don't take (I-020 #10): would offerOpportunity(cue, focus) take this cue now? The same gates (switch, expression gate, a
   * live cue never seen before, nothing pending, a scope), without remembering the cue, holding the gate or asking anything.
   */
  canTake(value: unknown, focus?: InnerLoopFocus): boolean {
    const cue = innerCue(value, focus !== undefined);
    if (!cue || this.disposed || this.pending || this.claimed.has(cue.id) || this.seen.has(cue.id)) return false;
    const now = this.now();
    if (!Number.isFinite(now) || !cueOpen(cue, now, this.deps.asOf)) return false;
    if (!this.safe(() => this.deps.enabled(focus, cue.id)) || !this.safe(() => this.deps.canStart(focus))) return false;
    try { return !!this.deps.scope(); } catch { return false; }
  }

  /**
   * Look, don't take: this speech opportunity would be the night's one rest reminder: quiet
   * (night or drowsy, not asleep), the user evidently awake, not yet reminded tonight. Nothing is remembered.
   */
  restReminderDue(): boolean {
    const now = this.now();
    if (!Number.isFinite(now)) return false;
    let p: MoodParameters;
    try { p = this.deps.parameters(); } catch { return false; }
    const quiet = this.quietNow();
    return !quiet.asleep && this.reminderNight(now, p, quiet) !== null;
  }

  /** I-188: a late-night moment's night, if its one rest reminder is still unspent (never twice a night with the old reminder). */
  private momentNight(night: string): string | null {
    try { return this.deps.restReminder && !this.deps.restReminder.used(night) ? night : null; } catch { return null; }
  }

  /** The night this speech opportunity may spend its one rest reminder on, or null. */
  private reminderNight(now: number, p: MoodParameters, quiet: InnerLoopQuiet): string | null {
    const speechLimits = p.frequency.speechPerHour > 0 && p.frequency.speechWithoutReply > 0;
    if (!quiet.quiet || !speechLimits || !this.deps.restReminder) return null;
    try {
      const reminder = this.deps.restReminder, night = reminder.nightKey(now);
      return innerLoopUserRecentlyActive(reminder.lastInteractionAt(), now, p) && !reminder.used(night) ? night : null;
    } catch { return null; }
  }

  /**
   * A speech cue she sleeps through (claimMoodCue gives it to nobody): silence without a model call, its quota returned
   * (the cooldown stays), recorded as 睡着. Unlike offerOpportunity it needs neither the switch, the expression gate nor
   * Claude, and takes a listen-together cue too: nothing is shown or asked either way. True: taken (claims() then holds it).
   */
  silence(value: unknown): boolean {
    const cue = innerCue(value, true);
    if (!cue || cue.kind !== 'speech') return false;
    if (this.claimed.has(cue.id)) return true;
    if (this.disposed || this.seen.has(cue.id)) return false;
    remember(this.seen, cue.id);
    let scope: { characterId: string; gateScope: string } | null = null;
    try { scope = this.deps.scope(); } catch { scope = null; }
    if (!scope) return false;
    this.sleptThrough({ id: cue.id, kind: cue.kind, at: cue.at, characterId: scope.characterId });
    return true;
  }

  /** Renderer acknowledgement of the offered bubble; commits only after host-confirmed presentation. */
  async ack(id: unknown): Promise<boolean> {
    const pending = this.pending, now = this.now();
    if (!pending || typeof id !== 'string' || pending.message?.id !== id || pending.offeredAt === null || pending.presenting) return false;
    if (!this.live(pending) || now - pending.offeredAt < 0 || now - pending.offeredAt >= ACK_MS) {
      this.finish(pending, 'undelivered');
      return false;
    }
    pending.presenting = true;
    try {
      const presentation = frozen(pending.message!);
      const shown = await untilAborted(this.deps.present(presentation, pending.lease.signal), pending.lease.signal);
      const completedAt = this.now();
      if (shown !== true || !this.live(pending) || completedAt - pending.offeredAt < 0 || completedAt - pending.offeredAt >= ACK_MS) {
        if (this.pending === pending) this.finish(pending, 'undelivered');
        return false;
      }
      // No await between this exact proof and the commit.
      if (this.deps.presentationCurrent(presentation) !== true || !pending.lease.commit()) {
        this.finish(pending, 'undelivered');
        return false;
      }
      const message = structuredClone(pending.message!);
      const invited = pending.decision === 'invite', gave = pending.focus === 'give' && pending.decision === 'speak';
      this.finish(pending, 'delivered');
      this.saidAt.set(pending.claim.characterId, this.now());
      // G1: the invitation was really shown and committed; only now do the game's buttons appear.
      if (invited) { try { this.deps.play?.invited(pending.claim); } catch { /* The game host refused; the line stays a line. */ } }
      // I-086: her line is out; now the stage hands it over (the host re-checks everything; a refusal leaves the line a line).
      if (gave) { try { this.deps.give?.delivered(pending.claim, message.text); } catch { /* The line stays a line. */ } }
      // An archive failure cannot repeat a presentation or spend another opportunity.
      try { void this.deps.archive(message, pending.claim.characterId, pending.noAnswer).catch(() => {}); } catch { /* Text stays visible; only the record is lost. */ }
      return true;
    } catch {
      if (this.pending === pending) this.finish(pending, 'undelivered');
      return false;
    }
  }

  /** User input, a new message, hiding, a character switch or the switch turning off. */
  cancel(): void { if (this.pending) this.finish(this.pending, 'cancelled'); }

  /**
   * Developer test command only (electron/safety/test-commands/): forget when the model was last asked, so a test motion
   * opportunity is not held back by the 2 x motion-interval pacing. Quotas, gates and everything else are untouched.
   */
  resetPacing(): void { this.lastAsked.clear(); this.lastOwnAsked.clear(); }

  /** Called from the existing one-second mood tick: no timer of its own. */
  sweep(): void {
    const pending = this.pending;
    if (pending && !this.live(pending)) this.finish(pending, this.now() >= pending.deadline ? 'timeout' : 'cancelled');
  }

  dispose(): void { this.cancel(); this.disposed = true; }

  private async run(pending: Pending): Promise<void> {
    // Leave the mood publish callback before reading context (chatContext reads the mood host again).
    await Promise.resolve();
    if (!this.live(pending)) { if (this.pending === pending) this.finish(pending, 'cancelled'); return; }
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), this.deps.decideTimeoutMs ?? DECIDE_MS);
    timer.unref?.();
    const signal = AbortSignal.any([pending.lease.signal, timeout.signal]);
    const started = this.now();
    let text: string;
    let offer: HerLifeSwitchOffer | null = null;
    let own: InnerLoopDecision | null | undefined;
    let day: InnerLoopDayCall | null = null, dayFields: InnerLoopDayFields | null = null;
    if (pending.claim.kind === 'motion') { try { offer = this.deps.herLife?.offer(pending.claim) ?? null; } catch { offer = null; } }
    // #10: the invite is offered when the opening choice picked it (or, without the choice, whenever eligible); never for 'mood' or 'rest'.
    if (pending.claim.kind === 'speech' && pending.allowSpeech && !pending.reminderNight && !pending.quiet.softTouch && this.deps.play && pending.focus !== 'mood' && pending.focus !== 'rest' && pending.focus !== 'keepsake' && pending.focus !== 'give' && pending.focus !== 'moment') {
      try { pending.play = this.deps.play.eligible(pending.claim, pending.quiet) === true; } catch { pending.play = false; }
    }
    try {
      const focus = pending.focus, mine = focus === 'moment' ? this.deps.moment?.own?.(pending.claim) ?? null : null;
      if (mine) {
        pending.called = true; text = '';
        const line = await untilAborted(mine(signal), signal);
        own = line === null ? null : line ? { action: 'speak', text: line } : { action: 'none' };
      } else if (focus === 'keepsake') {
        // I-050: no prompt and no call; the line she wrote with the keepsake (or nothing, then she says nothing).
        let line: string | null = null;
        try { line = this.deps.keepsake?.line(pending.claim) ?? null; } catch { line = null; }
        text = JSON.stringify(line ? { action: 'speak', text: line } : { action: 'none' });
      } else {
      if (this.deps.herDay) {
        day = await beginDay(this.deps.herDay, pending.claim.characterId); // the claim's character, not whoever is shown when the answer comes back
        if (!this.live(pending)) { cancelDay(day); if (this.pending === pending) this.finish(pending, 'cancelled'); return; }
      }
      const prompt = day ? this.deps.prompt(pending.claim, pending.allowSpeech, pending.quiet, offer, pending.play, focus, day.text)
        : offer ? this.deps.prompt(pending.claim, pending.allowSpeech, pending.quiet, offer)
        : focus ? this.deps.prompt(pending.claim, pending.allowSpeech, pending.quiet, null, pending.play, focus)
          : pending.play ? this.deps.prompt(pending.claim, pending.allowSpeech, pending.quiet, null, true)
            : this.deps.prompt(pending.claim, pending.allowSpeech, pending.quiet);
      pending.called = true;
      const result = await untilAborted(this.deps.decide(prompt, signal), signal);
      pending.usage = usage(result?.usage);
      text = typeof result?.text === 'string' ? result.text : '';
      }
    } catch {
      pending.ms = pending.called ? Math.max(0, this.now() - started) : null;
      const why = timeout.signal.aborted ? 'timeout' : pending.lease.signal.aborted ? 'cancelled' : 'error';
      if (why === 'cancelled') cancelDay(day); // I-287: the user spoke over it; a timeout or an error is an ask that did not work
      if (this.pending === pending) this.finish(pending, why);
      return;
    } finally { clearTimeout(timer); }
    pending.ms = Math.max(0, this.now() - started);
    // A late answer after a cancellation, switch or expiry is dropped.
    if (!this.live(pending)) { cancelDay(day); if (this.pending === pending) this.finish(pending, 'cancelled'); return; }
    if (day) { const split = splitDayAnswer(text); text = split.decision; dayFields = split.fields; } // I-287: the extra fields come out before the usual reading
    // #10 "邀你玩猜拳": invite or not; an ordinary line was not one of the options.
    const decision = own !== undefined ? own : parseInnerLoopDecision(text, pending.allowSpeech, offer, pending.play, !(pending.focus === 'play' && pending.play));
    // I-287: her day's fields are read and taken on their own: a void speaking decision does not take the entries down with it (an answer that was not a JSON object has none).
    if (!decision) { if (day && dayFields) settleDay(day, dayFields); return this.finish(pending, 'invalid'); }
    pending.decision = decision.action;
    if (day) settleDay(day, dayFields); // a valid decision only; the answer belongs to this call and its own character
    if (decision.action === 'none') return this.finish(pending, 'ok');
    if (decision.action === 'switch') {
      // The host re-checks its offer (the user may have come back during the call); a refusal changes nothing.
      try { this.deps.herLife?.switch(pending.claim, decision.activity!); } catch { /* Nothing is shown. */ }
      return this.finish(pending, 'ok');
    }
    if (decision.action === 'look' || decision.action === 'motion') {
      const eventId = (this.deps.createId ?? randomUUID)();
      // The realized cue is shown by the existing rules; it is never claimed again.
      remember(this.seen, eventId);
      try { this.deps.realize(pending.claim, decision.action, eventId); } catch { /* The mood host refused; nothing is shown. */ }
      return this.finish(pending, 'ok');
    }
    const at = Math.floor(this.now());
    const message: InnerLoopMessage = { id: pending.claim.id, text: decision.text!,
      origin: { kind: 'proactive', id: pending.claim.id, at, sources: ['inner'], labels: [this.deps.reminds?.(pending.claim.id) ? REMINDER_INITIATIVE_LABEL : INNER_INITIATIVE_LABEL] } };
    pending.message = message;
    pending.offeredAt = at;
    pending.timer = setTimeout(() => { if (this.pending === pending) this.finish(pending, 'undelivered'); },
      Math.max(0, Math.min(ACK_MS, pending.deadline - at)));
    pending.timer.unref?.();
    // The hour is read again here: a touch just before night, answered after it began, is said softly too.
    const soft = pending.quiet.softTouch !== undefined || (pending.focus === 'touch' && this.softTouch(pending.claim.id, this.quietNow()));
    let offered: boolean | void = false;
    try { offered = this.deps.offer(structuredClone(message), soft); } catch { offered = false; }
    if (offered === false && this.pending === pending) this.finish(pending, 'undelivered');
  }

  /** The answer to this cue is a soft one: your own touch, at night or drowsy, not asleep. */
  private softTouch(cueId: string, quiet: Readonly<InnerLoopQuiet>): boolean {
    return softTouchNow(quiet, this.safe(() => this.deps.touch?.byHand(cueId) === true));
  }

  private finish(pending: Pending, result: InnerLoopResult): void {
    if (this.pending !== pending) return;
    this.pending = null;
    if (pending.timer) clearTimeout(pending.timer);
    pending.releaseAbort();
    const delivered = result === 'delivered';
    if (delivered && pending.reminderNight) {
      try { this.deps.restReminder?.remember(pending.reminderNight); } catch { /* Not remembered: at worst one more gentle reminder. */ }
    }
    if (pending.message && !delivered) {
      try { this.deps.cancelOffer?.(pending.message.id); } catch { /* A closed window already lost the offer. */ }
    }
    const said = delivered ? pending.message?.text : undefined; // I-247: a moment hears the line that was shown (her folder ask)
    pending.message = null;
    if (!delivered) {
      if (pending.claim.kind === 'speech') this.release(pending.claim);
      pending.lease.cancel();
    }
    try { this.deps.settled?.(pending.claim); } catch { /* Lease bookkeeping never changes the result. */ }
    if (pending.focus === 'touch') { try { this.deps.touch?.done(pending.claim.id, delivered); } catch { /* bookkeeping only */ } }
    if (pending.focus === 'moment') { try { if (result === 'ok' && !delivered) this.deps.moment?.silent?.(pending.claim.id); this.deps.moment?.done(pending.claim.id, delivered, said, result === 'cancelled'); } catch { /* The moment ends on its own clock. */ } }
    this.record({ at: pending.claim.at, cue: pending.claim.kind, called: pending.called, decision: pending.decision, result,
      quiet: pending.claim.kind === 'speech' && pending.quiet.quiet, restReminder: pending.reminderNight !== null, ms: pending.ms, ...(pending.usage ?? NO_USAGE) }, pending.claim.characterId);
  }

  /** Asleep: the speech opportunity becomes silence without a model call and returns its quota. */
  private sleptThrough(claim: InnerLoopClaim): void {
    remember(this.claimed, claim.id);
    this.release(claim);
    this.record({ at: claim.at, cue: 'speech', called: false, decision: 'none', result: 'asleep', quiet: true, ms: null, ...NO_USAGE }, claim.characterId);
  }

  private release(claim: InnerLoopClaim): void {
    try { this.deps.releaseSpeech(claim); } catch { /* The quota stays charged; never retried. */ }
  }

  private live(pending: Pending): boolean {
    if (this.disposed || this.pending !== pending || pending.lease.signal.aborted || this.now() >= pending.deadline) return false;
    if (!this.safe(() => pending.offeredAt !== null && this.deps.holds ? this.deps.holds(pending.focus, pending.claim.id, pending.message ?? undefined) : this.deps.current(pending.focus, pending.claim.id))) return false;
    try { return this.deps.scope()?.characterId === pending.claim.characterId; } catch { return false; }
  }

  private record(entry: InnerLoopDiagnostic, characterId: string): void {
    const clean = sanitizeInnerLoopDiagnostic(entry);
    if (!clean) return;
    try { this.deps.record?.(clean, characterId); } catch { /* Diagnostics never change a decision. */ }
  }

  private safe(check: () => boolean): boolean {
    try { return check() === true; } catch { return false; }
  }

  private now(): number {
    const value = this.clock();
    if (!Number.isFinite(value)) return NaN;
    this.lastNow = Math.max(this.lastNow, value);
    return this.lastNow;
  }
}

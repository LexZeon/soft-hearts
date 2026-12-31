/**
 * 分级倾听（T-790 原型）的判断：线索进来，每帧交出第几级、眼睛和上身转过来多少、她手上动作的时钟倍率。Pure: its own clock is the sum
 * of the frames' dt (cues land at the last frame's time), no I/O, no randomness, no words.
 *
 * The levels (knobs.ts has the numbers):
 *  - 'glance' (1): a keystroke, possible speech, a held clip (a filler, a fragment, her echo). Only her eyes come; nothing stops. It fades
 *    `holdS` after the last cue (`fillerHoldS` after a held clip). A held clip never goes further: only an addressed cue does.
 *  - 'pending' (1): addressed (a sent message, a turn the interrupt judge passed, typing that keeps going), but she is absorbed: her eyes are
 *    here, the rest comes `absorbedDelayS × absorbed` later.
 *  - 'attend' (2): her current action's clock eases to 0 (`stop`, slower the more absorbed), her upper body turns and leans in `bodyDelayS`
 *    after her eyes arrived. Waits for her answer at most `waitReplyS` after the last cue, else it lets go.
 *  - 'answering' (2): she answers (the stage says: waiting for the first word, the words coming, her voice sounding). Held.
 *  - 'after' (3): her answer is over: `pickUp` later her hands go back to what they were doing (the clock eases to 1 over `resume` from
 *    where it stood, her upper body turns back with it), while her eyes stay with you for `after`, then follow (the T-790
 *    choice: "先瞥你一眼，再接着做"). Her voice coming back before her hands moved holds them again ('answering'); once they are back, her
 *    voice goes on over what she does (a later stretch of her answer keeps her eyes, never stops her hands again: no start-stop-start).
 *    The stage gives the held "she is speaking" (a gap under 0.4 s is one utterance, ../../../src/unbound/mouth.ts SpeechOwner).
 *  - 'resume' (0): the clock eases back to 1 (`resume`, slower the more absorbed) from where it stopped; eyes and body ease away.
 * Another owner taking her body (sense.blocked: pulled, asleep, a game) lets go in `quickReleaseS` and no cue starts anything while it
 * lasts. A cancel lets go the same way as the end; a reset (another character, model or conversation) lets go in `quickReleaseS`; `clear()` (hidden, the
 * model gone: nothing on screen) is instant. `hardCapS` bounds any listening. Every value moves on a minimum-jerk curve from where it is,
 * so the clock's speed is continuous and her action never jumps: a time warp, not a pose change.
 */
import { GRADED_LISTENING_KNOBS, type GradedListeningKnobs } from './knobs';
import { NOT_LISTENING, type ListenCue, type ListenFrame, type ListenPhase, type ListenSense } from './interface';

const smoother = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (x * 6 - 15) + 10));
const unit = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);
const lerp = (a: number, b: number, k: number) => a + (b - a) * unit(k);

/** One value eased toward a goal along a minimum-jerk curve; a new goal starts from where the value is now. */
export class Ease {
  private from: number;
  private to: number;
  private start = 0;
  private duration = 0;
  constructor(value: number) { this.from = this.to = value; }
  value(t: number): number {
    if (this.duration <= 0) return this.to;
    const p = (t - this.start) / this.duration;
    return p >= 1 - 1e-9 ? this.to : this.from + (this.to - this.from) * smoother(p);
  }
  goal(to: number, seconds: number, t: number): void {
    if (to === this.to) return;
    this.from = this.value(t); this.to = to; this.start = t; this.duration = Math.max(0, seconds);
  }
  /**
   * Home at `to` within `seconds` from now at the latest, from where the value is (a rest start, as `goal`): a new goal as `goal`; the same
   * goal that is still easing more slowly is re-aimed to the shorter time (`goal` leaves it alone, DeepSeek C-571 item 3); one already there
   * or sooner is left alone.
   */
  within(to: number, seconds: number, t: number): void {
    const left = this.start + this.duration - t;
    if (to !== this.to || (this.duration > 0 && left > Math.max(0, seconds))) { this.from = this.value(t); this.to = to; this.start = t; this.duration = Math.max(0, seconds); }
  }
  set(value: number): void { this.from = this.to = value; this.duration = 0; }
  settled(t: number): boolean { return this.duration <= 0 || t - this.start >= this.duration - 1e-9 * this.duration; }
  get target(): number { return this.to; }
}

const LEVEL: Readonly<Record<ListenPhase, 0 | 1 | 2 | 3>> = { idle: 0, glance: 1, pending: 1, attend: 2, answering: 2, after: 3, resume: 0 };

export class GradedListening {
  private t = 0;
  private state: ListenPhase = 'idle';
  private readonly eyes = new Ease(0);
  private readonly body = new Ease(0);
  private readonly rate = new Ease(1);
  private glanceUntil = -Infinity;
  private typingSince: number | null = null;
  private lastKeyAt = -Infinity;
  private eyesSince = 0;
  private attendAt = 0;
  private bodyAt = Infinity;
  private lastCueAt = 0;
  private startedAt = 0;
  private answeringSince = 0;
  private afterUntil = 0;
  /** When her hands go back to what they were doing ('after'); Infinity: not pending. */
  private handsAt = Infinity;
  /** Her hands are going back already ('after'): a later stretch of her voice does not stop them again. */
  private handsBack = false;
  /** How absorbed she was when she was addressed (latched: her own action stands still while she listens). */
  private absorbed = 0;
  /** The last frame's reading (a cue between frames is weighed by it). */
  private seenAbsorbed = 0;
  /** The reply is open (from 'reply-start' to 'reply-done', a cancel or a reset). */
  private replyOpen = false;
  /** A reply opened and closed while she waited and no frame saw her answering (empty, instant): her answer is over (C-571 item 4). */
  private replyShut = false;
  /** Reached by typing that kept going only (nothing sent yet): emptying the box lets go. */
  private viaTyping = false;
  /** Another owner has her body (the last frame's sense): cues start nothing. */
  private blocked = false;

  constructor(private readonly knobs: GradedListeningKnobs = GRADED_LISTENING_KNOBS) {}

  get phase(): ListenPhase { return this.state; }

  cue(cue: ListenCue): void {
    const k = this.knobs, t = this.t;
    if (this.blocked && cue !== 'reply-done' && cue !== 'cancel' && cue !== 'reset') { if (cue === 'reply-start') this.replyOpen = true; return; }
    switch (cue) {
      case 'typing':
        if (this.typingSince === null || t - this.lastKeyAt > k.typing.gapS) this.typingSince = t;
        this.lastKeyAt = t;
        this.glance(k.glance.holdS);
        // Typing that keeps going: a key `keepsGoingS` into a run with no gap longer than `gapS` (judged at a key, never after you stopped).
        if (t - this.typingSince >= k.typing.keepsGoingS) { this.typingSince = null; this.addressed(true); }
        return;
      case 'typing-cleared':
        this.typingSince = null;
        if (this.viaTyping && !this.replyOpen && (this.state === 'pending' || this.state === 'attend')) this.release('normal');
        else if (this.state === 'glance') this.glanceUntil = t;
        return;
      case 'voice-possible': this.glance(k.glance.holdS); return;
      case 'voice-held': this.glance(k.glance.fillerHoldS); return;
      case 'voice-turn': case 'sent': this.addressed(false); return;
      // A reply accepted while she was glancing at your typing: what you typed was sent (a send button, not only Enter).
      case 'reply-start': this.replyOpen = true; this.lastCueAt = t; if (this.state === 'glance') this.addressed(false); return;
      case 'reply-done': if (this.replyOpen && (this.state === 'pending' || this.state === 'attend')) this.replyShut = true; this.replyOpen = false; return;
      case 'cancel': this.replyOpen = false; if (this.listening()) this.release('normal'); return;
      case 'reset': this.replyOpen = false; this.typingSince = null; this.glanceUntil = -Infinity; if (this.state !== 'idle') this.release('quick'); return;
    }
  }

  /** Nothing on screen any more (hidden, the model gone): everything as if she never listened, at once. */
  clear(): void {
    this.state = 'idle'; this.eyes.set(0); this.body.set(0); this.rate.set(1);
    this.glanceUntil = -Infinity; this.typingSince = null; this.lastKeyAt = -Infinity; this.bodyAt = Infinity;
    this.replyOpen = false; this.replyShut = false; this.viaTyping = false; this.absorbed = 0; this.blocked = false; this.handsAt = Infinity; this.handsBack = false;
  }

  frame(dt: number, sense: ListenSense): ListenFrame {
    const k = this.knobs;
    this.t += Number.isFinite(dt) && dt > 0 ? Math.min(dt, 1) : 0;
    const t = this.t;
    this.seenAbsorbed = unit(sense.absorbed);
    this.blocked = sense.blocked === true;
    if (this.blocked) { this.typingSince = null; if (this.state === 'resume') this.hurry(); else if (this.state !== 'idle') this.release('quick'); }
    if (this.typingSince !== null && t - this.lastKeyAt > k.typing.gapS) this.typingSince = null;
    const answering = sense.answering === true || this.replyOpen;
    switch (this.state) {
      case 'glance':
        if (t >= this.glanceUntil) { this.eyes.goal(0, k.glance.outS, t); this.state = this.rate.settled(t) ? 'idle' : 'resume'; }
        break;
      case 'pending':
        if (t >= this.attendAt) this.attend();
        break;
      case 'attend':
        if (answering) { this.state = 'answering'; this.answeringSince = t; this.replyShut = false; }
        else if (this.replyShut) this.answerOver(); // a reply that came and went between two frames: as an answer that ended now
        else if (t - this.lastCueAt > k.limits.waitReplyS) this.release('normal');
        break;
      case 'answering':
        if (!answering) this.answerOver();
        else if (t - this.answeringSince > k.limits.answerMaxS) this.release('normal');
        break;
      case 'after':
        if (answering && !this.handsBack) { this.state = 'answering'; this.answeringSince = t; this.handsAt = Infinity; break; }
        if (answering) this.afterUntil = Math.max(this.afterUntil, t + lerp(k.after.calmS, k.after.absorbedS, this.absorbed)); // still speaking: her eyes stay
        if (t >= this.handsAt) this.pickUp();
        if (t >= this.afterUntil && !answering) this.release('normal');
        break;
      case 'resume':
        if (this.rate.settled(t) && this.eyes.settled(t) && this.body.settled(t)) this.state = 'idle';
        break;
      case 'idle':
        break;
    }
    if (this.state !== 'idle' && this.state !== 'resume' && t - this.startedAt > k.limits.hardCapS) this.release('normal');
    if ((this.state === 'attend' || this.state === 'answering' || this.state === 'after') && t >= this.bodyAt) { this.body.goal(1, k.attend.bodyInS, t); this.bodyAt = Infinity; }
    if (this.state === 'idle') { if (this.eyes.settled(t) && this.eyes.target === 0 && this.body.target === 0 && this.body.settled(t) && this.rate.target === 1 && this.rate.settled(t)) return NOT_LISTENING; }
    return { level: LEVEL[this.state], phase: this.state, eyes: this.eyes.value(t), body: this.body.value(t), rate: this.rate.value(t) };
  }

  /** Her answer is over (or never showed): her eyes stay for `after`, her hands go back `pickUp` later. */
  private answerOver(): void {
    const k = this.knobs, t = this.t;
    this.replyShut = false; this.state = 'after'; this.afterUntil = t + lerp(k.after.calmS, k.after.absorbedS, this.absorbed);
    this.handsAt = t + lerp(k.pickUp.calmS, k.pickUp.absorbedS, this.absorbed); this.handsBack = false;
  }

  private listening(): boolean { return this.state === 'pending' || this.state === 'attend' || this.state === 'answering' || this.state === 'after'; }

  private glance(holdS: number): void {
    const t = this.t;
    if (this.state === 'idle' || this.state === 'resume') {
      this.startedAt = t; // every new episode (from idle or from resume) has its own start; the hard cap counts from it
      if (this.eyes.target === 0) this.eyesSince = t;
      this.state = 'glance';
      this.eyes.goal(1, this.knobs.glance.inS, t);
    }
    if (this.state === 'glance') this.glanceUntil = Math.max(this.glanceUntil, t + holdS);
    else if (this.state === 'after') this.afterUntil = Math.max(this.afterUntil, t + holdS);
    // You are still talking or typing: keep waiting for your turn to end; a reply that came and went before it answered what came before,
    // not this (DeepSeek C-578 item 4).
    else if (this.state === 'attend') { this.lastCueAt = t; this.replyShut = false; }
  }

  private addressed(viaTyping: boolean): void {
    const k = this.knobs, t = this.t;
    this.lastCueAt = t;
    switch (this.state) {
      case 'idle': case 'glance': case 'resume':
        this.replyShut = false;
        this.startedAt = t; // every new episode (from idle or from resume) has its own start; the hard cap counts from it
        if (this.eyes.target === 0) this.eyesSince = t;
        this.eyes.goal(1, k.glance.inS, t);
        this.absorbed = this.seenAbsorbed;
        this.viaTyping = viaTyping;
        this.state = 'pending';
        this.attendAt = t + k.attend.absorbedDelayS * this.absorbed;
        if (this.attendAt <= t) this.attend();
        return;
      case 'pending': case 'attend':
        if (!viaTyping) this.viaTyping = false;
        this.replyShut = false; // a new turn after a reply that came and went: wait for its own answer (DeepSeek C-578 item 4)
        return;
      case 'after':
        // You speak again before she has gone back to it: her hands stop again from where they are (the clock eases to 0 from its speed now).
        this.viaTyping = viaTyping; this.replyShut = false;
        this.attend();
        return;
      case 'answering':
        return;
    }
  }

  private attend(): void {
    const k = this.knobs, t = this.t;
    this.state = 'attend'; this.handsAt = Infinity; this.handsBack = false;
    this.rate.goal(0, lerp(k.stop.calmS, k.stop.absorbedS, this.absorbed), t);
    this.bodyAt = Math.max(t, this.eyesSince + k.attend.bodyDelayS);
  }

  /** 'after': her hands go back to what they were doing, her upper body turns back with them; her eyes stay (`after`). */
  private pickUp(): void {
    const k = this.knobs, t = this.t, seconds = lerp(k.resume.calmS, k.resume.absorbedS, this.absorbed);
    this.handsAt = Infinity; this.handsBack = true; this.bodyAt = Infinity;
    this.rate.goal(1, seconds, t);
    this.body.goal(0, seconds, t);
  }

  /** Another owner has her body while she is already easing back ('resume'): whatever is still on its way is home within `quickReleaseS`. */
  private hurry(): void {
    const t = this.t, seconds = this.knobs.limits.quickReleaseS;
    this.rate.within(1, seconds, t); this.body.within(0, seconds, t); this.eyes.within(0, seconds, t);
  }

  private release(kind: 'normal' | 'quick'): void {
    const k = this.knobs, t = this.t;
    const seconds = kind === 'quick' ? k.limits.quickReleaseS : lerp(k.resume.calmS, k.resume.absorbedS, this.absorbed);
    this.state = 'resume';
    if (kind === 'quick') { this.rate.within(1, seconds, t); this.body.within(0, seconds, t); } else { this.rate.goal(1, seconds, t); this.body.goal(0, seconds, t); }
    this.eyes.goal(0, Math.max(k.glance.outS, kind === 'quick' ? k.limits.quickReleaseS : seconds * 0.8), t);
    if (kind === 'quick') this.eyes.within(0, k.limits.quickReleaseS, t);
    this.bodyAt = Infinity; this.typingSince = null; this.viaTyping = false; this.replyOpen = false; this.replyShut = false; this.handsAt = Infinity; this.handsBack = false;
  }
}

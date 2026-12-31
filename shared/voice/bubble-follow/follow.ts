/**
 * I-165: how much of one reply her bubble may show while her voice reads it.
 *
 * Pure and clock-free: the caller passes `now` and schedules its own timer from `nextChange(now)`. The same state machine runs in the
 * companion window (the native reply bubble, src/voice/bubble-follow-view.ts) and in the host for full-screen Unbound
 * (electron/unbound/bubble-hold.ts). Offsets are into the reply's shown text (the reading map, I-164, never changes it).
 *
 * - `begin(id)`: the reply will be read aloud; nothing of it is shown yet (the bubble shows "……").
 * - `segment(id, index, end)`: where sentence `index` of the host's reading plan ends.
 * - `heard(id, index, 'start' | 'end' | 'skip')`: that sentence became audible, finished, or has nothing to say (a stage direction):
 *   it is shown now. 'sentence' mode shows it whole; 'char' mode reveals it through the sentence's estimated audio time.
 * - `release(id, reason)`: the voice will not follow (ended, cancelled, failed, interrupted): everything shows, for good.
 * - A stall (the next sentence did not start in time) releases too. `pause`/`resume` (B06 feeding) freeze those clocks.
 * - 2026-12-01: while her FIRST sentence has not sounded, the text does not wait for the voice
 *   forever. `slow(id)` (the reading window saw the audio device not run for DEVICE_STUCK_MS) or the first sentence being overdue by
 *   firstStallMs starts a PACE: the sentences show one by one at the ordinary reading rhythm (knobs pace*), the same formula the bubble uses
 *   when nothing is read aloud. Her voice still reads on when the device is ready; its first sentence ends the pace (`heard(..., 'start')`)
 *   and `shown` never goes back, so the bubble neither retreats nor repeats. Later stalls (the next sentence, a sentence that never ends) still
 *   release. A hot device never paces: the first sentence starts within the limit and everything above is as before.
 *   "First" means the first one with something to say: a reply that opens with a stage direction (heard as 'skip' at once) waits for the
 *   sentence after it the same way, it does not count as a voice that stopped coming.
 * A cancelled, late or superseded reading never touches a newer reply: every call names its reply and only the current one counts.
 */
import { BUBBLE_FOLLOW_KNOBS, type BubbleFollowKnobs, type BubbleFollowMode } from './knobs';

export type BubbleFollowRelease = 'over' | 'cancelled' | 'error' | 'interrupted' | 'stall' | 'off' | 'superseded' | 'click';
export type BubbleHeardPhase = 'start' | 'end' | 'skip';

interface Segment { end: number; knownAt: number; startAt: number | null; endAt: number | null; skipped: boolean }
interface Reply {
  id: string; mode: Exclude<BubbleFollowMode, 'off'>; begunAt: number; released: BubbleFollowRelease | null;
  segments: Map<number, Segment>;
  /** The highest offset shown whole (cumulative; never goes back). */
  shown: number;
  /** 'char' mode: the sentence being revealed now. */
  speaking: { index: number; from: number; to: number; at: number; ms: number } | null;
  /** Learned from sentences already heard: real audio milliseconds per code unit. */
  msPerChar: number | null;
  pausedAt: number | null;
  /** Never smaller than any cap returned before. */
  lastCap: number;
  /** Some sentence of this reply became audible (its audio started). */
  voiced: boolean;
  /** The pace of a first sentence that did not sound in time (null: not pacing, or her voice took over). */
  pace: { next: number; due: number; lastAt: number } | null;
  /** Why this reply ever paced ('device': the audio device did not run; 'synth': the first sentence was overdue); sticky, for the record. */
  pacedBy: 'device' | 'synth' | null;
}

const MAX_INDEX = 127;
const okIndex = (index: unknown): index is number => Number.isInteger(index) && (index as number) >= 0 && (index as number) <= MAX_INDEX;
const okId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);

export class BubbleFollow {
  private reply: Reply | null = null;
  constructor(private readonly knobs: BubbleFollowKnobs = BUBBLE_FOLLOW_KNOBS) {}

  /** The reply being followed (released or not), or null. */
  get replyId(): string | null { return this.reply?.id ?? null; }
  /** Why the current reply stopped following (null while it still follows, or with none). */
  get released(): BubbleFollowRelease | null { return this.reply?.released ?? null; }

  /** Reply `id` will be read aloud: hold its text back. A newer reply replaces an older one (which then no longer matters). */
  begin(id: string, now: number, mode: BubbleFollowMode = this.knobs.mode): boolean {
    if (!okId(id) || mode === 'off' || !Number.isFinite(now)) return false;
    if (this.reply?.id === id) return true;
    this.reply = { id, mode: mode === 'char' ? 'char' : 'sentence', begunAt: now, released: null, segments: new Map(), shown: 0, speaking: null,
      msPerChar: null, pausedAt: null, lastCap: 0, voiced: false, pace: null, pacedBy: null };
    return true;
  }

  /** Its bubble went away and another is coming for the same reply: what that one let go does not stay let go. */
  forget(): void { this.reply = null; }

  /** Why reply `id` ever paced instead of waiting for her voice (null: never). */
  pacedBy(id: string): 'device' | 'synth' | null { return this.current(id)?.pacedBy ?? null; }

  /**
   * The audio device did not run when her voice should have sounded (the reading window's fact): her words stop waiting for it and show
   * at the reading rhythm. Only before any of her sentences sounded; a later fact, or one for another reply, changes nothing.
   */
  slow(id: string, now: number): boolean {
    const reply = this.current(id);
    if (!reply || reply.released !== null || reply.voiced || reply.pace || !Number.isFinite(now)) return false;
    this.startPace(reply, now, 'device');
    return true;
  }

  /** True while reply `id` holds text back. */
  holding(id: string | null | undefined): boolean { return !!id && this.reply?.id === id && this.reply.released === null; }

  segment(id: string, index: number, end: number, now: number): void {
    const reply = this.current(id);
    if (!reply || !okIndex(index) || !Number.isSafeInteger(end) || end < 0 || end > 100_000) return;
    const known = reply.segments.get(index);
    if (known) {
      // Heard before its end was known (a placeholder), or corrected before it was heard.
      if (known.end < 0 || (known.end !== end && known.startAt === null && !known.skipped)) known.end = end;
    } else reply.segments.set(index, { end, knownAt: now, startAt: null, endAt: null, skipped: false });
    // A sentence heard before its end was known (the plan's broadcast came late): show it now.
    this.advanceShown(reply, now);
  }

  heard(id: string, index: number, phase: BubbleHeardPhase, now: number): void {
    const reply = this.current(id);
    if (!reply || !okIndex(index) || !Number.isFinite(now) || (phase !== 'start' && phase !== 'end' && phase !== 'skip')) return;
    let segment = reply.segments.get(index);
    if (!segment) { segment = { end: -1, knownAt: now, startAt: null, endAt: null, skipped: false }; reply.segments.set(index, segment); }
    if (phase === 'skip') { segment.skipped = true; segment.startAt ??= now; segment.endAt ??= now; }
    else if (phase === 'start') {
      segment.startAt ??= now;
      reply.voiced = true; reply.pace = null; // her voice is running: the bubble follows it again (what was paced stays shown)
      // Playback is sequential: an earlier sentence that never said 'end' ended now.
      for (const [other, earlier] of reply.segments) if (other < index && earlier.startAt !== null && earlier.endAt === null) this.ended(reply, other, now);
    } else {
      segment.startAt ??= now;
      if (segment.endAt === null) this.ended(reply, index, now);
    }
    this.advanceShown(reply, now);
  }

  /** Reply `id` stops following: everything shows from now on. Sticky (a late fact never holds it again). */
  release(id: string, reason: BubbleFollowRelease): boolean {
    const reply = this.current(id);
    if (!reply) return false;
    reply.released = reason;
    reply.speaking = null;
    return true;
  }

  pause(now: number): void { const reply = this.live(); if (reply && reply.pausedAt === null) reply.pausedAt = now; }
  resume(now: number): void {
    const reply = this.live();
    if (!reply || reply.pausedAt === null) return;
    const shift = Math.max(0, now - reply.pausedAt);
    reply.pausedAt = null;
    reply.begunAt += shift;
    for (const segment of reply.segments.values()) {
      segment.knownAt += shift;
      if (segment.startAt !== null) segment.startAt += shift;
      if (segment.endAt !== null) segment.endAt += shift;
    }
    if (reply.speaking) reply.speaking.at += shift;
    if (reply.pace) { reply.pace.due += shift; reply.pace.lastAt += shift; }
  }

  /**
   * How much of reply `id` the bubble may show now: null = everything (not followed, released, or another reply). Checks the
   * stall clocks first, so a reply whose voice stopped coming releases here.
   */
  cap(id: string | null | undefined, now: number): number | null {
    const reply = id ? this.current(id) : null;
    if (!reply || reply.released !== null) return null;
    this.settle(reply, now);
    if (this.stalled(reply, now)) { this.release(reply.id, 'stall'); return null; }
    let cap = reply.shown;
    const speaking = reply.speaking;
    if (speaking && reply.pausedAt === null) {
      const progress = speaking.ms <= 0 ? 1 : Math.min(1, Math.max(0, (now - speaking.at) / speaking.ms));
      cap = Math.max(cap, speaking.from + Math.floor((speaking.to - speaking.from) * progress));
    } else if (speaking) cap = Math.max(cap, reply.lastCap);
    reply.lastCap = Math.max(reply.lastCap, cap);
    return reply.lastCap;
  }

  /** When `cap` next changes by itself (a 'char' step or a stall), or null. */
  nextChange(now: number): number | null {
    const reply = this.live();
    if (!reply || reply.pausedAt !== null) return null;
    let next = this.stallAt(reply);
    const sooner = (at: number | null) => { if (at !== null) next = next === null ? at : Math.min(next, at); };
    sooner(this.paceAt(reply));
    const speaking = reply.speaking;
    if (speaking && speaking.to > speaking.from && now < speaking.at + speaking.ms) {
      const step = speaking.ms / (speaking.to - speaking.from);
      const done = Math.floor((now - speaking.at) / step) + 1;
      const at = speaking.at + done * step;
      next = next === null ? at : Math.min(next, at);
    }
    return next === null ? null : Math.max(now, next);
  }

  private current(id: string): Reply | null { return okId(id) && this.reply?.id === id ? this.reply : null; }
  private live(): Reply | null { return this.reply && this.reply.released === null ? this.reply : null; }

  /** Sentence `index` played out at `now`: learn her real pace from it ('char' mode estimates the next sentences with it). */
  private ended(reply: Reply, index: number, now: number): void {
    const segment = reply.segments.get(index);
    if (!segment || segment.endAt !== null) return;
    segment.endAt = now;
    const chars = this.charsOf(reply, index);
    if (chars > 0 && segment.startAt !== null && now > segment.startAt) {
      const [low, high] = this.knobs.charMsRange;
      reply.msPerChar = Math.min(high, Math.max(low, (now - segment.startAt) / chars));
    }
  }

  private charsOf(reply: Reply, index: number): number {
    const segment = reply.segments.get(index);
    if (!segment || segment.end < 0) return 0;
    let from = 0;
    for (const [other, earlier] of reply.segments) if (other < index && earlier.end >= 0) from = Math.max(from, earlier.end);
    return Math.max(0, segment.end - from);
  }

  /** Sentence-level progress: the end of the latest sentence heard (or skipped) whose end is known; 'char' mode paces the newest. */
  private advanceShown(reply: Reply, now: number): void {
    let latest = -1;
    for (const [index, segment] of reply.segments) if (segment.startAt !== null && segment.end >= 0 && index > latest) latest = index;
    if (latest < 0) return;
    const target = reply.segments.get(latest)!;
    let before = 0;
    for (const [index, segment] of reply.segments) if (index < latest && segment.end >= 0) before = Math.max(before, segment.end);
    const ended = target.endAt !== null || target.skipped;
    if (reply.mode === 'sentence' || ended) {
      reply.shown = Math.max(reply.shown, target.end);
      if (reply.speaking && reply.speaking.index <= latest) reply.speaking = null;
      return;
    }
    // 'char': everything before this sentence is shown whole; this one is revealed through its estimated audio time.
    reply.shown = Math.max(reply.shown, before);
    if (reply.speaking?.index === latest) return;
    const from = Math.max(before, reply.shown), chars = Math.max(0, target.end - from);
    const [low, high] = this.knobs.charMsRange;
    const per = Math.min(high, Math.max(low, reply.msPerChar ?? this.knobs.charMs));
    reply.speaking = { index: latest, from, to: target.end, at: target.startAt ?? now, ms: chars * per };
  }

  /** A first sentence overdue by firstStallMs starts the pace (at the moment it was due, so a late timer catches up the same way); a pace steps. */
  private settle(reply: Reply, now: number): void {
    if (reply.pausedAt !== null) return;
    if (!reply.pace) {
      const first = this.awaitedFirst(reply);
      if (first && now >= first.knownAt + this.knobs.firstStallMs) this.startPace(reply, first.knownAt + this.knobs.firstStallMs, 'synth');
    }
    this.stepPace(reply, now);
  }

  /** Her first sentence with something to say, while none has sounded (null: one did, or it is not written yet). */
  private awaitedFirst(reply: Reply): Segment | null {
    if (reply.voiced) return null;
    let index = 0;
    while (reply.segments.get(index)?.skipped) index++;
    const first = reply.segments.get(index);
    return first && first.end >= 0 && first.startAt === null ? first : null;
  }

  private startPace(reply: Reply, at: number, by: 'device' | 'synth'): void {
    if (reply.pace) return;
    reply.pace = { next: this.paceStart(reply), due: at, lastAt: at };
    reply.pacedBy ??= by;
    this.stepPace(reply, at);
  }

  /** The first sentence the pace has not shown yet: after those the voice already got to. */
  private paceStart(reply: Reply): number {
    let next = 0;
    while (true) { const segment = reply.segments.get(next); if (!segment || segment.end < 0 || segment.end > reply.shown) return next; next++; }
  }

  /** Show every sentence whose time has come at the reading rhythm (a sentence not written yet waits; it shows when it arrives). */
  private stepPace(reply: Reply, now: number): void {
    const pace = reply.pace;
    if (!pace || reply.pausedAt !== null) return;
    for (;;) {
      const segment = reply.segments.get(pace.next);
      if (!segment || segment.end < 0) return;
      const at = Math.max(pace.due, segment.knownAt);
      if (at > now) return;
      let before = 0;
      for (const [index, earlier] of reply.segments) if (index < pace.next && earlier.end >= 0) before = Math.max(before, earlier.end);
      reply.shown = Math.max(reply.shown, segment.end);
      const k = this.knobs, hold = Math.min(k.paceMaxMs, Math.max(k.paceMinMs, k.paceBaseMs + Math.max(0, segment.end - before) * k.pacePerCharMs));
      pace.due = at + hold; pace.lastAt = at; pace.next++;
    }
  }

  /** When the pace shows its next sentence (null: not pacing, or that sentence is not written yet, or a first sentence is not due to pace yet). */
  private paceAt(reply: Reply): number | null {
    const pace = reply.pace;
    if (!pace) {
      const first = this.awaitedFirst(reply);
      return first ? first.knownAt + this.knobs.firstStallMs : null;
    }
    const segment = reply.segments.get(pace.next);
    return segment && segment.end >= 0 ? Math.max(pace.due, segment.knownAt) : null;
  }

  private stalled(reply: Reply, now: number): boolean {
    if (reply.pausedAt !== null) return false;
    const at = this.stallAt(reply);
    return at !== null && now >= at;
  }

  /** When this reply counts as stalled (its voice stopped coming), or null while nothing is overdue yet. */
  private stallAt(reply: Reply): number | null {
    // Pacing (her first sentence did not sound in time): nothing is overdue while the pace goes on; only a pace stuck with nothing to show.
    if (reply.pace) return reply.pace.lastAt + this.knobs.sentenceMaxMs;
    // Her first sentence is known (the reading asked for it): it should sound soon, and when it does not the pace starts (`settle`), nothing
    // is released here.
    if (this.awaitedFirst(reply)) return null;
    let latest = -1;
    for (const [index, segment] of reply.segments) if (segment.startAt !== null && index > latest) latest = index;
    // Not even that: a backstop.
    if (latest < 0) return reply.begunAt + this.knobs.sentenceMaxMs;
    // A sentence that is only a stage direction is marked heard the moment it is planned, often while the one before it still sounds: what is
    // still sounding decides, and the wait for the next one starts when the last sound ended, not at that mark.
    let ended = 0;
    for (const segment of reply.segments.values()) {
      if (segment.startAt !== null && segment.endAt === null) return segment.startAt + this.knobs.sentenceMaxMs;
      ended = Math.max(ended, segment.endAt ?? 0);
    }
    const next = reply.segments.get(latest + 1);
    return next && next.end >= 0 ? Math.max(ended, next.knownAt) + this.knobs.nextStallMs : null;
  }
}

// I-048 step 2: 「和她一起看」 as one running thing. While the user watches together (一起听 and screen sharing both on) it takes a small
// picture from the existing screen sampler every few seconds, compares it with the last one described (shared/behaviors/watch-timeline/
// frame-change.ts) and, when the picture changed enough, reserves its place on the timeline at capture time, keeps the screenshot for
// 30 minutes, and asks the small model for a one or two sentence description and keywords. It also feeds the heard words into the
// timeline and, now and then, asks for a summary of the older part. Descriptions, summaries and keywords go to disk per character
// (WatchNotesStore); the heard words and the timeline itself stay in memory.
//
// Nothing here waits for a model on her reply path: `render` is a local read. Everything stops and every pending job is cancelled
// when watching together, the screen or 一起听 turns off, the character changes, or the user refuses ("别看", `refuse`). Late or stale
// results are dropped (the ticket generation and the planner's epoch). No timers here: the host calls `tick` every second (tests
// call it with a fake clock). Counts and timings only go to the developer panel and the experience journal, never text or pictures.

import { earlyOn } from '../../../shared/foundation/early-features';
import type { ForgetAround } from '../../foundation/keyed-part';
import { HaikuPlanner } from '../../../shared/behaviors/watch-timeline/scheduler';
import { changedShare, FrameGate } from '../../../shared/behaviors/watch-timeline/frame-change';
import { WatchTimeline, type CompactPlan, type HeardPiece, type RenderedTimeline } from '../../../shared/behaviors/watch-timeline/timeline';
import type { HaikuJob, SeenTicket } from '../../../shared/behaviors/watch-timeline/interface';
import { WATCH_TIMELINE_KNOBS, type WatchTimelineKnobs } from '../../../shared/behaviors/watch-timeline/knobs';
import { WATCH_FRAME_SYSTEM_PROMPT, WATCH_SUMMARY_SYSTEM_PROMPT, parseFrameReply, parseSummaryReply, watchFramePrompt, watchSummaryLines, watchSummaryPrompt, type WatchFrameEvent, type WatchReply }
  from '../../../shared/behaviors/watch-timeline/prompts';
import type { WatchNote, WatchNotesStore } from './store';
import { FramePace } from '../../../shared/behaviors/watch-together/frame-pace';
import { WATCH_TOGETHER_KNOBS, watchTogetherOn } from '../../../shared/behaviors/watch-together/knobs';
import type { SceneEntry } from '../../../shared/behaviors/watch-together/interface';
import type { ScreenInterest } from '../../../shared/behaviors/gaze-attention/interface';
import type { ScreenshotCache } from './screenshots';
import type { WatchSight } from '../../../shared/brain';

export interface WatchConditions {
  /** 和她一起看: 一起听 (the words) and screen sharing both on, and no refusal in force. */
  watch: boolean;
  /** Screen sharing on and not refused. */
  screen: boolean;
}

export interface WatchSessionPorts {
  now(): number;
  /** The active character; null while none. */
  characterId(): string | null;
  conditions(): WatchConditions;
  /** One frame from the existing screen sampler (a data URL), or null. Only called while watching together. */
  capture(signal: AbortSignal): Promise<string | null>;
  /** Makes the small grayscale thumbnail for the change gate and the small picture the model looks at (and the cache keeps). */
  prepare(dataUrl: string): { thumb: Uint8Array; picture: string } | null;
  /** The brain: one tool-less small-model call with the picture inline (electron/initiative/inner-loop/model.ts quickLineWithClaude). */
  describe(picture: string, prompt: string, system: string, signal: AbortSignal): Promise<string>;
  /** The brain: one tool-less small-model call, text only. */
  summarize(prompt: string, system: string, signal: AbortSignal): Promise<string>;
  notes: Pick<WatchNotesStore, 'add' | 'forget'> & Partial<Pick<WatchNotesStore, 'remove'>>;
  screenshots: Pick<ScreenshotCache, 'put' | 'remove' | 'sweep' | 'stats' | 'betweenSweeps'>;
  /** A note reached the disk (the keyword recall's text lookup learns it). */
  kept?(characterId: string, note: WatchNote): void;
  /** I-081: how worth watching the screen is, as the frame call said it (null: not said); memory only, for her gaze. */
  interest?(kind: ScreenInterest | null): void;
  /**
   * The heard pieces that are kept (a show's or an ended song's words: ListenTogetherCore.keptWords). Only these may be written up in a
   * summary: "just talk", a call or a meeting never is, nor what the user cleared. Absent: no heard word is.
   */
  keptWords?(): readonly HeardPiece[];
  /** I-187: whether the dialogue can reach her right now while watching (the capture of the computer's sound), for the minute tally. */
  hearing?(): WatchHearing;
  createId?(): string;
  knobs?: WatchTimelineKnobs;
}

/** I-187: the capture of the computer's sound while watching: running, paused (she reads aloud, you speak), or not running. */
export type WatchHearing = 'hearing' | 'paused' | 'no-capture';

export interface WatchSessionStats {
  /** Pictures taken from the sampler / dropped because watching had ended meanwhile. */
  sampled: number; droppedCapture: number;
  /** Frames the gate let through / turned away (not changed enough, too soon, same as before). */
  gatePassed: number; gateRefused: number;
  /** Turned away by the hourly budget or the queue. */
  budgetRefused: number;
  framesDescribed: number; framesEmpty: number; framesInvalid: number; framesFailed: number;
  summaries: number; summariesFailed: number;
  /** Results that arrived after the slot, the watch or the character was gone. */
  droppedLate: number;
  haikuCalls: number; haikuMs: number;
  heard: number;
  /** I-187: milliseconds watched while the dialogue could reach her / was paused / had no capture (why a minute heard nothing). */
  hearMs: number; pausedMs: number; noCaptureMs: number;
  cancelled: number;
  swept: number;
}
export const emptyWatchStats = (): WatchSessionStats => ({ sampled: 0, droppedCapture: 0, gatePassed: 0, gateRefused: 0, budgetRefused: 0, framesDescribed: 0, framesEmpty: 0,
  framesInvalid: 0, framesFailed: 0, summaries: 0, summariesFailed: 0, droppedLate: 0, haikuCalls: 0, haikuMs: 0, heard: 0, hearMs: 0, pausedMs: 0, noCaptureMs: 0, cancelled: 0, swept: 0 });

/** This many pictures in a row that could not be read: nobody knows what the screen shows now. */
const UNSEEN_SAMPLES = 3;
/** A film shows another picture at least this often (cuts, movement); longer without one is taken as paused. */
const PLAYING_MS = 60_000;

interface FrameWork { ticket: SeenTicket; id: string; picture: string; at: number; character: string; previous: string | null }

export class WatchSession {
  readonly stats: WatchSessionStats = emptyWatchStats();
  private readonly knobs: WatchTimelineKnobs;
  private readonly timeline: WatchTimeline;
  private readonly planner: HaikuPlanner;
  private readonly gate: FrameGate;
  private readonly frames = new Map<number, FrameWork>();
  private readonly controllers = new Map<number, AbortController>();
  private readonly flying = new Set<Promise<unknown>>();
  private readonly puts = new Map<string, Promise<unknown>>();
  private character: string | null = null;
  private watching = false;
  private sampling: AbortController | null = null;
  /** The summary being written now: whether any heard line itself is in its request, and when every heard line in it was spoken (those in the earlier summaries it takes in too). */
  private summing: { controller: AbortController; character: string; heard: boolean; ats: readonly number[] } | null = null;
  /** The summaries of this run and when the heard lines in them were spoken (those of the earlier summaries they took in too). */
  private written: { character: string; id: string; at: number; ats: number[] }[] = [];
  private lastSampleAt = Number.NEGATIVE_INFINITY;
  private lastCompactCheckAt = Number.NEGATIVE_INFINITY;
  private lastSweepAt = Number.NEGATIVE_INFINITY;
  private lastHearingAt: number | null = null;
  private lastDescription: string | null = null;
  /** The frame described last and when the picture was last seen to be still that one (a long quiet shot stays "now"). Memory only. */
  private held: { entry: number; at: number; moved: boolean; left?: boolean; text?: string } | null = null;
  /** The picture before this one, and when two in a row last differed (a film goes on). Compared here, no model. Memory only. */
  private lastThumb: Uint8Array | null = null;
  private playingAt = -Infinity;
  /** The same for the shot before it: when it ended, not when it was described. */
  private heldBefore: { entry: number; at: number } | null = null;
  /** The last frames that showed the user's own work or an idle page (the frame call's closed word). Memory only. */
  private works: number[] = [];
  private pace: FramePace | null = null;
  /** I-188 #9: the last frame event word (closed) and when it was described, and when any frame was last described; memory only. */
  private lastEvent: { event: WatchFrameEvent; at: number; character: string; entry: number } | null = null;
  private describedAt = -Infinity;
  /** I-085 第 3 步: the newest frame whose description came back (or failed), and whether it said anything. Memory only. */
  private lastSight: WatchSight | null = null;
  private disposed = false;

  constructor(private readonly ports: WatchSessionPorts) {
    this.knobs = ports.knobs ?? WATCH_TIMELINE_KNOBS;
    this.timeline = new WatchTimeline(this.knobs.timeline);
    this.planner = new HaikuPlanner(() => ports.now(), this.knobs.haiku);
    this.gate = new FrameGate(this.knobs.frame);
    if (WATCH_TOGETHER_KNOBS.pace.enabled || earlyOn('watch-pace')) this.pace = new FramePace(this.knobs.haiku.framesPerHour, WATCH_TOGETHER_KNOBS.pace.burst);
  }

  /** The whole thing runs (the master knob and the watch-together conditions held at the last look). */
  get active(): boolean { return this.watching; }
  get timelineSize(): number { return this.timeline.size; }
  get planning() { return this.planner.stats; }

  // ---- what the host and the listen core call ----

  /**
   * Every second. Looks at the conditions first (any that ended cancels everything), then, at most every `sampleSeconds`, takes a
   * picture while watching together. Resolves when this tick's own work (the picture and the gate) is done; the model calls it
   * starts run on and are awaited by `settled`.
   */
  async tick(): Promise<void> {
    if (this.disposed) return;
    const now = this.ports.now();
    const on = this.look();
    this.sweepIfDue(now);
    this.countHearing(now, on);
    if (!on) return;
    this.compactIfDue(now);
    if ((now >= this.lastSampleAt && now - this.lastSampleAt < this.knobs.session.sampleSeconds * 1000) || this.sampling) return; // not >=: the clock was set back
    this.lastSampleAt = now;
    await this.sample();
  }

  /** I-187: adds the time since the last tick to how the dialogue stood (at most 2 s a tick, so a stalled timer is not counted as minutes). */
  private countHearing(now: number, on: boolean): void {
    const last = this.lastHearingAt;
    this.lastHearingAt = on ? now : null;
    const read = this.ports.hearing;
    if (!on || last === null || !read) return;
    const ms = Math.max(0, Math.min(2000, now - last));
    const state = this.safe<WatchHearing>(() => read(), 'no-capture');
    if (state === 'hearing') this.stats.hearMs += ms; else if (state === 'paused') this.stats.pausedMs += ms; else this.stats.noCaptureMs += ms;
  }

  /** A piece of the heard transcript (memory only). Ignored unless watching together. */
  heard(text: string, at: number): void {
    if (this.disposed || !this.look()) return;
    if (this.timeline.addHeard(text, at)) this.stats.heard++;
  }

  /** The user cleared the raw text: the heard lines go, and a summary being written from them is not kept. What was seen stays (a summary of pictures alone too). */
  clearHeard(): void { this.timeline.dropHeard(); if (this.summing?.heard) this.summing.controller.abort(); }

  /** A heard line is still on the timeline (whether she may read it right now or not). */
  hasHeard(): boolean { this.timeline.prune(this.ports.now()); return this.timeline.snapshot().some(entry => entry.kind === 'heard'); }

  /** Those lines were somebody just talking, known only now: a summary already written from them goes, from her notes and from the timeline. */
  takeHeard(character: string, ats: readonly number[]): string[] {
    const gone = new Set(ats), now = this.summing;
    if (now?.character === character && now.ats.some(at => gone.has(at))) { this.summing = null; now.controller.abort(); } // being written from them, or from a summary that was
    const taken = this.written.filter(w => w.character === character && w.ats.some(at => gone.has(at)));
    for (const one of taken) {
      this.written = this.written.filter(w => w !== one);
      this.timeline.dropSummary(one.at);
      this.track(Promise.resolve(this.ports.notes.remove?.(character, one.id)).catch(() => undefined));
    }
    return taken.map(one => one.id);
  }

  /** The user refused looking ("别看"): the pending descriptions are forgotten, and nothing new starts until the refusal ends. */
  refuse(): void {
    this.cancelEverything('refused');
  }

  /** The shared screen is read from another window or screen now (I-221): what the old one showed goes, as when the share goes off; the next tick goes on with the new one. */
  sourceMoved(): void { if (!this.disposed) this.cancelEverything('screen-off', true); }

  /** The timeline as the block for her turn, or null when she should not carry one. A local read; never waits for the model. */
  render(characterId: string | null, options: { heard?: boolean } = {}): RenderedTimeline | null {
    if (this.disposed || !characterId || !this.knobs.session.enabled || !this.look() || characterId !== this.character) return null;
    const rendered = this.timeline.render(this.ports.now(), options);
    return rendered.text ? rendered : null;
  }

  /** The timeline's entries for 「一起看，像坐在旁边」 (the same conditions as `render`); null while not watching together or for another character. */
  scene(characterId: string | null): readonly SceneEntry[] | null {
    if (this.disposed || !characterId || !this.knobs.session.enabled || !this.look() || characterId !== this.character) return null;
    this.timeline.prune(this.ports.now());
    const held = this.held, before = this.heldBefore;
    const entries = this.timeline.snapshot();
    // A picture that has stood for long (a paused film, one long shot with talk over it) leaves the timeline, written up or too old; it is still what the screen shows.
    const standing: SceneEntry[] = held?.text && !held.moved && !entries.some(entry => entry.id === held.entry) ? [{ id: held.entry, kind: 'seen', at: held.at, text: held.text, pending: false }] : [];
    return [...entries, ...standing].map(entry => this.works.includes(entry.id) ? { ...entry, work: true } : entry).map(entry => held?.entry === entry.id ? { ...entry, heldAt: held.at, moved: held.moved } : before?.entry === entry.id ? { ...entry, heldAt: before.at } : entry);
  }

  /**
   * I-085 第 3 步: the newest screen description's time (its frame's capture time) and whether it said anything (an empty, failed or
   * unusable description is unclear), for her turn's line and her closer look. Null while not watching together, for another
   * character, or before the first description. A local read.
   */
  sight(characterId: string | null): WatchSight | null {
    if (this.disposed || !characterId || !this.knobs.session.enabled || !this.look() || characterId !== this.character) return null;
    return this.lastSight ? { ...this.lastSight } : null;
  }

  /**
   * I-188 #9: the last closed event word the frame call gave for this character, and when any frame was last described. Only while watching
   * together (一起看 on, screen shared, no 别看) and for the character being watched; null otherwise. A local read, no model.
   * 'loading' only while the screen still shows that very picture and never left it: the next picture may never be described (the hour's looks used
   * up, a failed call, too small a change), and she would be told of a screen that stands still while the game goes on.
   */
  screenEvent(characterId: string | null): { event: WatchFrameEvent; at: number; describedAt: number } | null {
    if (this.disposed || !characterId || !this.knobs.session.enabled || !this.look() || characterId !== this.character) return null;
    const last = this.lastEvent, held = this.held;
    if (last?.event === 'loading' && !(held?.entry === last.entry && !held.left && this.ports.now() - held.at <= UNSEEN_SAMPLES * this.knobs.session.sampleSeconds * 1000)) return null;
    return last && last.character === characterId ? { event: last.event, at: last.at, describedAt: this.describedAt } : null;
  }

  /** The shared picture moved within the last minute while watching together with her: a film goes on. A local read, no model. */
  playing(characterId: string | null): boolean {
    if (this.disposed || !characterId || !this.knobs.session.enabled || !this.look() || characterId !== this.character) return false;
    const since = this.ports.now() - this.playingAt;
    return since >= 0 && since <= PLAYING_MS;
  }

  /** I-188 #9: watching together right now (the same reading the session itself acts on). */
  watchingNow(): boolean { return !this.disposed && this.knobs.session.enabled === true && this.look(); }

  private saw(at: number, clear: boolean): void {
    if (!this.lastSight || at >= this.lastSight.at) this.lastSight = { at, clear };
  }

  /** The character's watch notes, keywords and screenshots go (forget). Also drops what is running for her. */
  async forget(characterId: string, around?: ForgetAround): Promise<void> {
    if (this.character === characterId) this.cancelEverything('refused', true);
    await this.ports.notes.forget(characterId, around).catch(error => { if (around) throw error; }); // the bin is told: what could not go is still there
  }

  /** Quit: everything stops. */
  dispose(): void {
    if (this.disposed) return;
    this.cancelEverything('watch-off', true);
    this.disposed = true;
  }

  /** Waits for the model calls started so far (tests and quit). */
  async settled(): Promise<void> {
    while (this.flying.size) await Promise.allSettled([...this.flying]);
  }

  // ---- conditions ----

  /** Reads the conditions; any that ended cancels what was running. True while watching together. */
  private look(): boolean {
    if (this.disposed) return false;
    const character = this.safe(() => this.ports.characterId(), null);
    const read = this.safe(() => this.ports.conditions(), { watch: false, screen: false });
    const on = this.knobs.session.enabled === true && !!character && read.watch === true && read.screen === true;
    if (this.character !== null && character !== this.character) this.cancelEverything('character', true);
    if (this.watching && !on) this.cancelEverything(!read.watch ? 'watch-off' : 'screen-off', !read.watch || read.screen !== true);
    this.character = character;
    this.watching = on;
    if (on) this.planner.setConditions({ watch: true, screen: true });
    return on;
  }

  private cancelEverything(reason: 'watch-off' | 'screen-off' | 'refused' | 'character', wipe = false): void {
    const cancelled = this.planner.cancelAll();
    if (reason !== 'refused') this.planner.setConditions({ watch: false, screen: false });
    for (const job of cancelled) {
      this.controllers.get(job.id)?.abort();
      this.dropFrame(job.id);
    }
    this.sampling?.abort();
    this.sampling = null;
    this.stats.cancelled += cancelled.length;
    if (wipe) this.timeline.reset(); else this.timeline.cancelPending();
    if (wipe || reason === 'refused') { this.gate.reset(); this.lastDescription = null; this.lastSight = null; this.held = this.heldBefore = null; this.works = []; }
    this.lastThumb = null; this.playingAt = -Infinity;
    this.lastEvent = null; // I-188: a watch that ended (or a refusal, another character) leaves no screen event behind
    this.watching = false;
  }

  /** A cancelled frame's cached screenshot goes too (a refusal or a watch that ended must not leave it behind). */
  private dropFrame(jobId: number): void {
    const work = this.frames.get(jobId);
    this.frames.delete(jobId);
    // After the put finished (the removal is queued behind the pending writes), so a frame cancelled right away does not outlive its refusal.
    if (work) this.track((this.puts.get(work.id) ?? Promise.resolve()).then(() => this.ports.screenshots.remove(work.character, work.id)).catch(() => undefined));
  }

  // ---- frames ----

  private async sample(): Promise<void> {
    const controller = new AbortController();
    this.sampling = controller;
    let dataUrl: string | null = null;
    try { dataUrl = await this.ports.capture(controller.signal); } catch { dataUrl = null; }
    finally { if (this.sampling === controller) this.sampling = null; }
    const at = this.ports.now();
    // The picture is used only if watching together still holds now (it may have ended while the capture ran).
    if (!dataUrl || controller.signal.aborted || !this.look()) { if (dataUrl) this.stats.droppedCapture++; return; }
    this.stats.sampled++;
    const prepared = this.safe(() => this.ports.prepare(dataUrl!), null);
    const character = this.character;
    if (!prepared || !character) return;
    const verdict = this.gate.check(prepared.thumb, at);
    const before = this.lastThumb;
    this.lastThumb = prepared.thumb;
    if (before && changedShare(before, prepared.thumb, this.knobs.frame.pixelDelta) >= WATCH_TOGETHER_KNOBS.scene.stillShare) this.playingAt = at;
    if (this.held) { this.held.moved = !this.gate.holds(prepared.thumb, WATCH_TOGETHER_KNOBS.scene.stillShare); if (this.held.moved) this.held.left = true; else this.held.at = at; }
    if (!verdict.describe) { this.stats.gateRefused++; return; }
    this.stats.gatePassed++;
    if (this.pace && watchTogetherOn() && !this.pace.take(at)) { this.stats.budgetRefused++; return; }
    const queued = this.planner.enqueue('frame');
    if (!queued.accepted) { this.stats.budgetRefused++; return; }
    this.gate.commit(prepared.thumb, at);
    const id = (this.ports.createId ?? (() => `f${at.toString(36)}${Math.random().toString(36).slice(2, 8)}`))();
    // The slot is taken at capture time; the screenshot is kept for its short life at the same moment.
    const ticket = this.timeline.reserveSeen(at);
    this.heldBefore = this.held; this.held = { entry: ticket.id, at, moved: false };
    this.frames.set(queued.job.id, { ticket, id, picture: prepared.picture, at, character, previous: this.lastDescription });
    const put = this.ports.screenshots.put(character, id, prepared.picture, at).catch(() => undefined);
    this.puts.set(id, put);
    this.track(put.finally(() => { if (this.puts.get(id) === put) this.puts.delete(id); }));
    this.pump();
  }

  private compactIfDue(now: number): void {
    if (now >= this.lastCompactCheckAt && now - this.lastCompactCheckAt < this.knobs.session.compactCheckSeconds * 1000) return;
    this.lastCompactCheckAt = now;
    if (!this.plan(now)) return;
    if (this.planner.enqueue('summary').accepted) this.pump();
  }

  private keptWords(): readonly HeardPiece[] { return this.safe(() => this.ports.keptWords?.() ?? [], []); }
  private plan(now: number): CompactPlan | null { return this.timeline.compactPlan(now, this.keptWords()); }

  private sweepIfDue(now: number): void {
    this.stats.swept += this.ports.screenshots.betweenSweeps();
    if (now >= this.lastSweepAt && now - this.lastSweepAt < this.knobs.session.sweepMinutes * 60_000) return;
    this.lastSweepAt = now;
    this.track(this.ports.screenshots.sweep().then(count => { this.stats.swept += count; }).catch(() => undefined));
  }

  // ---- the model calls ----

  private pump(): void {
    for (let job = this.planner.next(); job; job = this.planner.next()) this.track(this.run(job));
  }
  private track<T>(promise: Promise<T>): void {
    const tracked = promise.finally(() => { this.flying.delete(tracked); });
    this.flying.add(tracked);
  }

  private async run(job: HaikuJob): Promise<void> {
    const controller = new AbortController();
    this.controllers.set(job.id, controller);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(this.knobs.session.describeSeconds * 1000)]);
    try {
      if (job.kind === 'frame') await this.describeFrame(job, signal);
      else if (job.kind === 'summary') await this.summarize(job, signal, controller);
    } catch { /* A failed call is just no description. */ }
    finally {
      if (this.summing?.controller === controller) this.summing = null;
      this.controllers.delete(job.id);
      this.frames.delete(job.id);
      this.planner.finish(job);
      this.pump();
    }
  }

  private async call<T>(make: () => Promise<T>): Promise<{ value: T } | null> {
    const started = this.ports.now();
    this.stats.haikuCalls++;
    try { return { value: await make() }; }
    catch { return null; }
    finally { this.stats.haikuMs += Math.max(0, this.ports.now() - started); }
  }

  private async describeFrame(job: HaikuJob, signal: AbortSignal): Promise<void> {
    const work = this.frames.get(job.id);
    if (!work) return;
    const answer = await this.call(() => this.ports.describe(work.picture, watchFramePrompt(work.previous), WATCH_FRAME_SYSTEM_PROMPT, signal));
    // Late or cancelled: the slot may be gone, the watch may have ended, the character may have changed.
    // Asked now, not at the next second: a share turned off meanwhile keeps nothing (docs/claude/2026-12-24-audit-c639-640-eyes.md).
    if (!this.look() || !this.planner.isCurrent(job)) { this.stats.droppedLate++; return; }
    if (!answer || signal.aborted) { this.timeline.failSeen(work.ticket); this.stats.framesFailed++; this.saw(work.at, false); return; }
    const reply = parseFrameReply(answer.value);
    if (!reply) { this.timeline.failSeen(work.ticket); this.stats.framesInvalid++; this.saw(work.at, false); return; }
    try { this.ports.interest?.(reply.interest); } catch { /* her gaze never blocks the notes */ }
    // I-188 #9: a closed event word for the moments (memory only); any described frame moves describedAt (a loading frame that stays newest is stuck).
    const describedAt = this.ports.now();
    this.describedAt = describedAt;
    this.lastEvent = reply.event && work.character ? { event: reply.event, at: describedAt, character: work.character, entry: work.ticket.id } : this.lastEvent;
    if (!reply.text) { this.timeline.fillSeen(work.ticket, '', this.ports.now()); this.stats.framesEmpty++; this.saw(work.at, false); return; }
    if (!this.timeline.fillSeen(work.ticket, reply.text, this.ports.now())) { this.stats.droppedLate++; return; }
    this.stats.framesDescribed++;
    this.saw(work.at, true);
    if (reply.interest === 'typing' || reply.interest === 'idle') this.works = [...this.works, work.ticket.id].slice(-8);
    this.lastDescription = reply.text;
    if (this.held?.entry === work.ticket.id) this.held.text = reply.text;
    await this.keep(work.character, 'frame', work.id, work.at, reply);
  }

  private async summarize(job: HaikuJob, signal: AbortSignal, controller: AbortController): Promise<void> {
    const plan = this.plan(this.ports.now());
    if (!plan) return;
    const character = this.character;
    if (!character) return;
    // What it is made from, noted before the wait: an earlier summary may be gone by the time the answer is here, and with it what that one was made from.
    const sent = watchSummaryLines(plan.entries), heard = sent.filter(entry => entry.kind === 'heard').map(entry => entry.at), earlier = new Set(sent.filter(entry => entry.kind === 'summary').map(entry => entry.at));
    const ats = [...heard, ...this.written.filter(w => w.character === character && earlier.has(w.at)).flatMap(w => w.ats)], summing = this.summing = { controller, character, heard: heard.length > 0, ats };
    const lines = plan.entries.filter(entry => !entry.pending).map(entry => entry.text);
    const answer = await this.call(() => this.ports.summarize(watchSummaryPrompt(sent), WATCH_SUMMARY_SYSTEM_PROMPT, signal));
    if (!this.look() || !this.planner.isCurrent(job)) { this.stats.droppedLate++; return; }
    // Cleared by the user, or taken back as talk, while the model wrote: what it says of those words is not kept.
    const left = new Set(this.keptWords().map(piece => piece.at));
    if (this.summing !== summing || heard.some(at => !left.has(at))) { this.stats.droppedLate++; return; }
    const reply = answer && !signal.aborted ? parseSummaryReply(answer.value, lines) : null;
    if (!reply) { this.stats.summariesFailed++; return; }
    if (!this.timeline.applySummary(plan, reply.text, this.ports.now())) { this.stats.droppedLate++; return; }
    this.stats.summaries++;
    const id = `s${plan.upTo.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.written = [...this.written, { character, id, at: plan.upTo, ats }].slice(-60);
    await this.keep(character, 'summary', id, plan.upTo, reply);
  }

  private async keep(character: string, kind: 'frame' | 'summary', id: string, at: number, reply: WatchReply): Promise<void> {
    const note = { id, kind, at, text: reply.text, keywords: reply.keywords };
    try { if (await this.ports.notes.add(character, note) && (kind === 'frame' || this.written.some(one => one.id === id))) this.ports.kept?.(character, note); } catch { /* The timeline still has it. */ }
  }

  private safe<T>(read: () => T, fallback: T): T { try { return read(); } catch { return fallback; } }
}

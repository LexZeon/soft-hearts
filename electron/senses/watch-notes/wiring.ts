// I-048 / I-049 step 2: puts the pieces together so electron/main.ts adds only a few lines. One object holds the keyword recall, the
// watch notes and screenshot cache, the watch session (「和她一起看」) and the ports the listen core and the notebook take. The only
// Electron-specific parts come in as ports (the screen sampler, the picture maker, the current character, the switches).
//
// Brain interface (docs/claude/brain-interface.md): the two model calls here are `quickLineWithClaude` (single tool-less haiku call,
// the picture inline for a frame). Everything else is plain code and files under the profile directory given.

import type { ForgetAround } from '../../foundation/keyed-part';
import { quickLineWithClaude } from '../../initiative';
import { KeywordIndexStore } from '../../memory';
import { KeywordRecall } from '../../memory';
import { sameData } from '../../memory/recycle/safe-steps'; // direct: the recycle pieces are not on the part's index (it would load the cards with them)
import { ScreenshotCache } from './screenshots';
import { WatchNotesStore, type WatchNote } from './store';
import { RecallTexts } from './recall-texts';
import { WatchSession, emptyWatchStats, type WatchConditions, type WatchHearing, type WatchSessionPorts } from './session';
import { WatchOffDetector } from '../watch-off-notice';
import type { WatchOffWhy } from '../../../shared/senses';
import type { ListenCoreDeps } from '../listen-together/core';
import { WATCH_TIMELINE_KNOBS, type WatchTimelineKnobs } from '../../../shared/behaviors/watch-timeline/knobs';
import type { ScreenInterest } from '../../../shared/behaviors/gaze-attention/interface';

export interface WatchTogetherPorts {
  /** The profile directory (the keyword index, watch notes and screenshots live in their own folders under it). */
  directory: string;
  characterId(): string | null;
  /** 「关掉屏幕共享就马上删截图」 as it is set now (absent: not ticked). */
  deleteShotsAtOnce?(): boolean;
  /** 和她一起看 and the screen state, read at the moment (electron/main.ts). */
  conditions(): WatchConditions;
  /** One frame from the existing screen sampler (screenSnapshots.sampleOnce), as a data URL. */
  capture(signal: AbortSignal): Promise<string | null>;
  /** The small grayscale thumbnail and the smaller picture for the model (electron nativeImage). */
  prepare(dataUrl: string): { thumb: Uint8Array; picture: string } | null;
  /** A listen note by id (the listen core's readNote). */
  readListenNote(id: string): { gist: string; points: readonly string[]; characterId: string } | null;
  /** The heard pieces that may be written up (the listen core's keptWords); absent: no heard word is (./session.ts). */
  keptWords?: WatchSessionPorts['keptWords'];
  /** The lines before the user's current one, newest first (for the keyword match). */
  previousLines?(): readonly string[];
  now?(): number;
  knobs?: WatchTimelineKnobs;
  /** I-081: the frame call's screen interest goes to her gaze (electron/senses/user-gaze.ts); memory only. */
  interest?(kind: ScreenInterest | null): void;
  /** 「一起看，像坐在旁边」 (electron/wiring/watch-together-wiring.ts); null: off. */
  beside?: ListenCoreDeps['beside'];
  /** I-187: how the capture of the computer's sound stands while watching (the minute tally says why nothing was heard). */
  hearing?(): WatchHearing;
  /** 2026-11-24: 一起看 went from on to off; the cause is one closed word (electron/senses/watch-off-notice.ts). One call per change. */
  ended?(why: WatchOffWhy, lastedMs?: number): void;
  /** 2026-11-24 (续): 一起看 came on (also when it resumed after her window came back). */
  began?(): void;
}

/** I-187: the capture of the computer's sound as the watch session counts it (the 读取音频 view's system-audio capture phase). */
export function watchHearingOf(view: { sources: { 'system-audio': { capture: { phase: string } } } } | null | undefined): WatchHearing {
  const phase = view?.sources?.['system-audio']?.capture?.phase;
  return phase === 'ready' ? 'hearing' : phase === 'paused' ? 'paused' : 'no-capture';
}

export interface WatchTogetherView {
  active: boolean;
  /** Counts and timings only (no text, no pictures). */
  session: WatchSession['stats'];
  planner: { queued: number; running: number; framesLastHour: number };
  timelineEntries: number;
  keywords: KeywordRecall['stats'];
  cache: { files: number; bytes: number };
}

export class WatchTogether {
  readonly keywordStore: KeywordIndexStore;
  readonly keywords: KeywordRecall;
  readonly screenshots: ScreenshotCache;
  readonly notes: WatchNotesStore;
  readonly texts: RecallTexts;
  readonly session: WatchSession;
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly offDetector: WatchOffDetector | null;

  constructor(private readonly ports: WatchTogetherPorts) {
    this.now = ports.now ?? Date.now;
    this.offDetector = ports.ended ? new WatchOffDetector({ on: () => ports.conditions().watch, ended: ports.ended, ...(ports.began ? { began: ports.began } : {}), now: this.now }) : null;
    const knobs = ports.knobs ?? WATCH_TIMELINE_KNOBS;
    this.keywordStore = new KeywordIndexStore(ports.directory);
    this.keywords = new KeywordRecall(this.keywordStore, this.now);
    this.screenshots = new ScreenshotCache(ports.directory, this.now, knobs.notes);
    // The notes store writes its keywords through the recall, so the in-memory index a turn matches against stays the one on disk.
    const through: Pick<KeywordIndexStore, 'update' | 'removeSource'> = {
      update: async <T>(characterId: string, change: (index: Parameters<Parameters<KeywordIndexStore['update']>[1]>[0]) => T): Promise<T> => {
        let result!: T;
        await this.keywords.update(characterId, index => { result = change(index); });
        return result;
      },
      removeSource: async (characterId, source) => {
        let removed = 0;
        await this.keywords.update(characterId, index => { removed = index.removeSource(source); });
        return removed;
      },
    };
    this.notes = new WatchNotesStore(ports.directory, { keywords: through, screenshots: this.screenshots }, knobs.notes);
    this.texts = new RecallTexts({ readNote: id => ports.readListenNote(id) }, this.notes);
    this.session = new WatchSession({
      now: this.now, characterId: ports.characterId, conditions: ports.conditions, capture: ports.capture, prepare: ports.prepare,
      describe: async (picture, prompt, system, signal) => (await quickLineWithClaude(prompt, system, signal, undefined, [picture])).text,
      summarize: async (prompt, system, signal) => (await quickLineWithClaude(prompt, system, signal)).text,
      notes: this.notes, screenshots: this.screenshots, kept: (character, note) => this.texts.added(character, note), knobs, interest: kind => ports.interest?.(kind),
      ...(ports.keptWords ? { keptWords: () => ports.keptWords!() } : {}),
      ...(ports.hearing ? { hearing: () => ports.hearing!() } : {}),
    });
  }

  /** Every second from the host timer (the work is asynchronous and never throws). */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { this.followOption(); this.offDetector?.tick(); void this.session.tick().catch(() => undefined); }, 1_000);
    this.timer.unref?.();
    this.screenshots.deleteAll(); // at the start of a run: nothing lies there unless the last one crashed, and what would not go is asked again
  }

  /** Screen sharing as the last change left it, and the option as the last second saw it. */
  private shared = false;
  private atOnce = false;
  private ticked(): boolean { try { return this.ports.deleteShotsAtOnce?.() === true; } catch { return false; } }
  /** Ticked while sharing is already off: what is still there goes now. */
  private followOption(): void {
    const ticked = this.ticked();
    if (ticked && !this.atOnce && !this.shared) this.screenshots.deleteAll();
    this.atOnce = ticked;
  }
  async dispose(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.session.dispose();
    await this.screenshots.close().catch(() => 0); // the privacy page: quitting deletes them; not after the model calls, which may take their time
    await this.session.settled().catch(() => undefined);
  }

  /** The screen switch as a change left it (by whatever road): off with the option ticked deletes every screenshot now. */
  screenSharing(on: boolean): void {
    this.shared = on;
    if (!on && this.ticked()) this.screenshots.deleteAll();
  }

  /** The user's message says 「别看」: with the option ticked, every screenshot goes now, shared or not. */
  saidNoLook(): void { if (this.ticked()) this.screenshots.deleteAll(); }

  /** The ports the listen core and the listen host take. */
  listenPorts(): NonNullable<import('../listen-together/host').ListenTogetherDeps['ports']> {
    return {
      heard: (text, at) => this.session.heard(text, at),
      heardCleared: () => this.session.clearHeard(),
      timelineHeard: () => this.session.hasHeard(),
      heardTaken: (character, ats, noteIds) => { const ids = this.session.takeHeard(character, ats); this.texts.gone(character, ids); if (noteIds.length) void this.keywords.remove(character, noteIds); return ids; },
      timeline: (character, options) => this.session.render(character, options),
      keywords: info => { void this.keywords.set(info.characterId, info.noteId, 'listen', info.at, info.keywords); },
      keywordsRemoved: (character, ids) => { void (ids === 'all' ? this.keywords.removeSource(character, 'listen') : this.keywords.remove(character, ids)); },
      recall: (text, character) => this.recall(text, character),
      newTitle: () => this.session.sourceMoved(), // another film: the timeline of the one before goes, as when the source moves
      ...(this.ports.beside ? { beside: this.ports.beside } : {}),
    };
  }

  /** What the keywords found of the listened and watched, as the block for a turn (local; loads the character's data off the reply path). */
  private recall(text: string, character: string): { text: string; still(): boolean } | null {
    void this.keywords.ensure(character);
    void this.texts.ensure(character);
    const lines = [text, ...(this.ports.previousLines?.() ?? [])];
    const block = this.keywords.block(character, lines, this.texts);
    if (!block) return null;
    const epoch = this.texts.epoch;
    return { text: block, still: () => this.texts.epoch === epoch };
  }

  /** "Forget her memories" for a character: watch notes, keywords of every kind, cached screenshots (and what is running for her). */
  async forgetCharacter(characterId: string, around?: ForgetAround): Promise<void> {
    await this.forgetWatch(characterId, around);
    await this.keywords.forgetCharacter(characterId);
  }

  /** Watch notes only (descriptions, summaries, their keywords, cached screenshots): gone now. */
  async forgetWatch(characterId: string, around?: ForgetAround): Promise<void> {
    this.texts.forget(characterId);
    await this.session.forget(characterId, around);
    this.texts.forget(characterId); // a note whose write was already queued told the lookup about itself meanwhile
  }

  /** The recycle bin's port (electron/memory/recoverable-forget.ts): the notes ride in the chat entry; the screenshot cache is ephemeral and just goes. */
  recyclePort(): { snapshot(characterId: string): Promise<unknown[]>; take(characterId: string, expected: readonly unknown[]): Promise<{ done: boolean; now: unknown[] | null }>; restore(characterId: string, notes: readonly unknown[]): Promise<void> } {
    return {
      snapshot: characterId => this.notes.list(characterId),
      take: async (characterId, expected) => {
        let newer: unknown[] | null = null;
        const before = async () => {
          const now = await this.notes.atThisMoment(characterId);
          if (now.length && !sameData(now, expected)) { newer = now; throw new Error('something newer is there'); }
        };
        try { await this.forgetWatch(characterId, { before }); } catch (error) { if (!newer) throw error; return { done: false, now: newer }; }
        return { done: true, now: null };
      },
      restore: async (characterId, notes) => {
        for (const note of notes) {
          const item = note as WatchNote;
          if (await this.notes.add(characterId, item)) this.texts.added(characterId, item);
        }
      },
    };
  }

  private lastTally = { ...emptyWatchStats(), hits: 0 };

  /**
   * The counts since the last call, for the experience journal's one line a minute (numbers and timings only); null when nothing
   * happened and nothing is cached (a quiet minute writes no line).
   */
  async tally(): Promise<{ described: number; skipped: number; failed: number; late: number; summaries: number; heard: number; haikuCalls: number; haikuMs: number;
    keywordHits: number; cacheFiles: number; cacheKb: number; hearS: number; pausedS: number; noCaptureS: number } | null> {
    const now = this.session.stats, before = this.lastTally, hits = this.keywords.stats.hits;
    const cache = await this.screenshots.stats().catch(() => ({ files: 0, bytes: 0 }));
    const out = { described: now.framesDescribed - before.framesDescribed, skipped: now.gateRefused + now.budgetRefused - before.gateRefused - before.budgetRefused,
      failed: now.framesFailed + now.framesInvalid + now.summariesFailed - before.framesFailed - before.framesInvalid - before.summariesFailed,
      late: now.droppedLate - before.droppedLate, summaries: now.summaries - before.summaries, heard: now.heard - before.heard,
      haikuCalls: now.haikuCalls - before.haikuCalls, haikuMs: Math.round(now.haikuMs - before.haikuMs), keywordHits: hits - before.hits,
      cacheFiles: cache.files, cacheKb: Math.round(cache.bytes / 1024),
      // I-187: while watching, how many seconds the dialogue could reach her, was paused, or had no capture (a minute with heard 0 says why)
      hearS: Math.round((now.hearMs - before.hearMs) / 1000), pausedS: Math.round((now.pausedMs - before.pausedMs) / 1000), noCaptureS: Math.round((now.noCaptureMs - before.noCaptureMs) / 1000) };
    this.lastTally = { ...now, hits };
    const moved = out.described || out.skipped || out.failed || out.late || out.summaries || out.heard || out.haikuCalls || out.keywordHits || out.hearS || out.pausedS || out.noCaptureS;
    return moved || out.cacheFiles ? out : null;
  }

  /** Counts and timings for the developer panel and the experience journal. */
  async view(): Promise<WatchTogetherView> {
    return { active: this.session.active, session: { ...this.session.stats }, planner: this.session.planning, timelineEntries: this.session.timelineSize,
      keywords: { ...this.keywords.stats }, cache: await this.screenshots.stats().catch(() => ({ files: 0, bytes: 0 })) };
  }
}

export type { ListenCoreDeps };
